-- Store applications, their review by Souqak's staff, staff rights, the setup progress of a store,
-- support cases and disputes.
-- Apply after the app connection, permissions and products migrations, under the same migration owner.
--
-- No role reaches the tables. Each function finds out who is asking and answers {outcome, ...}:
--   the person       souqak.request_user(), for their own records
--   a store member   souqak.allowed(store, name)
--   Souqak's staff   souqak.staff_allowed(name). A store can never give one of these names
-- A wrong field answers {outcome: invalid, fields: {name: code}}, with the codes of the server.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.application.own', 'shopper'),
    ('vendor.setup.read', 'business'),
    ('shopper.support.own', 'shopper'),
    ('shopper.dispute.own', 'shopper'),
    ('business.support.read', 'business'),
    ('business.support.write', 'business'),
    ('business.dispute.read', 'business'),
    ('business.dispute.write', 'business'),
    ('staff.support.read', 'staff'),
    ('staff.support.answer', 'staff'),
    ('staff.support.assign', 'staff'),
    ('staff.dispute.read', 'staff'),
    ('staff.dispute.decide', 'staff'),
    ('staff.dispute.assign', 'staff'),
    ('staff.application.read', 'staff'),
    ('staff.application.review', 'staff'),
    ('staff.rights.manage', 'staff');

-- The day a store opened, for the profiles people see. A store from before this file has none.
ALTER TABLE souqak.stores ADD COLUMN opened_at timestamptz;

CREATE SCHEMA service_private;
REVOKE ALL ON SCHEMA service_private FROM PUBLIC;

CREATE TABLE service_private.applications (
    id text PRIMARY KEY DEFAULT 'a-' || gen_random_uuid(),
    person text NOT NULL REFERENCES souqak.identities,
    kind text NOT NULL CHECK (kind IN ('vendor', 'supplier', 'factory', 'investor')),
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'submitted', 'more', 'approved', 'refused')),
    revision bigint NOT NULL DEFAULT 1,
    -- What the person entered, by step. lib/server/applications.ts checks the fields.
    steps jsonb NOT NULL DEFAULT '{}'
        CHECK (steps - ARRAY['person', 'activities', 'store', 'address', 'documents'] = '{}'),
    -- The steps as they were when last sent: staff see these, never what is not sent yet.
    sent_steps jsonb,
    -- Also the id of the store that approval creates.
    link text GENERATED ALWAYS AS (steps->'store'->>'link') STORED
        CHECK (link COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    sent_at timestamptz,
    store_id text UNIQUE REFERENCES souqak.stores,
    CHECK (status = 'draft' OR (link IS NOT NULL AND sent_at IS NOT NULL AND sent_steps IS NOT NULL)),
    CHECK ((status = 'approved') = (store_id IS NOT NULL))
);
CREATE UNIQUE INDEX one_open_application ON service_private.applications (person)
    WHERE status IN ('draft', 'submitted', 'more');
-- A draft reserves nothing. Two drafts may want the same link, the first one sent gets it.
CREATE UNIQUE INDEX applications_reserve_link ON service_private.applications (link)
    WHERE status IN ('submitted', 'more');
CREATE INDEX applications_by_age ON service_private.applications (status, sent_at, id);

-- Who did or looked at what, and when. It only grows.
CREATE TABLE service_private.history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    about text NOT NULL CHECK (about IN ('application', 'staff', 'case')),
    -- For staff rights: the person whose rights changed.
    about_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    revision bigint,
    -- The name of a step, right or file, or the reason for a decision. Never what a person entered.
    note text,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT history_needs_reason CHECK (action NOT IN ('ask', 'refuse') OR (note IS NOT NULL AND btrim(note) <> ''))
);
CREATE INDEX history_by_record ON service_private.history (about, about_id, id);

ALTER TABLE service_private.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_private.history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA service_private FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- ---------------------------------------------------------------- Shared parts

CREATE FUNCTION service_private.utc(moment timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

CREATE FUNCTION service_private.add_line(record text, record_id text, step text, version bigint, words text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO service_private.history (about, about_id, actor, action, revision, note)
    VALUES (record, record_id, souqak.request_user(), step, version, words)
$$;

CREATE FUNCTION service_private.lines_of(record text, record_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('actor', h.actor, 'action', h.action,
        'revision', h.revision::text, 'note', h.note, 'at', service_private.utc(h.at)) ORDER BY h.id DESC), '[]')
    FROM (SELECT * FROM service_private.history x WHERE x.about = record AND x.about_id = record_id
              AND x.action NOT IN ('save', 'look')
          UNION ALL
          (SELECT * FROM service_private.history x WHERE x.about = record AND x.about_id = record_id
              AND x.action IN ('save', 'look') ORDER BY x.id DESC LIMIT 100)) h
$$;

-- A double click: this person already did exactly this from the version they were looking at.
-- The caller has checked that nothing came after it.
CREATE FUNCTION service_private.repeated(record text, record_id text, step text, expected bigint, words text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM service_private.history h
        WHERE h.about = record AND h.about_id = record_id AND h.revision = expected + 1 AND h.action = step
          AND h.actor = souqak.request_user() AND h.note IS NOT DISTINCT FROM words)
$$;

-- The lock gives a withdrawn right and the action a definite order.
CREATE FUNCTION service_private.staff_may(permission text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.staff s WHERE s.user_id = souqak.request_user() FOR SHARE;
    RETURN souqak.staff_allowed(permission);
END
$$;

-- ---------------------------------------------------------------- Files of an application
-- Piece 7 keeps the files. They are the applicant's own, at the record of the application.

-- Who may see, add and change them. Staff need the review right, an application that was sent and
-- is not being edited, and a line that says they looked at this version.
CREATE FUNCTION souqak.application_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
BEGIN
    IF store_id IS NOT NULL THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN step = 'add' AND souqak.shopper_allowed('shopper.file.own');
    ELSIF step IN ('add', 'change') THEN
        SELECT * INTO saved FROM service_private.applications a WHERE a.id = parent FOR SHARE;
        RETURN FOUND AND saved.person = souqak.request_user() AND saved.status IN ('draft', 'more');
    ELSIF step <> 'read' THEN
        RETURN false;
    END IF;
    RETURN EXISTS (SELECT FROM service_private.applications a
        WHERE a.id = parent AND (a.person = souqak.request_user()
            OR a.status IN ('submitted', 'refused') AND souqak.staff_allowed('staff.application.review')
               AND EXISTS (SELECT FROM service_private.history h
                   WHERE h.about = 'application' AND h.about_id = a.id AND h.action = 'look'
                     AND h.actor = souqak.request_user() AND h.revision = a.revision)));
END
$$;
UPDATE souqak.file_purposes SET gate = 'souqak.application_files'
    WHERE name IN ('application-document', 'application-picture');

-- Makes the files at the record exactly these: drafts join, the others are deleted. Null: done.
-- Otherwise the caller undoes the whole step.
CREATE FUNCTION service_private.keep_files(record_id text, purpose_name text, ids text[]) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    gone record;
    refusal text;
BEGIN
    IF EXISTS (SELECT FROM unnest(ids) AS wanted(id) WHERE NOT EXISTS (
        SELECT FROM souqak.files f WHERE f.id = wanted.id AND f.person_id = souqak.request_user()
          AND f.purpose = purpose_name AND (f.parent_id IS NULL OR f.parent_id = record_id))) THEN
        RETURN 'invalid';
    END IF;
    FOR gone IN SELECT f.id, f.revision FROM souqak.files f WHERE f.person_id = souqak.request_user()
        AND f.purpose = purpose_name AND f.parent_id = record_id AND f.id <> ALL (ids)
    LOOP
        PERFORM souqak.delete_file(gone.id, gone.revision);
    END LOOP;
    refusal := souqak.attach_files(NULL, purpose_name, record_id, ARRAY(
        SELECT f.id FROM unnest(ids) WITH ORDINALITY AS wanted(id, n)
        JOIN souqak.files f ON f.id = wanted.id AND f.parent_id IS NULL ORDER BY wanted.n));
    RETURN CASE refusal WHEN 'full' THEN 'too_large' ELSE CASE WHEN refusal IS NOT NULL THEN 'invalid' END END;
END
$$;

-- The fields whose file is no longer there, or was refused by the virus scan. Null when all are.
CREATE FUNCTION service_private.lost_files(a service_private.applications) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_object_agg(named.field, 'invalid') FROM (
        SELECT 'documents' AS field, d->>'id' AS id, 'application-document' AS purpose
        FROM jsonb_array_elements(a.steps->'documents') AS d
        UNION ALL SELECT field, a.steps->'store'->>field, 'application-picture'
        FROM unnest(ARRAY['logoId', 'coverId']) AS field WHERE a.steps->'store' ? field) named
    WHERE NOT EXISTS (SELECT FROM souqak.files f WHERE f.id = named.id AND f.purpose = named.purpose
        AND f.parent_id = a.id AND f.person_id = a.person AND f.scan <> 'refused')
$$;

-- ---------------------------------------------------------------- The person who applies

-- A store id is never free again, even when the store is gone. A piece that gives stores
-- other links adds them here.
CREATE FUNCTION service_private.link_used(wanted text, application text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.stores s WHERE s.id = wanted)
        OR EXISTS (SELECT FROM souqak.basket_merchant_identities b WHERE b.merchant_id = wanted)
        OR EXISTS (SELECT FROM directory.identifiers d WHERE d.id = wanted)
        OR EXISTS (SELECT FROM team_private.state t WHERE t.merchant_id = wanted)
        OR EXISTS (SELECT FROM service_private.applications a
                   WHERE a.link = wanted AND a.status IN ('submitted', 'more') AND a.id <> application)
$$;

CREATE FUNCTION service_private.application_view(a service_private.applications) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', a.id, 'kind', a.kind, 'status', a.status, 'revision', a.revision::text,
        'steps', a.steps, 'sentAt', service_private.utc(a.sent_at), 'storeId', a.store_id,
        'reason', CASE WHEN a.status IN ('more', 'refused') THEN (
            SELECT h.note FROM service_private.history h
            WHERE h.about = 'application' AND h.about_id = a.id AND h.action IN ('ask', 'refuse')
            ORDER BY h.id DESC LIMIT 1) END)
$$;

-- The newest one, whatever became of it. No application yet is a normal answer.
CREATE FUNCTION service_private.own_application() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.application.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'application', (
        SELECT service_private.application_view(a) FROM service_private.applications a
        WHERE a.person = souqak.request_user()
        -- At most one is open. Decided ones follow, the last one sent first.
        ORDER BY a.status IN ('draft', 'submitted', 'more') DESC, a.sent_at DESC LIMIT 1));
END
$$;

CREATE FUNCTION service_private.start_application(wanted text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.application.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    INSERT INTO service_private.applications (person, kind) VALUES (souqak.request_user(), wanted)
    ON CONFLICT (person) WHERE status IN ('draft', 'submitted', 'more') DO NOTHING
    RETURNING * INTO saved;
    IF FOUND THEN
        PERFORM service_private.add_line('application', saved.id, 'start', 1, wanted);
    ELSE
        SELECT * INTO saved FROM service_private.applications a
        WHERE a.person = souqak.request_user() AND a.status IN ('draft', 'submitted', 'more');
        -- Decided between the two statements.
        IF NOT FOUND THEN
            RETURN '{"outcome":"stale"}';
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
END
$$;

-- Saves one step as a whole. The step "kind" changes what the person applies as.
CREATE FUNCTION service_private.save_application(target_id text, expected bigint, step text, entered jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
    present jsonb;
    ids text[];
    refusal text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.application.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- The row lock makes a second tab wait, then see the new version.
    SELECT * INTO saved FROM service_private.applications a
    WHERE a.id = target_id AND a.person = souqak.request_user() FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    -- What is stored, in the shape the page sends: documents are sent as their ids.
    present := CASE WHEN step = 'kind' THEN to_jsonb(saved.kind)
        WHEN step = 'documents' AND saved.steps ? step THEN (
            SELECT coalesce(jsonb_agg(d->'id' ORDER BY n), '[]')
            FROM jsonb_array_elements(saved.steps->step) WITH ORDINALITY AS t(d, n))
        ELSE saved.steps->step END;
    IF saved.revision = expected + 1
        AND service_private.repeated('application', saved.id, 'save', expected, step)
        AND entered = present THEN
        RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF saved.status <> 'draft' AND (saved.status <> 'more' OR step = 'kind') THEN
        RETURN '{"outcome":"closed"}';
    END IF;
    IF step = 'store' AND service_private.link_used(entered->>'link', saved.id) THEN
        RETURN '{"outcome":"invalid","fields":{"link":"taken"}}';
    END IF;
    -- Saving what is already there changes nothing and leaves no line.
    IF entered = present THEN
        RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
    END IF;
    -- Files and step are saved together, or neither.
    BEGIN
        IF step = 'documents' THEN
            ids := ARRAY(SELECT jsonb_array_elements_text(entered));
            refusal := service_private.keep_files(saved.id, 'application-document', ids);
            entered := (SELECT coalesce(jsonb_agg(
                    jsonb_build_object('id', f.id, 'name', f.name, 'bytes', f.bytes) ORDER BY t.n), '[]')
                FROM unnest(ids) WITH ORDINALITY AS t(id, n) JOIN souqak.files f ON f.id = t.id);
        ELSIF step = 'store' THEN
            ids := ARRAY(SELECT DISTINCT entered->>field FROM unnest(ARRAY['logoId', 'coverId']) AS field
                WHERE entered ? field);
            refusal := service_private.keep_files(saved.id, 'application-picture', ids);
        END IF;
        IF refusal IS NOT NULL THEN
            RAISE EXCEPTION 'A file cannot be kept' USING ERRCODE = 'SQ001';
        END IF;
        UPDATE service_private.applications a SET revision = a.revision + 1,
            kind = CASE step WHEN 'kind' THEN entered #>> '{}' ELSE a.kind END,
            steps = CASE step WHEN 'kind' THEN a.steps ELSE a.steps || jsonb_build_object(step, entered) END
        WHERE a.id = saved.id RETURNING * INTO saved;
    EXCEPTION WHEN unique_violation THEN
        -- Another application reserved the link a moment ago.
        RETURN '{"outcome":"invalid","fields":{"link":"taken"}}';
    WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', CASE WHEN step = 'documents'
            THEN jsonb_build_object('documents', refusal)
            ELSE (SELECT jsonb_object_agg(field, refusal) FROM unnest(ARRAY['logoId', 'coverId']) AS field
                  WHERE entered ? field) END);
    END;
    PERFORM service_private.add_line('application', saved.id, 'save', saved.revision, step);
    RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
END
$$;

CREATE FUNCTION service_private.send_application(target_id text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
    absent jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.application.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM service_private.applications a
    WHERE a.id = target_id AND a.person = souqak.request_user() FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF saved.revision = expected + 1
        AND service_private.repeated('application', saved.id, 'send', expected, NULL) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF saved.status NOT IN ('draft', 'more') THEN
        RETURN '{"outcome":"closed"}';
    END IF;
    -- A file can have been deleted since its step was saved.
    absent := service_private.lost_files(saved);
    IF absent IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', absent);
    END IF;
    -- Documents may follow later: staff can ask for them, and the setup list shows them.
    SELECT jsonb_object_agg(s, 'required') INTO absent
    FROM unnest(ARRAY['person', 'activities', 'store', 'address']) AS s WHERE NOT saved.steps ? s;
    IF absent IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', absent);
    END IF;
    IF service_private.link_used(saved.link, saved.id) THEN
        RETURN '{"outcome":"invalid","fields":{"link":"taken"}}';
    END IF;
    BEGIN
        UPDATE service_private.applications a
        SET status = 'submitted', sent_at = date_trunc('milliseconds', clock_timestamp()), sent_steps = a.steps,
            revision = a.revision + 1
        WHERE a.id = saved.id RETURNING * INTO saved;
    EXCEPTION WHEN unique_violation THEN
        RETURN '{"outcome":"invalid","fields":{"link":"taken"}}';
    END;
    PERFORM service_private.add_line('application', saved.id, 'send', saved.revision, NULL);
    RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved));
END
$$;

-- ---------------------------------------------------------------- Review by Souqak's staff

-- Oldest first, 50 at a time. No personal data, so this leaves no line.
-- The caller sends back the time and id of the last one: that one may have been sent again since.
CREATE FUNCTION service_private.list_applications(wanted text, after_at timestamptz, after_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.application.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'applications', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'status', a.status,
            'storeName', a.sent_steps->'store'->'name', 'sentAt', service_private.utc(a.sent_at))
            ORDER BY a.sent_at, a.id), '[]')
        FROM (SELECT * FROM service_private.applications x
              WHERE x.status = wanted AND x.status <> 'draft'
                AND (after_id IS NULL OR (x.sent_at, x.id) > (after_at, after_id))
              ORDER BY x.sent_at, x.id LIMIT 50) a));
END
$$;

-- Everything the person entered, or one document of it. Documents are identity papers and
-- licences, so they are only for whoever decides. The line is part of the same transaction:
-- without the line there is no answer.
CREATE FUNCTION service_private.open_application(target_id text, document_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
    document jsonb;
    seen jsonb;
    past jsonb;
BEGIN
    IF NOT service_private.staff_may(CASE WHEN document_id IS NULL
        THEN 'staff.application.read' ELSE 'staff.application.review' END) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- What was never sent stays with the person.
    SELECT * INTO saved FROM service_private.applications a WHERE a.id = target_id AND a.status <> 'draft';
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    saved.steps := saved.sent_steps;
    IF document_id IS NOT NULL THEN
        SELECT d INTO document FROM jsonb_array_elements(saved.steps->'documents') AS d
        WHERE d->>'id' = document_id;
        IF NOT FOUND THEN
            RETURN '{"outcome":"missing"}';
        END IF;
    END IF;
    PERFORM service_private.add_line('application', saved.id, 'look', saved.revision, document_id);
    IF document_id IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'ok', 'document', document);
    END IF;
    seen := service_private.application_view(saved);
    past := service_private.lines_of('application', saved.id);
    -- Who only reads learns how many documents there are, never their names or ids.
    IF NOT souqak.staff_allowed('staff.application.review') THEN
        IF saved.steps ? 'documents' THEN
            seen := jsonb_set(seen, '{steps,documents}', to_jsonb(jsonb_array_length(saved.steps->'documents')));
        END IF;
        SELECT coalesce(jsonb_agg(CASE WHEN l->>'action' = 'look' THEN l || '{"note":null}' ELSE l END ORDER BY n), '[]')
        INTO past FROM jsonb_array_elements(past) WITH ORDINALITY AS t(l, n);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'application', seen, 'history', past);
END
$$;

-- The store, its owner, the team record and the older rights that are kept as separate rows.
-- The new owner gets every business right of the kind that exists on this day.
CREATE FUNCTION service_private.create_business(a service_private.applications) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    version_id text := gen_random_uuid();
    rights text[] := ARRAY(SELECT p.name FROM souqak.permissions p
        WHERE p.kind = 'business' AND split_part(p.name, '.', 1) IN (a.kind, 'business') ORDER BY p.name);
BEGIN
    -- Active at once: an owner cannot add a product to an inactive store.
    INSERT INTO souqak.stores (id, active, kind, label, opened_at)
    VALUES (a.link, true, a.kind, a.steps->'store'->>'name', clock_timestamp());
    INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
    VALUES (a.person, a.link, true, rights);
    -- The files become the store's, after the membership: only a member's files can move.
    IF coalesce(souqak.hand_over_files(ARRAY(SELECT d->>'id' FROM jsonb_array_elements(a.steps->'documents') AS d),
            a.link, 'store-document', 'documents'),
        souqak.hand_over_files(array_remove(ARRAY[a.steps->'store'->>'logoId'], NULL), a.link, 'store-picture', 'logo'),
        -- One file cannot be at two places: the same one for both stays the logo.
        souqak.hand_over_files(array_remove(ARRAY[nullif(a.steps->'store'->>'coverId', a.steps->'store'->>'logoId')], NULL),
            a.link, 'store-picture', 'cover')) IS NOT NULL THEN
        RAISE EXCEPTION 'The files of the application cannot be handed over';
    END IF;
    -- The shape lib/server/team.ts reads. The right to invite exists only there.
    INSERT INTO team_private.state (merchant_id, payload) VALUES (a.link, jsonb_build_object(
        'members', jsonb_build_array(jsonb_build_array(a.person, jsonb_build_object(
            'permissions', ARRAY(SELECT unnest(rights) UNION SELECT 'vendor.team.invite' ORDER BY 1),
            'manage', true, 'owner', true, 'membershipVersion', version_id))),
        'pending', '[]'::jsonb, 'events', '[]'::jsonb));

    INSERT INTO dashboard.entitlements (user_id, merchant_id, area, tab)
    SELECT a.person, a.link, a.kind, tab FROM unnest(CASE a.kind
        WHEN 'vendor' THEN ARRAY['home', 'orders', 'products', 'notifications']
        WHEN 'supplier' THEN ARRAY['home', 'quotes', 'orders', 'products', 'notifications']
        WHEN 'factory' THEN ARRAY['home', 'requests', 'quotes', 'products', 'notifications']
        WHEN 'investor' THEN ARRAY['home', 'stores', 'opportunities', 'notifications'] END) AS tab;
    INSERT INTO directory.entitlements (user_id, merchant_id, action)
    SELECT a.person, a.link, action
    FROM (VALUES ('vendor', 'vendor.suppliers.read'), ('supplier', 'supplier.factories.read')) AS d(kind, action)
    WHERE d.kind = a.kind;
    IF a.kind IN ('vendor', 'supplier') THEN
        INSERT INTO inventory.entitlements (user_id, merchant_id, membership_version, capability)
        VALUES (a.person, a.link, version_id, 'inventory.read'), (a.person, a.link, version_id, 'inventory.adjust');
    END IF;
    IF a.kind = 'vendor' THEN
        INSERT INTO appearance_private.entitlements (user_id, merchant_id, membership_version, capability)
        VALUES (a.person, a.link, version_id, 'appearance.read'), (a.person, a.link, version_id, 'appearance.save');
        INSERT INTO appearance_private.publish_entitlements (user_id, merchant_id, membership_version)
        VALUES (a.person, a.link, version_id);
        -- A draft only: nothing is public before the owner publishes it. The form asks for the name
        -- in one language, so its letters say which one. The function comes with the store settings.
        IF souqak.begin_store_page(a.link, jsonb_build_object('profile', jsonb_strip_nulls(jsonb_build_object(
                'handle', a.link,
                'name', CASE WHEN a.steps->'store'->>'name' ~ '[\u0600-\u06FF]'
                    THEN jsonb_build_object('ar', a.steps->'store'->'name', 'en', '')
                    ELSE jsonb_build_object('ar', '', 'en', a.steps->'store'->'name') END,
                'logoFileId', a.steps->'store'->'logoId',
                'coverFileId', nullif(a.steps->'store'->'coverId', a.steps->'store'->'logoId'))))) IS NOT NULL THEN
            RAISE EXCEPTION 'The link of the application cannot be used';
        END IF;
    END IF;
END
$$;

-- "ask" sends it back to the person with a question. "approve" and "refuse" are final.
-- The answer holds nothing private: reading the application is open_application, with its line.
CREATE FUNCTION service_private.decide_application(target_id text, expected bigint, step text, reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.applications%ROWTYPE;
BEGIN
    IF NOT service_private.staff_may('staff.application.review') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM service_private.applications a
    WHERE a.id = target_id AND a.status <> 'draft' FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF saved.person = souqak.request_user() THEN
        RETURN '{"outcome":"own"}';
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        IF saved.revision IS DISTINCT FROM expected + 1
            OR NOT service_private.repeated('application', saved.id, step, expected, reason) THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;
    -- A question that nobody answers would keep the link for ever, so it may still be refused.
    ELSIF saved.status <> 'submitted' AND (saved.status <> 'more' OR step <> 'refuse') THEN
        RETURN '{"outcome":"closed"}';
    ELSE
        IF step = 'approve' THEN
            -- Only possible when a store was made in another way since the application was sent.
            IF service_private.link_used(saved.link, saved.id) THEN
                RETURN '{"outcome":"taken"}';
            END IF;
            IF service_private.lost_files(saved) IS NOT NULL THEN
                RETURN jsonb_build_object('outcome', 'invalid', 'fields', service_private.lost_files(saved));
            END IF;
            PERFORM service_private.create_business(saved);
        END IF;
        UPDATE service_private.applications a SET revision = a.revision + 1,
            status = CASE step WHEN 'ask' THEN 'more' WHEN 'approve' THEN 'approved' WHEN 'refuse' THEN 'refused' END,
            store_id = CASE step WHEN 'approve' THEN a.link END
        WHERE a.id = saved.id RETURNING * INTO saved;
        PERFORM service_private.add_line('application', saved.id, step, saved.revision, reason);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'application', jsonb_build_object('id', saved.id,
        'status', saved.status, 'revision', saved.revision::text, 'storeId', saved.store_id));
END
$$;

-- ---------------------------------------------------------------- The team of a store

-- The team code (lib/server/team.ts) changes only its own record. Rights are read from
-- souqak.memberships, so each member it adds, changes or removes is copied there in the same
-- transaction. Members it leaves as they are keep what they hold. A new record is not copied:
-- whoever writes it (approval, or the database owner) writes the memberships.
--
-- Nobody gives more than they hold in this store NOW. The team code compares with the giver's place in
-- the team record. That place can still name a right that was taken from the membership, so what a
-- member gains is compared with the giver's membership here. Too much stops the whole change.
-- Every change by a person adds an event and raises the revision. Without that it is the database owner
-- who corrects the record by hand, and no person of the team gives anything.
CREATE FUNCTION service_private.copy_team() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text;
    grant_before jsonb;
    grant_now jsonb;
    step jsonb := CASE WHEN NEW.revision > OLD.revision THEN NEW.payload->'events'->-1 END;
    giver text;
    gained text[];
BEGIN
    FOR person, grant_before, grant_now IN
        SELECT coalesce(n.member->>0, o.member->>0), o.member->1, n.member->1
        FROM jsonb_array_elements(OLD.payload->'members') AS o(member)
        FULL JOIN jsonb_array_elements(NEW.payload->'members') AS n(member) ON n.member->>0 = o.member->>0
        WHERE o.member->1 IS DISTINCT FROM n.member->1
    LOOP
        IF grant_now IS NULL THEN
            UPDATE souqak.memberships m SET active = false, permissions = '{}'
            WHERE m.user_id = person AND m.merchant_id = NEW.merchant_id;
        ELSE
            gained := ARRAY(SELECT p.name FROM souqak.permissions p
                WHERE p.kind = 'business' AND grant_now->'permissions' ? p.name
                EXCEPT SELECT unnest(m.permissions) FROM souqak.memberships m
                WHERE m.user_id = person AND m.merchant_id = NEW.merchant_id AND m.active);
            -- Who accepts an invitation gets the rights from the person who wrote it.
            giver := CASE WHEN step->>'action' = 'accept' THEN (
                    SELECT i.item->1->>'inviter' FROM jsonb_array_elements(OLD.payload->'pending') AS i(item)
                    WHERE i.item->>0 = person)
                ELSE step->>'actor' END;
            IF NEW.revision > OLD.revision AND NOT gained <@ coalesce((SELECT m.permissions FROM souqak.memberships m
                WHERE m.user_id = giver AND m.merchant_id = NEW.merchant_id AND m.active FOR SHARE), '{}') THEN
                RAISE EXCEPTION 'Nobody gives a right that they do not hold in this store'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
            -- The right to invite is no name of the list: it stays in the team record alone.
            SELECT i.user_id, s.id, true, ARRAY(SELECT p.name FROM souqak.permissions p
                WHERE p.kind = 'business' AND grant_now->'permissions' ? p.name ORDER BY p.name)
            FROM souqak.identities i, souqak.stores s
            WHERE i.user_id = person AND s.id = NEW.merchant_id
            ON CONFLICT (user_id, merchant_id) DO UPDATE SET active = true, permissions = excluded.permissions;
        END IF;
        -- The stock screen keeps its own rows, tied to the membership version. The right to
        -- change stock gives them, and they go with it or with the member. Rows from before that right
        -- had a name stay. No team right names the dashboard or appearance rows.
        IF grant_now IS NULL OR grant_before->'permissions' ? 'vendor.stock.write'
            OR grant_now->'permissions' ? 'vendor.stock.write' THEN
            DELETE FROM inventory.entitlements e WHERE e.user_id = person AND e.merchant_id = NEW.merchant_id;
        END IF;
        IF grant_now->'permissions' ? 'vendor.stock.write' THEN
            INSERT INTO inventory.entitlements (user_id, merchant_id, membership_version, capability)
            SELECT m.user_id, m.merchant_id, grant_now->>'membershipVersion', c.capability
            FROM souqak.memberships m, (VALUES ('inventory.read'), ('inventory.adjust')) AS c(capability)
            WHERE m.user_id = person AND m.merchant_id = NEW.merchant_id AND m.active;
        END IF;
    END LOOP;
    RETURN NULL;
END
$$;
CREATE TRIGGER copy_team AFTER UPDATE OF payload ON team_private.state
    FOR EACH ROW EXECUTE FUNCTION service_private.copy_team();

-- ---------------------------------------------------------------- Staff rights

-- The version of a person's rights: the last line about them, 0 before the first.
CREATE FUNCTION service_private.staff_version(target_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(max(h.id), 0)::text FROM service_private.history h
    WHERE h.about = 'staff' AND h.about_id = target_id
$$;

CREATE FUNCTION service_private.list_staff() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'people', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('personId', s.user_id, 'active', s.active,
            'permissions', s.permissions, 'version', service_private.staff_version(s.user_id), 'history', service_private.lines_of('staff', s.user_id))
            ORDER BY s.user_id), '[]') FROM souqak.staff s));
END
$$;

-- "give" and "withdraw" one right, "end" all of them. The database owner enters the first person.
CREATE FUNCTION service_private.change_staff(target_id text, step text, right_name text, expected text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    held text[];
    wanted text[];
BEGIN
    -- Without the right nobody makes the others wait.
    IF NOT souqak.staff_allowed('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- One change at a time, and the right is asked again after the wait. So of two people who
    -- withdraw each other at the same moment the second is refused. Nobody changes their own
    -- rights, so whoever makes a change stays: there is always one person left who may give rights.
    LOCK TABLE souqak.staff IN SHARE ROW EXCLUSIVE MODE;
    IF NOT souqak.staff_allowed('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF target_id = souqak.request_user() THEN
        RETURN '{"outcome":"own"}';
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.identities i WHERE i.user_id = target_id) THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    -- Nobody gives a right they do not hold. This also refuses every name that is not for staff.
    IF step = 'give' AND NOT souqak.staff_allowed(right_name) THEN
        RETURN '{"outcome":"beyond"}';
    END IF;

    -- Rights left on a person who was switched off do not come back with a new one.
    SELECT s.permissions INTO held FROM souqak.staff s WHERE s.user_id = target_id AND s.active;
    wanted := CASE step
        WHEN 'give' THEN array_remove(coalesce(held, '{}'), right_name) || right_name
        WHEN 'withdraw' THEN array_remove(held, right_name)
        WHEN 'end' THEN CASE WHEN held IS NOT NULL THEN '{}'::text[] END END;
    -- A double click, or nothing to withdraw: no change and no line.
    IF wanted IS NOT NULL AND (step = 'end' OR NOT (wanted <@ held AND held <@ wanted) OR held IS NULL) THEN
        -- Somebody else changed this person after the page was read.
        IF service_private.staff_version(target_id) IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', service_private.staff_version(target_id));
        END IF;
        -- Every right that somebody may give stays with somebody who may give it.
        IF step <> 'give' AND NOT ARRAY(
                SELECT unnest(s.permissions) FROM souqak.staff s
                WHERE s.active AND 'staff.rights.manage' = ANY (s.permissions))
            <@ ARRAY(
                SELECT unnest(x.held_after) FROM (
                    SELECT CASE WHEN s.user_id = target_id THEN wanted ELSE s.permissions END AS held_after
                    FROM souqak.staff s WHERE s.active) x
                WHERE 'staff.rights.manage' = ANY (x.held_after))
        THEN
            RETURN '{"outcome":"last"}';
        END IF;
        INSERT INTO souqak.staff (user_id, active, permissions) VALUES (target_id, step <> 'end', wanted)
        ON CONFLICT (user_id) DO UPDATE SET active = excluded.active, permissions = excluded.permissions;
        PERFORM service_private.add_line('staff', target_id, step, NULL,
            CASE step WHEN 'end' THEN array_to_string(held, ' ') ELSE right_name END);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'person', (
        SELECT jsonb_build_object('personId', s.user_id, 'active', s.active, 'permissions', s.permissions,
            'version', service_private.staff_version(s.user_id))
        FROM souqak.staff s WHERE s.user_id = target_id));
END
$$;

-- ---------------------------------------------------------------- Setup of a new store

-- true, false, or null when this database cannot know. Shipping belongs to another piece.
CREATE FUNCTION service_private.setup_progress(owner_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    entered jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.setup.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- A store from before the applications has none.
    SELECT a.steps INTO entered FROM service_private.applications a WHERE a.store_id = owner_id;
    RETURN jsonb_build_object('outcome', 'ok',
        'openedAt', (SELECT service_private.utc(s.opened_at) FROM souqak.stores s WHERE s.id = owner_id), 'steps', jsonb_build_object(
        'product', EXISTS (SELECT FROM souqak.products p WHERE p.merchant_id = owner_id AND p.published),
        'details', entered ? 'store',
        -- Sent with the application, or added to the store since (piece 7, record 'documents').
        'documents', CASE
            WHEN coalesce(jsonb_array_length(entered->'documents'), 0) > 0
                OR souqak.files_of(owner_id, 'store-document', 'documents') <> '[]' THEN true
            WHEN entered IS NOT NULL THEN false END));
END
$$;

-- ---------------------------------------------------------------- Support cases and disputes
-- Support is between one side and Souqak. A dispute is about one order, and holds the words of
-- the customer and of the store, and the decision of Souqak's staff. No money moves here.

-- The customer of this store's part of an order, or null. A part that was never paid is no order
-- yet. The orders tables come in a later migration, so this is plpgsql: it looks them up when run.
CREATE FUNCTION service_private.order_customer(order_id text, store text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT o.account_id FROM souqak.shopper_orders o
        JOIN souqak.shopper_order_stores s ON s.order_id = o.id
        WHERE o.id = order_customer.order_id AND s.merchant_id = order_customer.store AND s.status <> 'unpaid');
END
$$;

CREATE TABLE service_private.cases (
    id text PRIMARY KEY DEFAULT 'c-' || gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('support', 'dispute')),
    topic text NOT NULL CHECK (topic IN ('shipping', 'orders', 'account', 'technical', 'returns', 'payment')),
    customer text REFERENCES souqak.identities,
    store_id text REFERENCES souqak.stores,
    order_id text,
    opened_by text NOT NULL REFERENCES souqak.identities,
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Since when a customer or store waits for Souqak. Null after an answer.
    waiting_since timestamptz DEFAULT clock_timestamp(),
    -- Null while the case is open. The words of the decision are in the history.
    outcome text,
    assignee text REFERENCES souqak.identities,
    revision bigint NOT NULL DEFAULT 1,
    CHECK (CASE kind WHEN 'support' THEN num_nonnulls(customer, store_id) = 1 AND order_id IS NULL
        ELSE num_nulls(customer, store_id, order_id) = 0 END),
    CHECK (outcome IS NULL OR outcome = ANY (CASE kind WHEN 'support' THEN ARRAY['solved']
        ELSE ARRAY['customer', 'business', 'shared'] END))
);
-- A closed dispute is reopened, never opened a second time.
CREATE UNIQUE INDEX one_dispute ON service_private.cases (order_id, store_id) WHERE kind = 'dispute';
CREATE INDEX cases_of_customer ON service_private.cases (customer, kind, opened_at DESC, id);
CREATE INDEX cases_of_store ON service_private.cases (store_id, kind, opened_at DESC, id);
CREATE INDEX cases_by_age ON service_private.cases (kind, opened_at, id);

-- It only grows.
CREATE TABLE service_private.case_messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id text NOT NULL REFERENCES service_private.cases,
    side text NOT NULL CHECK (side IN ('customer', 'business', 'staff')),
    author text NOT NULL REFERENCES souqak.identities,
    -- Chosen by the page for one message, so that a double click sends one.
    key uuid NOT NULL,
    words text NOT NULL CHECK (btrim(words) <> ''),
    files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array'),
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (author, key)
);
CREATE INDEX messages_of_case ON service_private.case_messages (case_id, id);

ALTER TABLE service_private.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_private.case_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON service_private.cases, service_private.case_messages
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- For which side the person asks: with a store they act for it, without one for themselves.
CREATE FUNCTION service_private.case_side(wanted text, store text, writes boolean) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN store IS NULL AND souqak.shopper_allowed('shopper.' || wanted || '.own') THEN 'customer'
        WHEN souqak.allowed(store, 'business.' || wanted || CASE WHEN writes THEN '.write' ELSE '.read' END)
            THEN 'business' END
$$;

-- Nobody works for Souqak on a case of their own, or of a store they belong to or belonged to.
CREATE FUNCTION service_private.takes_part(c service_private.cases, person text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT person = c.opened_by OR person IS NOT DISTINCT FROM c.customer OR EXISTS (
        SELECT FROM souqak.memberships m WHERE m.user_id = person AND m.merchant_id = c.store_id)
$$;

-- The two sides see who spoke only as a side. Staff also see the account.
CREATE FUNCTION service_private.case_view(c service_private.cases, for_staff boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', c.id, 'kind', c.kind, 'topic', c.topic, 'storeId', c.store_id,
        'orderId', c.order_id, 'openedAt', service_private.utc(c.opened_at), 'revision', c.revision::text,
        'waitingSince', service_private.utc(c.waiting_since), 'outcome', c.outcome,
        'decision', CASE WHEN c.outcome IS NOT NULL THEN (
            SELECT jsonb_build_object('words', h.note, 'at', service_private.utc(h.at))
            FROM service_private.history h
            WHERE h.about = 'case' AND h.about_id = c.id AND h.action = c.outcome ORDER BY h.id DESC LIMIT 1) END,
        'messages', (SELECT jsonb_agg(jsonb_build_object('id', m.id::text, 'side', m.side, 'words', m.words,
                'files', m.files, 'at', service_private.utc(m.at))
                || CASE WHEN for_staff THEN jsonb_build_object('author', m.author) ELSE '{}' END ORDER BY m.id)
            FROM service_private.case_messages m WHERE m.case_id = c.id))
        || CASE WHEN for_staff THEN jsonb_build_object('customer', c.customer, 'assignee', c.assignee,
            'history', service_private.lines_of('case', c.id)) ELSE '{}' END
$$;

-- Who may open the files of a case. They join it only with a message and never change after.
CREATE FUNCTION souqak.case_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c service_private.cases%ROWTYPE;
    person text := souqak.request_user();
BEGIN
    IF store_id IS NOT NULL THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN step = 'add' AND souqak.shopper_allowed('shopper.file.own');
    END IF;
    SELECT * INTO c FROM service_private.cases x WHERE x.id = parent;
    IF NOT FOUND OR step <> 'read' THEN
        RETURN false;
    END IF;
    RETURN c.customer IS NOT DISTINCT FROM person
        OR souqak.allowed(c.store_id, 'business.' || c.kind || '.read')
        -- Staff: the assignee, after the line of a look.
        OR c.assignee IS NOT DISTINCT FROM person
           AND souqak.staff_allowed(CASE c.kind WHEN 'support' THEN 'staff.support.answer' ELSE 'staff.dispute.decide' END)
           AND NOT service_private.takes_part(c, person)
           AND EXISTS (SELECT FROM service_private.history h WHERE h.about = 'case' AND h.about_id = c.id
               AND h.action = 'look' AND h.actor = person);
END
$$;
INSERT INTO souqak.file_purposes (name, owner_kind, media_types, max_bytes, max_files, max_total_bytes,
    max_owner_bytes, min_side, read_permissions, write_permissions, gate, public) VALUES
    ('case-attachment', 'person', '{application/pdf,image/jpeg,image/png}', 10485760, 100, 524288000,
        1073741824, NULL, '{shopper.file.own}', '{shopper.file.own}', 'souqak.case_files', false);

-- One message with the sender's drafts named by `ids`. False: a file cannot join, and the caller
-- undoes the whole step.
CREATE FUNCTION service_private.put_message(record_id text, from_side text, message_key uuid, entered text,
    ids jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted text[] := ARRAY(SELECT jsonb_array_elements_text(ids));
BEGIN
    IF souqak.attach_files(NULL, 'case-attachment', record_id, wanted) IS NOT NULL THEN
        RAISE EXCEPTION 'A file cannot join the message' USING ERRCODE = 'SQ001';
    END IF;
    INSERT INTO service_private.case_messages (case_id, side, author, key, words, files)
    VALUES (record_id, from_side, souqak.request_user(), message_key, entered, (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'bytes', f.bytes) ORDER BY t.n), '[]')
        FROM unnest(wanted) WITH ORDINALITY AS t(id, n) JOIN souqak.files f ON f.id = t.id));
END
$$;

-- Null when this key is new. Otherwise the case of the message, if it was the same message.
CREATE FUNCTION service_private.sent_before(message_key uuid, entered text, attached jsonb)
RETURNS TABLE (case_id text, same boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.case_id, m.words = entered AND attached = (
        SELECT coalesce(jsonb_agg(f->'id' ORDER BY n), '[]') FROM jsonb_array_elements(m.files) WITH ORDINALITY AS t(f, n))
    FROM service_private.case_messages m
    WHERE m.author = souqak.request_user() AND m.key = message_key
$$;

CREATE FUNCTION service_private.open_case(wanted text, store text, about_topic text, about_order text,
    order_store text, message_key uuid, entered text, attached jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    side text := service_private.case_side(wanted, store, true);
    person text := souqak.request_user();
    seller text := coalesce(store, order_store);
    buyer text;
    earlier record;
    saved service_private.cases%ROWTYPE;
BEGIN
    IF side IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- The second click waits here for the first, then finds its message.
    PERFORM pg_advisory_xact_lock(hashtextextended(person || ' ' || message_key, 0));
    SELECT * INTO earlier FROM service_private.sent_before(message_key, entered, attached);
    IF FOUND THEN
        SELECT * INTO saved FROM service_private.cases c WHERE c.id = earlier.case_id;
        IF earlier.same AND saved.opened_by = person AND saved.kind = wanted AND saved.topic = about_topic
            AND saved.order_id IS NOT DISTINCT FROM about_order AND saved.store_id IS NOT DISTINCT FROM seller THEN
            RETURN jsonb_build_object('outcome', 'ok', 'case', service_private.case_view(saved, false));
        END IF;
        RETURN '{"outcome":"reused"}';
    END IF;

    IF wanted = 'dispute' THEN
        buyer := service_private.order_customer(about_order, seller);
        -- The same answer for an order that does not exist and for the order of somebody else.
        IF buyer IS NULL OR (side = 'customer' AND buyer <> person) THEN
            RETURN '{"outcome":"invalid","fields":{"orderId":"invalid"}}';
        END IF;
        -- One person cannot be both sides.
        IF EXISTS (SELECT FROM souqak.memberships m WHERE m.user_id = person AND m.merchant_id = seller AND m.active)
            AND buyer = person THEN
            RETURN '{"outcome":"own"}';
        END IF;
    ELSIF side = 'customer' THEN
        buyer := person;
    END IF;
    BEGIN
        INSERT INTO service_private.cases (kind, topic, customer, store_id, order_id, opened_by)
        VALUES (wanted, about_topic, buyer, seller, about_order, person)
        ON CONFLICT (order_id, store_id) WHERE kind = 'dispute' DO NOTHING RETURNING * INTO saved;
        IF NOT FOUND THEN
            RETURN '{"outcome":"taken"}';
        END IF;
        PERFORM service_private.put_message(saved.id, side, message_key, entered, attached);
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN '{"outcome":"invalid","fields":{"files":"invalid"}}';
    END;
    PERFORM service_private.add_line('case', saved.id, 'open', 1, side);
    RETURN jsonb_build_object('outcome', 'ok', 'case', service_private.case_view(saved, false));
END
$$;

-- Newest first, 50 at a time.
CREATE FUNCTION service_private.own_cases(wanted text, store text, after_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    side text := service_private.case_side(wanted, store, false);
BEGIN
    IF side IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'cases', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'topic', c.topic, 'storeId', c.store_id,
            'orderId', c.order_id, 'openedAt', service_private.utc(c.opened_at),
            'waitingSince', service_private.utc(c.waiting_since), 'outcome', c.outcome)
            ORDER BY c.opened_at DESC, c.id DESC), '[]')
        FROM (SELECT * FROM service_private.cases x
              WHERE x.kind = wanted
                AND CASE side WHEN 'customer' THEN x.customer = souqak.request_user() ELSE x.store_id = store END
                AND (after_id IS NULL OR (x.opened_at, x.id) <
                    (SELECT p.opened_at, p.id FROM service_private.cases p WHERE p.id = after_id))
              ORDER BY x.opened_at DESC, x.id DESC LIMIT 50) c));
END
$$;

CREATE FUNCTION service_private.read_case(wanted text, store text, target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    side text := service_private.case_side(wanted, store, false);
    saved service_private.cases%ROWTYPE;
BEGIN
    IF side IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM service_private.cases c WHERE c.id = target_id AND c.kind = wanted
        AND CASE side WHEN 'customer' THEN c.customer = souqak.request_user() ELSE c.store_id = store END;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'case', service_private.case_view(saved, false));
END
$$;

-- The caller has checked the person and holds the lock on the case.
CREATE FUNCTION service_private.add_message(c service_private.cases, from_side text, message_key uuid,
    entered text, attached jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    earlier record;
    saved service_private.cases%ROWTYPE := c;
BEGIN
    SELECT * INTO earlier FROM service_private.sent_before(message_key, entered, attached);
    IF FOUND THEN
        IF NOT earlier.same OR earlier.case_id <> c.id THEN
            RETURN '{"outcome":"reused"}';
        END IF;
    ELSIF c.outcome IS NOT NULL THEN
        RETURN '{"outcome":"closed"}';
    ELSE
        BEGIN
            PERFORM service_private.put_message(c.id, from_side, message_key, entered, attached);
        EXCEPTION WHEN SQLSTATE 'SQ001' THEN
            RETURN '{"outcome":"invalid","fields":{"files":"invalid"}}';
        END;
        -- A new version, so nobody decides without having read this message.
        UPDATE service_private.cases x SET revision = x.revision + 1,
            waiting_since = CASE WHEN from_side <> 'staff' THEN coalesce(x.waiting_since, clock_timestamp()) END
        WHERE x.id = c.id RETURNING * INTO saved;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'case', service_private.case_view(saved, from_side = 'staff'));
END
$$;

CREATE FUNCTION service_private.write_case(wanted text, store text, target_id text, message_key uuid,
    entered text, attached jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    side text := service_private.case_side(wanted, store, true);
    saved service_private.cases%ROWTYPE;
BEGIN
    IF side IS NULL THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM service_private.cases c WHERE c.id = target_id AND c.kind = wanted
        AND CASE side WHEN 'customer' THEN c.customer = souqak.request_user() ELSE c.store_id = store END
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    RETURN service_private.add_message(saved, side, message_key, entered, attached);
END
$$;

-- ---------------------------------------------------------------- Cases, for Souqak's staff

-- The right to answer support, or to decide a dispute.
CREATE FUNCTION service_private.case_right(wanted text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE wanted WHEN 'support' THEN 'staff.support.answer' WHEN 'dispute' THEN 'staff.dispute.decide' END
$$;

-- Oldest first, 50 at a time. No words of anybody, so this leaves no line.
CREATE FUNCTION service_private.list_cases(wanted text, closed boolean, after_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.' || wanted || '.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'cases', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'topic', c.topic, 'storeId', c.store_id,
            'orderId', c.order_id, 'openedAt', service_private.utc(c.opened_at), 'revision', c.revision::text,
            'waitingSince', service_private.utc(c.waiting_since), 'outcome', c.outcome, 'assignee', c.assignee)
            ORDER BY c.opened_at, c.id), '[]')
        FROM (SELECT * FROM service_private.cases x
              WHERE x.kind = wanted AND (x.outcome IS NOT NULL) = closed
                AND (after_id IS NULL OR (x.opened_at, x.id) >
                    (SELECT p.opened_at, p.id FROM service_private.cases p WHERE p.id = after_id))
              ORDER BY x.opened_at, x.id LIMIT 50) c));
END
$$;

-- Only the assignee reads the words. The line is part of the same transaction.
CREATE FUNCTION service_private.open_assigned_case(wanted text, target_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.cases%ROWTYPE;
BEGIN
    IF NOT service_private.staff_may(service_private.case_right(wanted)) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- The lock makes a change of the assignee wait, or be seen.
    SELECT * INTO saved FROM service_private.cases c WHERE c.id = target_id AND c.kind = wanted FOR SHARE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF service_private.takes_part(saved, souqak.request_user()) THEN
        RETURN '{"outcome":"own"}';
    END IF;
    IF saved.assignee IS DISTINCT FROM souqak.request_user() THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    PERFORM service_private.add_line('case', saved.id, 'look', saved.revision, NULL);
    RETURN jsonb_build_object('outcome', 'ok', 'case', service_private.case_view(saved, true));
END
$$;

CREATE FUNCTION service_private.answer_case(wanted text, target_id text, message_key uuid, entered text, attached jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved service_private.cases%ROWTYPE;
BEGIN
    IF NOT service_private.staff_may(service_private.case_right(wanted)) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM service_private.cases c WHERE c.id = target_id AND c.kind = wanted FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF service_private.takes_part(saved, souqak.request_user()) THEN
        RETURN '{"outcome":"own"}';
    END IF;
    IF saved.assignee IS DISTINCT FROM souqak.request_user() THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN service_private.add_message(saved, 'staff', message_key, entered, attached);
END
$$;

-- "take" an unassigned case, "assign" it to somebody else with a reason, "reopen" a dispute with a
-- reason, or close it: the step is then the outcome, and the words are the decision both sides read.
-- The answer holds no words of the case: reading is open_assigned_case, with its line.
CREATE FUNCTION service_private.change_case(wanted text, target_id text, expected bigint, step text,
    target_person text, entered text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    -- For "assign": the new person, then the reason. An account id holds no space.
    line text := CASE step WHEN 'assign' THEN target_person || ' ' || entered ELSE entered END;
    saved service_private.cases%ROWTYPE;
BEGIN
    IF NOT service_private.staff_may(CASE WHEN step IN ('assign', 'reopen')
        THEN 'staff.' || wanted || '.assign' ELSE service_private.case_right(wanted) END) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- Only a dispute is opened again.
    IF step = 'reopen' AND wanted <> 'dispute' THEN
        RETURN '{"outcome":"invalid","fields":{"action":"invalid"}}';
    END IF;
    IF step <> 'take' AND coalesce(btrim(entered), '') = '' THEN
        RETURN '{"outcome":"invalid","fields":{"words":"required"}}';
    END IF;
    SELECT * INTO saved FROM service_private.cases c WHERE c.id = target_id AND c.kind = wanted FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF service_private.takes_part(saved, person) THEN
        RETURN '{"outcome":"own"}';
    END IF;
    -- Deciding is for the assignee alone, also when an old page asks.
    IF step NOT IN ('take', 'assign', 'reopen') AND saved.assignee IS DISTINCT FROM person THEN
        RETURN '{"outcome":"denied"}';
    END IF;

    IF saved.revision IS DISTINCT FROM expected THEN
        IF saved.revision IS DISTINCT FROM expected + 1
            OR NOT service_private.repeated('case', saved.id, step, expected, line) THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;
    ELSIF (saved.outcome IS NOT NULL) <> (step = 'reopen') THEN
        RETURN '{"outcome":"closed"}';
    ELSIF step = 'take' AND saved.assignee IS NOT NULL THEN
        RETURN '{"outcome":"taken"}';
    ELSE
        IF step = 'assign' THEN
            -- Withdrawing the right of the new person waits until this is saved, or is seen here.
            PERFORM 1 FROM souqak.staff s WHERE s.user_id = target_person AND s.active
                AND service_private.case_right(wanted) = ANY (s.permissions) FOR SHARE;
            IF NOT FOUND OR target_person IS NOT DISTINCT FROM saved.assignee
                OR service_private.takes_part(saved, target_person) THEN
                RETURN '{"outcome":"invalid","fields":{"personId":"invalid"}}';
            END IF;
        END IF;
        UPDATE service_private.cases c SET revision = c.revision + 1,
            -- A reopened dispute waits for whoever takes it, also somebody new.
            assignee = CASE step WHEN 'take' THEN person WHEN 'assign' THEN target_person
                WHEN 'reopen' THEN NULL ELSE c.assignee END,
            outcome = CASE WHEN step NOT IN ('take', 'assign', 'reopen') THEN step END,
            waiting_since = CASE WHEN step IN ('take', 'assign') THEN c.waiting_since
                WHEN step = 'reopen' THEN clock_timestamp() END
        WHERE c.id = saved.id RETURNING * INTO saved;
        PERFORM service_private.add_line('case', saved.id, step, saved.revision, line);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'case', jsonb_build_object('id', saved.id,
        'revision', saved.revision::text, 'outcome', saved.outcome, 'assignee', saved.assignee));
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA service_private FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.application_files(text,text,text), souqak.case_files(text,text,text) FROM PUBLIC;
GRANT USAGE ON SCHEMA service_private TO sq_app;
GRANT EXECUTE ON FUNCTION service_private.own_application(), service_private.start_application(text),
    service_private.save_application(text,bigint,text,jsonb),
    service_private.send_application(text,bigint) TO sq_app;
GRANT EXECUTE ON FUNCTION service_private.list_applications(text,timestamptz,text),
    service_private.open_application(text,text), service_private.decide_application(text,bigint,text,text),
    service_private.list_staff(), service_private.change_staff(text,text,text,text), service_private.setup_progress(text),
    service_private.list_cases(text,boolean,text), service_private.open_assigned_case(text,text),
    service_private.answer_case(text,text,uuid,text,jsonb),
    service_private.change_case(text,text,bigint,text,text,text) TO sq_app;
-- For a customer and for a store. case_side says which of the two is asking.
GRANT EXECUTE ON FUNCTION service_private.open_case(text,text,text,text,text,uuid,text,jsonb),
    service_private.own_cases(text,text,text), service_private.read_case(text,text,text),
    service_private.write_case(text,text,text,uuid,text,jsonb) TO sq_app;

COMMIT;
