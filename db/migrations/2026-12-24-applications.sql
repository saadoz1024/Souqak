-- Store applications, their review by Souqak's staff, staff rights and the setup progress of a store.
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
    ('staff.application.read', 'staff'),
    ('staff.application.review', 'staff'),
    ('staff.rights.manage', 'staff');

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
    -- Also the id of the store that approval creates.
    link text GENERATED ALWAYS AS (steps->'store'->>'link') STORED
        CHECK (link COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    sent_at timestamptz,
    store_id text UNIQUE REFERENCES souqak.stores,
    CHECK (status = 'draft' OR (link IS NOT NULL AND sent_at IS NOT NULL)),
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
    about text NOT NULL CHECK (about IN ('application', 'staff')),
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
          ORDER BY x.id DESC LIMIT 100) h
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
    IF saved.revision = expected + 1
        AND service_private.repeated('application', saved.id, 'save', expected, step)
        AND entered = (CASE step WHEN 'kind' THEN to_jsonb(saved.kind) ELSE saved.steps->step END) THEN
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
    BEGIN
        UPDATE service_private.applications a SET revision = a.revision + 1,
            kind = CASE step WHEN 'kind' THEN entered #>> '{}' ELSE a.kind END,
            steps = CASE step WHEN 'kind' THEN a.steps ELSE a.steps || jsonb_build_object(step, entered) END
        WHERE a.id = saved.id RETURNING * INTO saved;
    EXCEPTION WHEN unique_violation THEN
        -- Another application reserved the link a moment ago.
        RETURN '{"outcome":"invalid","fields":{"link":"taken"}}';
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
        SET status = 'submitted', sent_at = clock_timestamp(), revision = a.revision + 1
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
CREATE FUNCTION service_private.list_applications(wanted text, after_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.application.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'applications', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'status', a.status,
            'storeName', a.steps->'store'->'name', 'sentAt', service_private.utc(a.sent_at))
            ORDER BY a.sent_at, a.id), '[]')
        FROM (SELECT * FROM service_private.applications x
              WHERE x.status = wanted AND x.status <> 'draft'
                AND (after_id IS NULL OR (x.sent_at, x.id) >
                    (SELECT p.sent_at, p.id FROM service_private.applications p WHERE p.id = after_id))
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
    RETURN jsonb_build_object('outcome', 'ok', 'application', service_private.application_view(saved),
        'history', service_private.lines_of('application', saved.id));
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
    INSERT INTO souqak.stores (id, active) VALUES (a.link, true);
    INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
    VALUES (a.person, a.link, true, rights);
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
    IF a.kind = 'vendor' THEN
        INSERT INTO inventory.entitlements (user_id, merchant_id, membership_version, capability)
        VALUES (a.person, a.link, version_id, 'inventory.read'), (a.person, a.link, version_id, 'inventory.adjust');
        INSERT INTO appearance_private.entitlements (user_id, merchant_id, membership_version, capability)
        VALUES (a.person, a.link, version_id, 'appearance.read'), (a.person, a.link, version_id, 'appearance.save');
        INSERT INTO appearance_private.publish_entitlements (user_id, merchant_id, membership_version)
        VALUES (a.person, a.link, version_id);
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
    ELSIF saved.status <> 'submitted' THEN
        RETURN '{"outcome":"closed"}';
    ELSE
        IF step = 'approve' THEN
            -- Only possible when a store was made in another way since the application was sent.
            IF service_private.link_used(saved.link, saved.id) THEN
                RETURN '{"outcome":"taken"}';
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

-- ---------------------------------------------------------------- Staff rights

-- What the server hands to staffPermits(). Empty for everyone who is not active staff.
CREATE FUNCTION service_private.own_staff_rights() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((SELECT s.permissions FROM souqak.staff s
        WHERE s.user_id = souqak.request_user() AND s.active), '{}')
$$;

CREATE FUNCTION service_private.list_staff() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'people', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('personId', s.user_id, 'active', s.active,
            'permissions', s.permissions, 'history', service_private.lines_of('staff', s.user_id))
            ORDER BY s.user_id), '[]') FROM souqak.staff s));
END
$$;

-- "give" and "withdraw" one right, "end" all of them. The database owner enters the first person.
CREATE FUNCTION service_private.change_staff(target_id text, step text, right_name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    held text[];
    wanted text[];
BEGIN
    -- One change at a time, and the right is asked only after the wait. So of two people who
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
        INSERT INTO souqak.staff (user_id, active, permissions) VALUES (target_id, step <> 'end', wanted)
        ON CONFLICT (user_id) DO UPDATE SET active = excluded.active, permissions = excluded.permissions;
        PERFORM service_private.add_line('staff', target_id, step, NULL,
            CASE step WHEN 'end' THEN array_to_string(held, ' ') ELSE right_name END);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'person', (
        SELECT jsonb_build_object('personId', s.user_id, 'active', s.active, 'permissions', s.permissions)
        FROM souqak.staff s WHERE s.user_id = target_id));
END
$$;

-- ---------------------------------------------------------------- Setup of a new store

-- true, false, or null when this database cannot know. Shipping belongs to another piece.
CREATE FUNCTION service_private.setup_progress(owner_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    entered jsonb;
BEGIN
    PERFORM set_config('souqak.merchant_id', owner_id, true);
    IF NOT souqak.allowed(owner_id, 'vendor.setup.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- A store from before the applications has none.
    SELECT a.steps INTO entered FROM service_private.applications a WHERE a.store_id = owner_id;
    RETURN jsonb_build_object('outcome', 'ok', 'steps', jsonb_build_object(
        'product', EXISTS (SELECT FROM souqak.products p WHERE p.merchant_id = owner_id AND p.published),
        'details', entered ? 'store',
        'documents', jsonb_array_length(coalesce(entered->'documents', CASE WHEN entered IS NOT NULL THEN '[]'::jsonb END)) > 0));
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA service_private FROM PUBLIC;
GRANT USAGE ON SCHEMA service_private TO sq_shopper, sq_member;
GRANT EXECUTE ON FUNCTION service_private.own_application(), service_private.start_application(text),
    service_private.save_application(text,bigint,text,jsonb),
    service_private.send_application(text,bigint) TO sq_shopper;
GRANT EXECUTE ON FUNCTION service_private.list_applications(text,text),
    service_private.open_application(text,text), service_private.decide_application(text,bigint,text,text),
    service_private.own_staff_rights(), service_private.list_staff(),
    service_private.change_staff(text,text,text), service_private.setup_progress(text) TO sq_member;

COMMIT;
