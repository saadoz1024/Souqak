-- DRAFT, never applied yet. The lead gives it its number, and only then it goes into db/pilot/migrations.json.
-- Apply after 2027-01-09-booking.sql, under the same migration owner.
--
-- Souqak's owner has decided (plan of the ready app, decision 8): staff enter the marketing companies, the models and
-- the influencers. Where 2027-01-06-services.sql and 2027-01-09-booking.sql call that an open question, they are older.
-- The server's switch SOUQAK_SERVICES stays off.
--
-- Whoever may write enters somebody, and no store sees them until somebody who may check says so. One person can hold
-- both rights; both names are kept. A change takes the check away, so that no store ever reads words that nobody
-- checked. A person, other than a company, must have agreed first: the day, and where the agreement is kept.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('staff.provider.write', 'staff'), ('staff.provider.check', 'staff');

-- ---------------------------------------------------------------- One language is enough (decision 2)

-- Both keys are there, one of them may be empty, and none is made of spaces. Looser than before, so every row keeps it.
CREATE OR REPLACE FUNCTION souqak.both_languages(v jsonb, most integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(CASE WHEN jsonb_typeof(v) = 'object' THEN
        jsonb_typeof(v->'ar') = 'string' AND jsonb_typeof(v->'en') = 'string' AND v - 'ar' - 'en' = '{}'
        AND length(v->>'ar') <= most AND length(v->>'en') <= most
        AND ((v->>'ar') || (v->>'en')) ~ '[^[:space:]]'
        AND (v->>'ar' = '' OR v->>'ar' ~ '[^[:space:]]') AND (v->>'en' = '' OR v->>'en' ~ '[^[:space:]]') END, false)
$$;

-- What a list is sorted by: the English name, or the Arabic one when there is no English.
CREATE FUNCTION souqak.sort_name(v jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT lower(coalesce(nullif(v->>'en', ''), v->>'ar'))
$$;

-- ---------------------------------------------------------------- Who entered, who checked, who agreed

-- Nobody has been entered yet. A row that is there already stops this file, because nobody can say who entered it.
ALTER TABLE souqak.service_providers
    ADD COLUMN revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    ADD COLUMN entered_by text NOT NULL,
    ADD COLUMN entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ADD COLUMN changed_by text,
    ADD COLUMN changed_at timestamptz,
    -- Where the agreement is kept, such as the number of a file. Never the message itself.
    ADD COLUMN agreed_on date,
    ADD COLUMN agreement text CHECK (length(agreement) <= 200 AND agreement ~ '[^[:space:]]'),
    ADD COLUMN checked_by text,
    ADD COLUMN checked_at timestamptz,
    ADD CONSTRAINT service_provider_checked CHECK (NOT listed OR (checked_by IS NOT NULL AND checked_at IS NOT NULL
        AND (kind = 'company' OR (agreed_on IS NOT NULL AND agreement IS NOT NULL))));

CREATE TABLE souqak.service_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provider_id text NOT NULL REFERENCES souqak.service_providers,
    booking_id text REFERENCES souqak.service_bookings,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'list', 'take_off', 'add_times', 'remove_time', 'confirm',
        'decline', 'cancel')),
    revision bigint,
    -- The names of the changed fields, or the reason. Never the words that stood there: they can be personal.
    changes jsonb NOT NULL DEFAULT '{}',
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX service_history_by_provider ON souqak.service_history (provider_id, id);
ALTER TABLE souqak.service_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.service_history FROM PUBLIC;

-- ---------------------------------------------------------------- Souqak's staff

-- The fields of the form, as the server sends them: always all of them.
CREATE FUNCTION souqak.provider_fields(p souqak.service_providers) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('name', p.name, 'summary', p.summary, 'about', p.about, 'city', p.city, 'tags', p.tags,
        'links', p.links, 'gender', p.gender, 'experienceYears', p.experience_years, 'languages', p.languages,
        'featured', p.featured, 'agreedOn', p.agreed_on, 'agreement', p.agreement)
$$;

CREATE FUNCTION souqak.provider_state(p souqak.service_providers) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN p.listed THEN 'listed' WHEN p.checked_at IS NULL THEN 'waiting' ELSE 'off' END
$$;

CREATE FUNCTION souqak.staff_provider_view(p souqak.service_providers) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.provider_fields(p) || jsonb_build_object('id', p.id, 'kind', p.kind, 'revision', p.revision::text,
        'state', souqak.provider_state(p), 'enteredBy', p.entered_by, 'enteredAt', p.entered_at,
        'changedBy', p.changed_by, 'changedAt', p.changed_at, 'checkedBy', p.checked_by, 'checkedAt', p.checked_at)
$$;

CREATE FUNCTION souqak.staff_reads_providers() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.staff_allowed('staff.provider.write') OR souqak.staff_allowed('staff.provider.check')
$$;

CREATE FUNCTION service_private.staff_providers(wanted_kind text, wanted_state text, search text, page integer,
    size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
    result jsonb;
BEGIN
    IF NOT souqak.staff_reads_providers() THEN RETURN '{"outcome":"denied"}'; END IF;
    WITH everyone AS (
        SELECT p, souqak.provider_state(p) AS state FROM souqak.service_providers p
        WHERE (wanted_kind IS NULL OR p.kind = wanted_kind) AND (search IS NULL
            OR strpos(lower(p.name->>'ar'), lower(search)) > 0 OR strpos(lower(p.name->>'en'), lower(search)) > 0)
    ), found AS (
        SELECT e.p FROM everyone e WHERE wanted_state IS NULL OR e.state = wanted_state
    ), part AS (
        SELECT f.p, row_number() OVER (ORDER BY (f.p).entered_at DESC, (f.p).id) AS place
        FROM found f ORDER BY place LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each
    )
    SELECT jsonb_build_object('outcome', 'ok', 'total', (SELECT count(*) FROM found), 'page', page, 'size', rows_each,
        'counts', (SELECT jsonb_object_agg(s.state, (SELECT count(*) FROM everyone e WHERE e.state = s.state))
            FROM (VALUES ('waiting'), ('listed'), ('off')) AS s(state)),
        'items', (SELECT coalesce(jsonb_agg(souqak.staff_provider_view(x.p) ORDER BY x.place), '[]') FROM part x))
    INTO result;
    RETURN result;
END
$$;

CREATE FUNCTION service_private.staff_provider(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    one souqak.service_providers%ROWTYPE;
BEGIN
    IF NOT souqak.staff_reads_providers() THEN RETURN '{"outcome":"denied"}'; END IF;
    SELECT * INTO one FROM souqak.service_providers p WHERE p.id = target;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'provider', souqak.staff_provider_view(one));
END
$$;

-- Without `target` a new one, whose id is the key of the form: a second click finds the first one.
CREATE FUNCTION service_private.save_provider(target text, request_key uuid, expected bigint, wanted_kind text,
    given jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    saved souqak.service_providers%ROWTYPE;
    changed jsonb;
BEGIN
    IF NOT souqak.staff_allowed('staff.provider.write') THEN RETURN '{"outcome":"denied"}'; END IF;
    IF target IS NULL THEN
        INSERT INTO souqak.service_providers (id, kind, name, summary, about, city, tags, links, gender,
            experience_years, languages, featured, agreed_on, agreement, entered_by)
        VALUES (request_key::text, wanted_kind, given->'name', given->'summary', nullif(given->'about', 'null'),
            nullif(given->'city', 'null'), given->'tags', given->'links', given->>'gender',
            (given->>'experienceYears')::integer, given->'languages', (given->>'featured')::boolean,
            (given->>'agreedOn')::date, given->>'agreement', person)
        ON CONFLICT (id) DO NOTHING RETURNING * INTO saved;
        IF FOUND THEN
            INSERT INTO souqak.service_history (provider_id, actor, action, revision) VALUES (saved.id, person, 'create', 1);
        ELSE
            SELECT * INTO saved FROM souqak.service_providers p WHERE p.id = request_key::text;
            IF (saved.entered_by, saved.kind, souqak.provider_fields(saved)) IS DISTINCT FROM (person, wanted_kind, given) THEN
                RETURN '{"outcome":"reused"}';
            END IF;
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'provider', souqak.staff_provider_view(saved));
    END IF;
    SELECT * INTO saved FROM souqak.service_providers p WHERE p.id = target FOR UPDATE;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    IF saved.revision IS DISTINCT FROM expected THEN RETURN '{"outcome":"stale"}'; END IF;
    SELECT jsonb_agg(f.key ORDER BY f.key) INTO changed FROM jsonb_each(souqak.provider_fields(saved)) AS f
    WHERE f.value IS DISTINCT FROM given->f.key;
    IF changed IS NOT NULL THEN
        UPDATE souqak.service_providers p SET name = given->'name', summary = given->'summary',
            about = nullif(given->'about', 'null'), city = nullif(given->'city', 'null'), tags = given->'tags',
            links = given->'links', gender = given->>'gender', experience_years = (given->>'experienceYears')::integer,
            languages = given->'languages', featured = (given->>'featured')::boolean,
            agreed_on = (given->>'agreedOn')::date, agreement = given->>'agreement', revision = p.revision + 1,
            changed_by = person, changed_at = clock_timestamp(), listed = false, checked_by = NULL, checked_at = NULL
        WHERE p.id = target RETURNING * INTO saved;
        INSERT INTO souqak.service_history (provider_id, actor, action, revision, changes)
        VALUES (saved.id, person, 'edit', saved.revision, jsonb_build_object('fields', changed));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'provider', souqak.staff_provider_view(saved));
END
$$;

-- `step`: list or take_off. Taking off always says why. Requests of stores for this person stay, and staff answer them.
CREATE FUNCTION service_private.check_provider(target text, expected bigint, step text, reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    saved souqak.service_providers%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.provider.check') THEN RETURN '{"outcome":"denied"}'; END IF;
    SELECT * INTO saved FROM souqak.service_providers p WHERE p.id = target FOR UPDATE;
    IF NOT FOUND THEN RETURN '{"outcome":"missing"}'; END IF;
    IF saved.revision IS DISTINCT FROM expected THEN RETURN '{"outcome":"stale"}'; END IF;
    IF step NOT IN ('list', 'take_off') OR (step = 'list') = saved.listed OR (step = 'take_off' AND reason IS NULL) THEN
        RETURN '{"outcome":"closed"}';
    END IF;
    IF step = 'list' AND saved.kind <> 'company' AND (saved.agreed_on IS NULL OR saved.agreement IS NULL) THEN
        RETURN '{"outcome":"not_ready"}';
    END IF;
    UPDATE souqak.service_providers p SET listed = step = 'list', revision = p.revision + 1,
        checked_by = CASE step WHEN 'list' THEN person ELSE p.checked_by END,
        checked_at = CASE step WHEN 'list' THEN clock_timestamp() ELSE p.checked_at END
    WHERE p.id = target RETURNING * INTO saved;
    INSERT INTO souqak.service_history (provider_id, actor, action, revision, changes)
    VALUES (saved.id, person, step, saved.revision, jsonb_strip_nulls(jsonb_build_object('reason', reason)));
    RETURN jsonb_build_object('outcome', 'ok', 'provider', souqak.staff_provider_view(saved));
END
$$;

-- ---------------------------------------------------------------- What a store reads

-- As souqak.allowed, and Souqak has not stopped the store: it reads nothing about private people any more.
CREATE FUNCTION souqak.open_store_allowed(owner_id text, permission text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.allowed(owner_id, permission) AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = owner_id AND s.active)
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
SELECT souqak.teach(f::regprocedure, 'IF NOT souqak.allowed(owner_id, ''vendor.service.read'') THEN',
    'IF NOT souqak.open_store_allowed(owner_id, ''vendor.service.read'') THEN')
FROM unnest(ARRAY['service_private.services_overview(text)', 'service_private.read_service(text,text,text)',
    'service_private.list_services(text,text,text,integer,integer)', 'service_private.model_times(text,text,date)']) AS f;
SELECT souqak.teach('service_private.services_overview(text)', 'lower(f.name->>''en'')', 'souqak.sort_name(f.name)');
SELECT souqak.teach('service_private.services_overview(text)', 'lower(p.name->>''en'')', 'souqak.sort_name(p.name)');
SELECT souqak.teach('service_private.list_services(text,text,text,integer,integer)', 'lower((f.p).name->>''en'')',
    'souqak.sort_name((f.p).name)');
DROP FUNCTION souqak.teach(regprocedure, text, text);

-- ---------------------------------------------------------------- Owners of stores from before these pages

-- An owner gets every right that exists on the day the store opens. So the owners of older stores hold none of the rights
-- that came with services, affiliates and booking, and those pages refuse them. As in 2027-01-03-owner-team-rights.sql:
-- only the one owner that the store's team record names, only these names, and a second run changes nothing.
-- The memberships first, as in team_private.lock_team.
LOCK TABLE souqak.memberships IN SHARE ROW EXCLUSIVE MODE;
-- The triggers would write the whole membership again from the record, and tell the owner about a change nobody made.
ALTER TABLE team_private.state DISABLE TRIGGER copy_team, DISABLE TRIGGER tell_team, DISABLE TRIGGER keep_people;
DO $$
DECLARE
    added constant text[] := '{vendor.affiliate.read,vendor.affiliate.write,vendor.booking.read,vendor.booking.request,vendor.service.read}';
    one record;
    unclear text;
BEGIN
    FOR one IN SELECT o.merchant_id, o.account_id FROM team_private.store_owners o WHERE o.reason IS NULL
            AND o.kind = 'vendor' ORDER BY 1 LOOP
        UPDATE souqak.memberships m
        SET permissions = m.permissions || ARRAY(SELECT unnest(added) EXCEPT SELECT unnest(m.permissions) ORDER BY 1)
        WHERE m.merchant_id = one.merchant_id AND m.user_id = one.account_id AND NOT added <@ m.permissions;
        -- The revision counts the events of people, so it stays.
        UPDATE team_private.state t SET payload = jsonb_set(t.payload, '{members}', (
            SELECT jsonb_agg(CASE WHEN m.member->>0 = one.account_id THEN jsonb_set(m.member, '{1,permissions}',
                (m.member#>'{1,permissions}') || to_jsonb(ARRAY(SELECT unnest(added)
                    EXCEPT SELECT jsonb_array_elements_text(m.member#>'{1,permissions}') ORDER BY 1)))
                ELSE m.member END ORDER BY m.place)
            FROM jsonb_array_elements(t.payload->'members') WITH ORDINALITY AS m(member, place)))
        WHERE t.merchant_id = one.merchant_id AND EXISTS (SELECT FROM jsonb_array_elements(t.payload->'members') AS m(member)
            WHERE m.member->>0 = one.account_id AND NOT (m.member#>'{1,permissions}') ?& added);
        UPDATE team_private.people p SET permissions = team_private.sorted(p.permissions || added), revision = p.revision + 1
        WHERE p.merchant_id = one.merchant_id AND p.account_id = one.account_id AND NOT added <@ p.permissions;
    END LOOP;
    SELECT string_agg(o.merchant_id || ' (' || o.reason || ')', ', ' ORDER BY o.merchant_id) INTO unclear
    FROM team_private.store_owners o WHERE o.reason IS NOT NULL AND o.kind = 'vendor';
    IF unclear IS NOT NULL THEN
        RAISE WARNING 'Stores without a clear owner, left as they are: %', unclear;
    END IF;
END
$$;
ALTER TABLE team_private.state ENABLE TRIGGER copy_team, ENABLE TRIGGER tell_team, ENABLE TRIGGER keep_people;

REVOKE ALL ON FUNCTION souqak.sort_name(jsonb), souqak.provider_fields(souqak.service_providers),
    souqak.provider_state(souqak.service_providers), souqak.staff_provider_view(souqak.service_providers),
    souqak.staff_reads_providers(), souqak.open_store_allowed(text, text),
    service_private.staff_providers(text, text, text, integer, integer), service_private.staff_provider(text),
    service_private.save_provider(text, uuid, bigint, text, jsonb),
    service_private.check_provider(text, bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.staff_providers(text, text, text, integer, integer),
    service_private.staff_provider(text), service_private.save_provider(text, uuid, bigint, text, jsonb),
    service_private.check_provider(text, bigint, text, text) TO sq_app;

COMMIT;
