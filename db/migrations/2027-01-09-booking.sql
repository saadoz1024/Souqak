-- A vendor asks for a time with a model. Apply after the ended invitations, under the same migration owner.
--
-- One time is given to one request only, also when two stores ask at the same moment: the index below decides.
-- A request waits. Who confirms it, what cancelling means and whether it has a price are open questions of Souqak's
-- owner, so no function confirms, cancels, charges or tells anybody. Who enters the times is open as well, so no
-- function writes them. The server keeps all of it closed too (SOUQAK_BOOKING).
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.booking.read', 'business'), ('vendor.booking.request', 'business');

CREATE TABLE souqak.service_times (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    provider_id text NOT NULL REFERENCES souqak.service_providers,
    starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
    UNIQUE (provider_id, starts_at)
);

CREATE TABLE souqak.service_bookings (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    merchant_id text NOT NULL REFERENCES souqak.stores,
    time_id text NOT NULL REFERENCES souqak.service_times,
    session text NOT NULL CHECK (session IN ('fashion', 'products', 'ads')),
    notes text CHECK (length(notes) BETWEEN 1 AND 1000),
    -- The only state until the owner has decided the others.
    state text NOT NULL DEFAULT 'waiting' CHECK (state = 'waiting'),
    requested_by text NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Of the form that asked, so that a second click asks for nothing new.
    key uuid NOT NULL,
    UNIQUE (merchant_id, key),
    CONSTRAINT service_time_once UNIQUE (time_id)
);
CREATE INDEX service_bookings_by_store ON souqak.service_bookings (merchant_id, requested_at DESC, id);
ALTER TABLE souqak.service_times ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.service_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.service_times, souqak.service_bookings FROM PUBLIC;

CREATE FUNCTION souqak.booking_view(b souqak.service_bookings) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', b.id, 'provider', jsonb_build_object('id', p.id, 'name', p.name),
        'startsAt', t.starts_at, 'session', b.session, 'notes', b.notes, 'state', b.state, 'requestedAt', b.requested_at)
    FROM souqak.service_times t JOIN souqak.service_providers p ON p.id = t.provider_id WHERE t.id = b.time_id
$$;

-- The times of one month in Riyadh. `month` is its first day. Past times are left out.
CREATE FUNCTION service_private.model_times(owner_id text, model_id text, month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.service.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.service_providers p WHERE p.id = model_id AND p.kind = 'model' AND p.listed) THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'days', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'times', d.times) ORDER BY d.day), '[]') FROM (
            SELECT to_char(t.starts_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD') AS day,
                jsonb_agg(jsonb_build_object('id', t.id, 'startsAt', t.starts_at,
                    'time', to_char(t.starts_at AT TIME ZONE 'Asia/Riyadh', 'HH24:MI'),
                    'free', NOT EXISTS (SELECT FROM souqak.service_bookings b WHERE b.time_id = t.id))
                    ORDER BY t.starts_at) AS times
            FROM souqak.service_times t
            WHERE t.provider_id = model_id AND t.starts_at > clock_timestamp()
                AND t.starts_at >= month::timestamp AT TIME ZONE 'Asia/Riyadh'
                AND t.starts_at < (month + interval '1 month') AT TIME ZONE 'Asia/Riyadh'
            GROUP BY 1) d));
END
$$;

CREATE FUNCTION service_private.request_booking(owner_id text, model_id text, wanted_time text, wanted_session text,
    given_notes text, request_key uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.service_bookings%ROWTYPE;
BEGIN
    -- This also locks the settings of the store, so its own requests come one after the other.
    IF NOT souqak.may_change_store(owner_id, 'vendor.booking.request') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM souqak.service_bookings b WHERE b.merchant_id = owner_id AND b.key = request_key;
    IF FOUND THEN
        -- The same key with another content is not a second click.
        IF (saved.time_id, saved.session, saved.notes) IS DISTINCT FROM (wanted_time, wanted_session, given_notes) THEN
            RETURN '{"outcome":"reused"}';
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'booking', souqak.booking_view(saved));
    END IF;
    -- The provider stays listed until this request is saved.
    PERFORM FROM souqak.service_times t JOIN souqak.service_providers p ON p.id = t.provider_id
    WHERE t.id = wanted_time AND p.id = model_id AND p.kind = 'model' AND p.listed AND t.starts_at > clock_timestamp()
    FOR SHARE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    -- Two stores at the same moment: the second waits here for the first, and then finds the time taken.
    INSERT INTO souqak.service_bookings (merchant_id, time_id, session, notes, requested_by, key)
    VALUES (owner_id, wanted_time, wanted_session, given_notes, souqak.request_user(), request_key)
    ON CONFLICT ON CONSTRAINT service_time_once DO NOTHING RETURNING * INTO saved;
    IF NOT FOUND THEN
        RETURN '{"outcome":"taken"}';
    END IF;
    PERFORM souqak.add_setting_line(owner_id, 'booking', saved.id, 'request', 1,
        jsonb_build_object('time', wanted_time, 'session', wanted_session));
    RETURN jsonb_build_object('outcome', 'ok', 'booking', souqak.booking_view(saved));
END
$$;

CREATE FUNCTION service_private.list_bookings(owner_id text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.booking.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'page', page, 'size', rows_each,
        'total', (SELECT count(*) FROM souqak.service_bookings b WHERE b.merchant_id = owner_id),
        'items', (SELECT coalesce(jsonb_agg(souqak.booking_view(x) ORDER BY x.requested_at DESC, x.id), '[]') FROM (
            SELECT * FROM souqak.service_bookings b WHERE b.merchant_id = owner_id
            ORDER BY b.requested_at DESC, b.id LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each) x));
END
$$;

REVOKE ALL ON FUNCTION souqak.booking_view(souqak.service_bookings), service_private.model_times(text, text, date),
    service_private.request_booking(text, text, text, text, text, uuid),
    service_private.list_bookings(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.model_times(text, text, date),
    service_private.request_booking(text, text, text, text, text, uuid),
    service_private.list_bookings(text, integer, integer) TO sq_app;

COMMIT;
