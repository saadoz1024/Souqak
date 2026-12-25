-- DRAFT, never applied yet. The lead gives it its number, and only then it goes into db/pilot/migrations.json.
-- Apply after DRAFT-services-staff.sql, which makes the history, under the same migration owner.
--
-- Souqak's owner has decided (plan of the ready app, decision 8): staff enter the free times of a model and answer the
-- requests of the stores. No store confirms or cancels a request by itself. Price, messages about an answer and what a
-- store's own cancelling would mean are not decided, so nothing here speaks of them.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('staff.booking.decide', 'staff');

-- ---------------------------------------------------------------- Times

-- A time that somebody asked for is never deleted, because the request points at it. It is taken off instead.
ALTER TABLE souqak.service_times
    ADD COLUMN minutes integer NOT NULL CHECK (minutes BETWEEN 15 AND 720),
    ADD COLUMN removed_at timestamptz,
    DROP CONSTRAINT service_times_provider_id_starts_at_key;
CREATE UNIQUE INDEX service_times_once ON souqak.service_times (provider_id, starts_at) WHERE removed_at IS NULL;

-- ---------------------------------------------------------------- The one setting

-- How many requests of one store may wait for an answer. Without a limit one store could hold every time of a model.
-- A starting value, and the only place where this number stands.
CREATE TABLE souqak.booking_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    waiting_requests integer NOT NULL DEFAULT 5 CHECK (waiting_requests BETWEEN 1 AND 100)
);
INSERT INTO souqak.booking_settings DEFAULT VALUES;
ALTER TABLE souqak.booking_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.booking_settings FROM PUBLIC;

-- ---------------------------------------------------------------- Requests and their answers

ALTER TABLE souqak.service_bookings
    DROP CONSTRAINT service_bookings_state_check,
    DROP CONSTRAINT service_time_once,
    ADD CONSTRAINT service_bookings_state_check CHECK (state IN ('waiting', 'confirmed', 'declined', 'cancelled')),
    ADD COLUMN revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    ADD COLUMN decided_by text,
    ADD COLUMN decided_at timestamptz,
    -- For the store, which reads it.
    ADD COLUMN reason text CHECK (length(reason) <= 500 AND reason ~ '[^[:space:]]'),
    ADD CONSTRAINT service_booking_answered CHECK ((state = 'waiting') = (decided_at IS NULL)
        AND (decided_at IS NULL) = (decided_by IS NULL) AND (state NOT IN ('declined', 'cancelled') OR reason IS NOT NULL));
-- One request at a time holds a time. A declined or cancelled one gives it back.
CREATE UNIQUE INDEX service_time_held ON souqak.service_bookings (time_id) WHERE state IN ('waiting', 'confirmed');
CREATE INDEX service_bookings_by_state ON souqak.service_bookings (state, requested_at, id);

-- What the store reads: the answer and its reason, never who of Souqak gave it.
CREATE OR REPLACE FUNCTION souqak.booking_view(b souqak.service_bookings) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', b.id, 'provider', jsonb_build_object('id', p.id, 'name', p.name),
        'startsAt', t.starts_at, 'minutes', t.minutes, 'session', b.session, 'notes', b.notes, 'state', b.state,
        'requestedAt', b.requested_at, 'revision', b.revision::text, 'decidedAt', b.decided_at, 'reason', b.reason)
    FROM souqak.service_times t JOIN souqak.service_providers p ON p.id = t.provider_id WHERE t.id = b.time_id
$$;

-- Changes one place of a function and leaves the rest as it is. A place that is not there exactly once stops this file.
CREATE FUNCTION souqak.teach(target regprocedure, place text, new_text text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    before text := pg_get_functiondef(target);
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in %', target;
    END IF;
    EXECUTE replace(before, place, new_text);
END
$$;
REVOKE ALL ON FUNCTION souqak.teach(regprocedure,text,text) FROM PUBLIC;

SELECT souqak.teach('service_private.model_times(text,text,date)', 'WHERE b.time_id = t.id))',
    'WHERE b.time_id = t.id AND b.state IN (''waiting'', ''confirmed'')), ''minutes'', t.minutes)');
SELECT souqak.teach('service_private.model_times(text,text,date)', 'WHERE t.provider_id = model_id AND',
    'WHERE t.provider_id = model_id AND t.removed_at IS NULL AND');

SELECT souqak.teach('service_private.request_booking(text,text,text,text,text,uuid)', 'AND p.listed AND t.starts_at',
    'AND p.listed AND t.removed_at IS NULL AND t.starts_at');
-- The limit of souqak.booking_settings. The lock at the start puts the requests of a store in order. A time that has passed
-- holds nothing.
SELECT souqak.teach('service_private.request_booking(text,text,text,text,text,uuid)',
    'INSERT INTO souqak.service_bookings (merchant_id, time_id, session, notes, requested_by, key)',
    'IF (SELECT count(*) FROM souqak.service_bookings b JOIN souqak.service_times t ON t.id = b.time_id
        WHERE b.merchant_id = owner_id AND b.state = ''waiting'' AND t.starts_at > clock_timestamp())
            >= (SELECT s.waiting_requests FROM souqak.booking_settings s) THEN
        RETURN ''{"outcome":"too_many"}'';
    END IF;
    INSERT INTO souqak.service_bookings (merchant_id, time_id, session, notes, requested_by, key)');
SELECT souqak.teach('service_private.request_booking(text,text,text,text,text,uuid)',
    'ON CONFLICT ON CONSTRAINT service_time_once DO NOTHING',
    'ON CONFLICT (time_id) WHERE state IN (''waiting'', ''confirmed'') DO NOTHING');
DROP FUNCTION souqak.teach(regprocedure, text, text);

-- ---------------------------------------------------------------- Souqak's staff

-- The times of one month in Riyadh, also the past ones, with the request that holds each.
CREATE FUNCTION service_private.staff_times(target text, month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_reads_providers() THEN RETURN '{"outcome":"denied"}'; END IF;
    IF NOT EXISTS (SELECT FROM souqak.service_providers p WHERE p.id = target AND p.kind = 'model') THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'times', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'startsAt', t.starts_at, 'minutes', t.minutes,
            'date', to_char(t.starts_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'),
            'time', to_char(t.starts_at AT TIME ZONE 'Asia/Riyadh', 'HH24:MI'), 'held',
            (SELECT b.state FROM souqak.service_bookings b WHERE b.time_id = t.id AND b.state IN ('waiting', 'confirmed')))
            ORDER BY t.starts_at), '[]')
        FROM souqak.service_times t WHERE t.provider_id = target AND t.removed_at IS NULL
            AND t.starts_at >= month::timestamp AT TIME ZONE 'Asia/Riyadh'
            AND t.starts_at < (month + interval '1 month') AT TIME ZONE 'Asia/Riyadh'));
END
$$;

-- All of them or none. `times` is [{ startsAt, minutes }]. The very same time again is simply there, so a second click is fine.
CREATE FUNCTION service_private.add_times(target text, times jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    clash timestamptz;
    added integer;
BEGIN
    IF NOT souqak.staff_allowed('staff.provider.write') THEN RETURN '{"outcome":"denied"}'; END IF;
    -- One after the other for each model, so that two people cannot enter times that overlap. NO KEY: remove_time holds the
    -- same time while its line in the history asks for the model's key, and each would wait for the other.
    PERFORM FROM souqak.service_providers p WHERE p.id = target AND p.kind = 'model' FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    IF EXISTS (SELECT FROM jsonb_to_recordset(times) AS w("startsAt" timestamptz, minutes integer)
        WHERE w."startsAt" <= clock_timestamp()) THEN RETURN '{"outcome":"expired"}'; END IF;
    WITH wanted AS (
        SELECT DISTINCT w."startsAt" AS starts_at, w.minutes FROM jsonb_to_recordset(times) AS w("startsAt" timestamptz, minutes integer)
    ), everyone AS (
        SELECT w.starts_at, w.minutes FROM wanted w UNION SELECT t.starts_at, t.minutes FROM souqak.service_times t
        WHERE t.provider_id = target AND t.removed_at IS NULL
    )
    SELECT min(w.starts_at) INTO clash FROM wanted w JOIN everyone e ON (e.starts_at, e.minutes) <> (w.starts_at, w.minutes)
        AND e.starts_at < w.starts_at + make_interval(mins => w.minutes) AND w.starts_at < e.starts_at + make_interval(mins => e.minutes);
    IF clash IS NOT NULL THEN RETURN jsonb_build_object('outcome', 'taken', 'startsAt', clash); END IF;
    INSERT INTO souqak.service_times (provider_id, starts_at, minutes)
    SELECT DISTINCT target, w."startsAt", w.minutes FROM jsonb_to_recordset(times) AS w("startsAt" timestamptz, minutes integer)
    ON CONFLICT (provider_id, starts_at) WHERE removed_at IS NULL DO NOTHING;
    GET DIAGNOSTICS added = ROW_COUNT;
    IF added > 0 THEN
        INSERT INTO souqak.service_history (provider_id, actor, action, changes)
        VALUES (target, souqak.request_user(), 'add_times', jsonb_build_object('times', added));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'added', added);
END
$$;

CREATE FUNCTION service_private.remove_time(target text, old_time text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.service_times%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.provider.write') THEN RETURN '{"outcome":"denied"}'; END IF;
    -- A request holds this row while it is saved, so either it is seen below, or it finds the time gone.
    SELECT * INTO saved FROM souqak.service_times t WHERE t.id = old_time AND t.provider_id = target FOR UPDATE;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    IF saved.removed_at IS NOT NULL THEN RETURN '{"outcome":"ok"}'; END IF;
    IF EXISTS (SELECT FROM souqak.service_bookings b WHERE b.time_id = saved.id AND b.state IN ('waiting', 'confirmed')) THEN
        RETURN '{"outcome":"taken"}';
    END IF;
    UPDATE souqak.service_times t SET removed_at = clock_timestamp() WHERE t.id = saved.id;
    INSERT INTO souqak.service_history (provider_id, actor, action, changes)
    VALUES (target, souqak.request_user(), 'remove_time', jsonb_build_object('time', saved.id));
    RETURN '{"outcome":"ok"}';
END
$$;

-- The oldest waiting first, the answered ones by their answer. `own`: this person works for the store, so another one decides.
-- `stopped`: Souqak has stopped the store, so its request is not confirmed until the store is open again.
CREATE FUNCTION service_private.staff_bookings(wanted_state text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
BEGIN
    IF NOT souqak.staff_allowed('staff.booking.decide') THEN RETURN '{"outcome":"denied"}'; END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'page', page, 'size', rows_each,
        'total', (SELECT count(*) FROM souqak.service_bookings b WHERE b.state = wanted_state),
        'items', (SELECT coalesce(jsonb_agg(souqak.booking_view(x.b) || jsonb_build_object('storeId', (x.b).merchant_id,
                'storeAr', n.name_ar, 'storeEn', n.name_en, 'decidedBy', (x.b).decided_by, 'own', souqak.works_for((x.b).merchant_id),
                'stopped', NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = (x.b).merchant_id AND s.active))
                ORDER BY x.place), '[]')
            FROM (SELECT b, row_number() OVER (ORDER BY b.decided_at DESC, b.requested_at, b.id) AS place
                FROM souqak.service_bookings b WHERE b.state = wanted_state
                ORDER BY place LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each) x
            CROSS JOIN LATERAL souqak.order_store_name((x.b).merchant_id) n));
END
$$;

-- A model that was taken off keeps its requests, and they still get an answer. A store that Souqak has stopped gets no time
-- while it is stopped: its requests are only declined or cancelled.
CREATE FUNCTION service_private.decide_booking(target text, expected bigint, step text, words text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.service_bookings%ROWTYPE;
    slot souqak.service_times%ROWTYPE;
    answer constant text := CASE step WHEN 'confirm' THEN 'confirmed' WHEN 'decline' THEN 'declined' WHEN 'cancel' THEN 'cancelled' END;
BEGIN
    IF NOT souqak.staff_allowed('staff.booking.decide') THEN RETURN '{"outcome":"denied"}'; END IF;
    SELECT * INTO saved FROM souqak.service_bookings b WHERE b.id = target FOR UPDATE;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    IF souqak.works_for(saved.merchant_id) THEN RETURN '{"outcome":"own"}'; END IF;
    -- A second click of the same person.
    IF (saved.state, saved.revision, saved.decided_by) = (answer, expected + 1, souqak.request_user())
        AND saved.reason IS NOT DISTINCT FROM words THEN
        RETURN jsonb_build_object('outcome', 'ok', 'booking', souqak.booking_view(saved));
    END IF;
    IF saved.revision <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF saved.state <> (CASE step WHEN 'cancel' THEN 'confirmed' ELSE 'waiting' END) THEN RETURN '{"outcome":"closed"}'; END IF;
    SELECT * INTO slot FROM souqak.service_times t WHERE t.id = saved.time_id;
    IF step = 'confirm' AND slot.starts_at <= clock_timestamp() THEN RETURN '{"outcome":"expired"}'; END IF;
    IF step = 'confirm' AND NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = saved.merchant_id AND s.active) THEN
        RETURN '{"outcome":"store_stopped"}';
    END IF;
    UPDATE souqak.service_bookings b SET state = answer, revision = b.revision + 1, decided_by = souqak.request_user(),
        decided_at = clock_timestamp(), reason = words WHERE b.id = saved.id RETURNING * INTO saved;
    INSERT INTO souqak.service_history (provider_id, booking_id, actor, action, revision, changes)
    VALUES (slot.provider_id, saved.id, souqak.request_user(), step, saved.revision, jsonb_strip_nulls(jsonb_build_object('reason', words)));
    RETURN jsonb_build_object('outcome', 'ok', 'booking', souqak.booking_view(saved));
END
$$;

REVOKE ALL ON FUNCTION service_private.staff_times(text, date), service_private.add_times(text, jsonb),
    service_private.remove_time(text, text), service_private.staff_bookings(text, integer, integer),
    service_private.decide_booking(text, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.staff_times(text, date), service_private.add_times(text, jsonb),
    service_private.remove_time(text, text), service_private.staff_bookings(text, integer, integer),
    service_private.decide_booking(text, bigint, text, text) TO sq_app;

COMMIT;
