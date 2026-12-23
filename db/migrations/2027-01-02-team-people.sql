-- The people of a store: staff and users. Apply after the public profile, under the same migration owner.
--
--   team_private.state    stays the source of who is a member and with which rights. Its triggers copy that to
--                         souqak.memberships, refuse a right that the giver does not hold, and tell people.
--   team_private.people   what the store typed about each person, the role, and people without rights: invited or stopped.
--   team_private.roles    the rights that a role starts with. Our starting values; Souqak's owner decides them.
--
-- A store adds a person by email. Nothing is sent, and no answer says whether that email has an account. The person
-- accepts it themselves, only with an account that has confirmed this address. Nobody changes their own place.
-- Every change leaves a line in souqak.setting_history: who, when, what.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.team.read', 'business'), ('vendor.team.invite', 'business'), ('vendor.team.manage', 'business'),
    ('shopper.invitation.own', 'shopper');

-- Until now the team record alone knew the right to invite, as a comment in service_private.copy_team still says.
-- From here on it has a name, so copy_team copies it like every other right. Whoever holds it there holds it here too.
UPDATE souqak.memberships m SET permissions = array_append(m.permissions, 'vendor.team.invite')
FROM team_private.state t CROSS JOIN jsonb_array_elements(t.payload->'members') AS o(member), souqak.stores s
WHERE m.merchant_id = t.merchant_id AND m.user_id = o.member->>0 AND m.active
    AND s.id = t.merchant_id AND s.kind = 'vendor'
    AND o.member->1->'permissions' ? 'vendor.team.invite' AND NOT 'vendor.team.invite' = ANY(m.permissions);

-- Who accepts here gets the rights from the person who gave them last. The event names that person.
DO $$
DECLARE
    before text := pg_get_functiondef('service_private.copy_team()'::regprocedure);
    place text := 'giver := CASE WHEN step->>''action'' = ''accept'' THEN (';
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in service_private.copy_team';
    END IF;
    EXECUTE replace(before, place,
        'giver := CASE WHEN step ? ''inviter'' THEN step->>''inviter'' WHEN step->>''action'' = ''accept'' THEN (');
END
$$;

CREATE TABLE team_private.roles (
    key text PRIMARY KEY CHECK (key ~ '^[a-z]{1,20}$'),
    position integer NOT NULL UNIQUE,
    -- In the order of the names, as everywhere here, so that two lists can be compared.
    permissions text[] NOT NULL CHECK (cardinality(permissions) > 0)
);
-- Taking money out is in no role.
INSERT INTO team_private.roles (key, position, permissions)
SELECT r.key, r.position, ARRAY(SELECT name FROM unnest(r.names) AS n(name) ORDER BY name COLLATE "C")
FROM (VALUES
    ('manager', 1, ARRAY[
        'vendor.catalog.read', 'vendor.catalog.write', 'vendor.catalog.publish', 'vendor.catalog.archive', 'vendor.stock.write',
        'vendor.taxonomy.read', 'vendor.taxonomy.write', 'vendor.taxonomy.publish', 'vendor.taxonomy.delete',
        'vendor.order.read', 'vendor.order.accept', 'vendor.order.ship',
        'vendor.return.read', 'vendor.return.decide', 'vendor.return.receive',
        'vendor.customer.read', 'vendor.customer.block', 'business.message.read', 'business.message.send',
        'vendor.coupon.read', 'vendor.coupon.write', 'vendor.coupon.publish', 'vendor.report.read', 'vendor.money.read',
        'vendor.store.read', 'vendor.store.write', 'vendor.store.publish', 'vendor.locations.write', 'vendor.shipping.write',
        'vendor.tax.write', 'vendor.team.read', 'vendor.team.invite', 'vendor.team.manage']),
    ('orders', 2, ARRAY[
        'vendor.order.read', 'vendor.order.accept', 'vendor.order.ship',
        'vendor.return.read', 'vendor.return.decide', 'vendor.return.receive',
        'business.message.read', 'business.message.send', 'vendor.catalog.read', 'vendor.taxonomy.read', 'vendor.customer.read']),
    ('products', 3, ARRAY[
        'vendor.catalog.read', 'vendor.catalog.write', 'vendor.catalog.publish', 'vendor.catalog.archive', 'vendor.stock.write',
        'vendor.taxonomy.read', 'vendor.taxonomy.write', 'vendor.taxonomy.publish', 'vendor.taxonomy.delete',
        'vendor.coupon.read', 'vendor.coupon.write', 'vendor.coupon.publish', 'vendor.report.read']),
    ('support', 4, ARRAY[
        'business.message.read', 'business.message.send', 'vendor.order.read', 'vendor.return.read', 'vendor.customer.read']),
    ('accountant', 5, ARRAY['vendor.money.read', 'vendor.report.read', 'vendor.order.read', 'vendor.return.read']),
    ('assistant', 6, ARRAY[
        'vendor.catalog.read', 'vendor.taxonomy.read', 'vendor.order.read', 'vendor.return.read', 'vendor.customer.read',
        'business.message.read'])
) AS r(key, position, names);
DO $$
BEGIN
    IF EXISTS (SELECT FROM team_private.roles r, unnest(r.permissions) AS n(name)
        WHERE NOT EXISTS (SELECT FROM souqak.permissions p WHERE p.name = n.name AND p.kind = 'business')) THEN
        RAISE EXCEPTION 'A role names a right that does not exist';
    END IF;
END
$$;

-- No foreign keys: the team record has none either, and a store may have a record before it has a row.
CREATE TABLE team_private.people (
    -- Of the place in the team. It never says which account it is.
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    merchant_id text NOT NULL,
    -- Null until the person has accepted.
    account_id text,
    -- What the store typed, never the person's own profile. Empty or null for members from before this file.
    name text NOT NULL CHECK (length(name) <= 100),
    email text CHECK (length(email) <= 254),
    email_key text CHECK (email_key ~ '^[a-f0-9]{64}$'),
    phone text CHECK (length(phone) <= 20),
    role text NOT NULL CHECK (role = 'owner' OR role IN ('manager', 'orders', 'products', 'support', 'accountant', 'assistant')),
    permissions text[] NOT NULL,
    state text NOT NULL CHECK (state IN ('invited', 'active', 'inactive')),
    -- What an invited person becomes when they accept.
    starts text NOT NULL DEFAULT 'active' CHECK (starts IN ('active', 'inactive')),
    -- Who gave the rights last. An invitation is worth only what this person still holds.
    granted_by text,
    expires_at timestamptz,
    -- The present time of work, or the last one after a stop. Null for a person who has not worked here yet.
    works_since timestamptz,
    stopped_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    -- Of the request that added the person, so that a second click adds nobody.
    key uuid,
    CHECK ((state = 'invited') = (account_id IS NULL)),
    CHECK (state <> 'invited' OR (email_key IS NOT NULL AND expires_at IS NOT NULL AND granted_by IS NOT NULL)),
    CHECK ((email IS NULL) = (email_key IS NULL)),
    UNIQUE (merchant_id, email_key), UNIQUE (merchant_id, account_id), UNIQUE (merchant_id, key)
);
CREATE INDEX people_by_invitation ON team_private.people (email_key) WHERE state = 'invited';
ALTER TABLE team_private.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_private.people ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION team_private.sorted(names text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT ARRAY(SELECT DISTINCT n.name COLLATE "C" FROM unnest(names) AS n(name) ORDER BY 1)
$$;

-- The people follow the team record, whoever changes it. The functions below write the person first, so for them
-- there is nothing left to do here.
CREATE FUNCTION team_private.follow_record(store text, payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    one record;
BEGIN
    FOR one IN
        SELECT m.member->>0 AS account, coalesce((m.member->1->>'owner')::boolean, false) AS owner,
            team_private.sorted(ARRAY(SELECT jsonb_array_elements_text(m.member->1->'permissions'))) AS rights
        FROM jsonb_array_elements(payload->'members') AS m(member)
    LOOP
        -- The owner wrote their name and phone in the application. Nothing else is known about older members.
        INSERT INTO team_private.people AS p (merchant_id, account_id, name, phone, role, permissions, state, works_since)
        SELECT store, one.account, coalesce(left(a.person->>'fullName', 100), ''), left(a.person->>'phone', 20),
            CASE WHEN one.owner THEN 'owner' ELSE 'assistant' END, one.rights, 'active', clock_timestamp()
        FROM (SELECT 1) AS always LEFT JOIN LATERAL (
            SELECT x.steps->'person' AS person FROM service_private.applications x
            WHERE x.link = store AND x.person = one.account ORDER BY x.sent_at DESC NULLS LAST LIMIT 1) AS a ON true
        ON CONFLICT (merchant_id, account_id) DO UPDATE SET permissions = excluded.permissions, state = 'active',
            works_since = CASE WHEN p.state = 'active' THEN p.works_since ELSE excluded.works_since END, stopped_at = NULL,
            revision = p.revision + 1
        WHERE p.state <> 'active' OR p.permissions <> excluded.permissions;
    END LOOP;
    -- A person who was stopped keeps the place. One who is gone from the record without that is gone here too.
    DELETE FROM team_private.people p WHERE p.merchant_id = store AND p.state = 'active'
        AND NOT EXISTS (SELECT FROM jsonb_array_elements(payload->'members') AS m(member) WHERE m.member->>0 = p.account_id);
END
$$;

CREATE FUNCTION team_private.keep_people() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM team_private.follow_record(NEW.merchant_id, NEW.payload);
    RETURN NULL;
END
$$;
CREATE TRIGGER keep_people AFTER INSERT OR UPDATE OF payload ON team_private.state
    FOR EACH ROW EXECUTE FUNCTION team_private.keep_people();
SELECT count(team_private.follow_record(t.merchant_id, t.payload)::text) FROM team_private.state t;

-- One change of the record, as lib/server/team.ts writes it: a new version of the member, one more event, and the
-- revision counts the events. No rights takes the member out. copy_team refuses what the giver does not hold.
CREATE FUNCTION team_private.write_member(store text, account text, rights text[], step text, inviter text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE team_private.state t SET revision = t.revision + 1, payload = t.payload || jsonb_build_object(
        'members', (SELECT coalesce(jsonb_agg(m.member ORDER BY m.place), '[]')
                FROM jsonb_array_elements(t.payload->'members') WITH ORDINALITY AS m(member, place) WHERE m.member->>0 <> account)
            || CASE WHEN rights IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_array(account, jsonb_build_object(
                'permissions', to_jsonb(rights), 'manage', 'vendor.team.manage' = ANY(rights), 'owner', false,
                'membershipVersion', gen_random_uuid()::text))) END,
        'events', (t.payload->'events') || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
            'action', step, 'merchantId', store, 'actor', souqak.request_user(), 'target', account, 'inviter', inviter,
            'at', greatest(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint,
                (t.payload->'events'->-1->>'at')::bigint)))))
    WHERE t.merchant_id = store;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'This store has no team record';
    END IF;
END
$$;

-- What a person holds now. For a member that is the membership: a right that was taken there is gone.
CREATE FUNCTION team_private.held(p team_private.people) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN p.state = 'active' THEN coalesce((SELECT team_private.sorted(m.permissions) FROM souqak.memberships m
        WHERE m.user_id = p.account_id AND m.merchant_id = p.merchant_id AND m.active), '{}') ELSE p.permissions END
$$;

CREATE FUNCTION team_private.covers(account text, store text, rights text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.memberships m
        WHERE m.user_id = account AND m.merchant_id = store AND m.active AND rights <@ m.permissions)
$$;

CREATE FUNCTION team_private.is_custom(p team_private.people) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.role <> 'owner' AND team_private.held(p)
        IS DISTINCT FROM (SELECT r.permissions FROM team_private.roles r WHERE r.key = p.role)
$$;

CREATE FUNCTION team_private.person_view(p team_private.people) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', p.id, 'name', p.name, 'email', p.email, 'phone', p.phone, 'role', p.role,
        'permissions', team_private.held(p), 'custom', team_private.is_custom(p), 'status', p.state,
        -- Only while the person works here. What they did before, after or between is not the store's business.
        'lastSignInAt', CASE WHEN p.account_id IS NOT NULL THEN (SELECT max(h.at) FROM auth_private.history h
            WHERE h.account_id = p.account_id AND h.event = 'signed_in' AND h.at >= p.works_since
                AND (p.stopped_at IS NULL OR h.at <= p.stopped_at)) END,
        'owner', p.role = 'owner', 'me', p.account_id IS NOT DISTINCT FROM souqak.request_user(),
        'revision', p.revision::text)
        || CASE WHEN p.state = 'invited' THEN jsonb_build_object('expiresAt', p.expires_at,
            'expired', p.expires_at <= clock_timestamp()) ELSE '{}' END
$$;

-- Every change of a store's team takes the same places in the same order: the memberships, the store, the team
-- record, the person. The memberships come first, because every other change of a store holds the membership of the
-- person who makes it while it waits for the store. The other way round the two would wait for each other.
CREATE FUNCTION team_private.lock_team(store text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM FROM souqak.memberships m WHERE m.merchant_id = store ORDER BY m.user_id FOR UPDATE;
    PERFORM pg_advisory_xact_lock(hashtextextended('souqak.store_settings:' || store, 0));
    PERFORM FROM team_private.state t WHERE t.merchant_id = store FOR UPDATE;
END
$$;

CREATE FUNCTION team_private.may_change_team(store text, permission text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(store, permission) THEN RETURN false; END IF;
    PERFORM team_private.lock_team(store);
    -- Asked again: the right may have been taken while this waited.
    RETURN souqak.may_change_store(store, permission);
END
$$;

CREATE FUNCTION service_private.list_team(owner_id text, search text, digits text, wanted_role text, wanted_state text,
    page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
    result jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.team.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    WITH team AS (
        SELECT p, p.id, p.role, p.state, p.created_at, (search IS NULL
            OR strpos(souqak.search_text(p.name), souqak.search_text(search)) > 0
            OR strpos(lower(p.email), lower(search)) > 0
            OR (digits IS NOT NULL AND (strpos(p.phone, digits) > 0 OR strpos(regexp_replace(p.phone, '^\+966', '0'), digits) > 0)))
            AND (wanted_role IS NULL OR p.role = wanted_role) AND (wanted_state IS NULL OR p.state = wanted_state) AS fits
        FROM team_private.people p WHERE p.merchant_id = owner_id
    ), part AS (
        SELECT t.* FROM team t WHERE t.fits ORDER BY t.role = 'owner' DESC, t.created_at DESC, t.id
        LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', rows_each,
        'total', (SELECT count(*) FROM team t WHERE t.fits),
        'people', (SELECT coalesce(jsonb_agg(team_private.person_view(t.p)
            ORDER BY t.role = 'owner' DESC, t.created_at DESC, t.id), '[]') FROM part t),
        'counts', (SELECT jsonb_build_object('all', count(*), 'active', count(*) FILTER (WHERE t.state = 'active'),
            'inactive', count(*) FILTER (WHERE t.state = 'inactive'), 'invited', count(*) FILTER (WHERE t.state = 'invited'),
            'custom', count(*) FILTER (WHERE team_private.is_custom(t.p))) FROM team t),
        'roles', (SELECT jsonb_agg(jsonb_build_object('key', r.key, 'permissions', r.permissions) ORDER BY r.position)
            FROM team_private.roles r),
        'may', jsonb_build_object('invite', souqak.allowed(owner_id, 'vendor.team.invite'),
            'manage', souqak.allowed(owner_id, 'vendor.team.manage')))
    INTO result;
    RETURN result;
END
$$;

-- `taken` speaks only of this store's own list.
CREATE FUNCTION service_private.add_person(owner_id text, request_key uuid, given_name text, given_email text,
    given_email_key text, given_phone text, given_role text, given_start text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved team_private.people%ROWTYPE;
    rights text[];
BEGIN
    IF NOT team_private.may_change_team(owner_id, 'vendor.team.invite') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM team_private.people p WHERE p.merchant_id = owner_id AND p.key = request_key;
    IF FOUND THEN
        RETURN CASE WHEN saved.email_key = given_email_key
            THEN jsonb_build_object('outcome', 'ok', 'person', team_private.person_view(saved))
            ELSE '{"outcome":"reused"}' END;
    END IF;
    SELECT r.permissions INTO rights FROM team_private.roles r WHERE r.key = given_role;
    IF rights IS NULL THEN
        RETURN '{"outcome":"invalid","fields":{"role":"invalid"}}';
    END IF;
    IF NOT team_private.covers(souqak.request_user(), owner_id, rights) THEN
        RETURN '{"outcome":"beyond"}';
    END IF;
    IF EXISTS (SELECT FROM team_private.people p WHERE p.merchant_id = owner_id AND p.email_key = given_email_key) THEN
        RETURN '{"outcome":"taken"}';
    END IF;
    INSERT INTO team_private.people (merchant_id, name, email, email_key, phone, role, permissions, state, starts,
        granted_by, expires_at, key)
    VALUES (owner_id, given_name, given_email, given_email_key, given_phone, given_role, rights, 'invited', given_start,
        souqak.request_user(), clock_timestamp() + interval '14 days', request_key)
    RETURNING * INTO saved;
    PERFORM souqak.add_setting_line(owner_id, 'team', saved.id, 'invite', saved.revision,
        jsonb_build_object('role', given_role, 'permissions', rights));
    RETURN jsonb_build_object('outcome', 'ok', 'person', team_private.person_view(saved));
END
$$;

-- `step`: edit (name, phone, role; another role sets the rights of that role), rights, stop, start, renew, remove.
CREATE FUNCTION service_private.change_person(owner_id text, person_id text, step text, expected bigint, given jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := souqak.request_user();
    saved team_private.people%ROWTYPE;
    next_one team_private.people%ROWTYPE;
    now_held text[];
    wanted text[];
BEGIN
    IF step NOT IN ('edit', 'rights', 'stop', 'start', 'renew', 'remove') OR NOT team_private.may_change_team(owner_id,
        CASE step WHEN 'renew' THEN 'vendor.team.invite' ELSE 'vendor.team.manage' END) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM team_private.people p WHERE p.merchant_id = owner_id AND p.id = person_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF saved.account_id = me THEN
        RETURN '{"outcome":"own"}';
    END IF;
    -- The owner is given to nobody and taken from nobody here, so a store always keeps one.
    IF saved.role = 'owner' THEN
        RETURN '{"outcome":"last_owner"}';
    END IF;
    IF saved.revision IS DISTINCT FROM expected OR (step = 'renew' AND saved.state <> 'invited')
        OR (step IN ('stop', 'start') AND saved.state = 'invited') THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;

    now_held := team_private.held(saved);
    next_one := saved;
    wanted := CASE step WHEN 'rights' THEN team_private.sorted(ARRAY(SELECT jsonb_array_elements_text(given->'permissions')))
        ELSE now_held END;
    IF step = 'edit' THEN
        next_one.name := given->>'name';
        next_one.phone := given->>'phone';
        IF given->>'role' <> saved.role THEN
            next_one.role := given->>'role';
            SELECT r.permissions INTO wanted FROM team_private.roles r WHERE r.key = next_one.role;
        END IF;
    END IF;
    IF coalesce(cardinality(wanted), 0) = 0 AND step IN ('edit', 'rights') AND wanted IS DISTINCT FROM now_held THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields',
            jsonb_build_object(CASE step WHEN 'edit' THEN 'role' ELSE 'permissions' END, 'invalid'));
    END IF;
    -- Nobody gives what they do not hold, and nobody decides over a person who holds more than they do.
    IF NOT team_private.covers(me, owner_id, now_held || wanted) THEN
        RETURN '{"outcome":"beyond"}';
    END IF;

    IF step = 'remove' THEN
        DELETE FROM team_private.people p WHERE p.id = saved.id;
        IF saved.state = 'active' THEN
            PERFORM team_private.write_member(owner_id, saved.account_id, NULL, 'remove', NULL);
        END IF;
        PERFORM souqak.add_setting_line(owner_id, 'team', saved.id, step, saved.revision + 1,
            jsonb_build_object('role', saved.role, 'taken', now_held));
        RETURN '{"outcome":"ok","person":null}';
    END IF;

    next_one.permissions := wanted;
    next_one.state := CASE step WHEN 'stop' THEN 'inactive' WHEN 'start' THEN 'active' ELSE saved.state END;
    IF step = 'renew' THEN
        next_one.expires_at := clock_timestamp() + interval '14 days';
    END IF;
    IF step = 'renew' OR wanted IS DISTINCT FROM now_held OR next_one.state <> saved.state THEN
        next_one.granted_by := me;
    END IF;
    -- A second click, or the same words again.
    IF next_one IS NOT DISTINCT FROM saved THEN
        RETURN jsonb_build_object('outcome', 'ok', 'person', team_private.person_view(saved));
    END IF;
    next_one.revision := saved.revision + 1;
    UPDATE team_private.people p SET name = next_one.name, phone = next_one.phone, role = next_one.role,
        permissions = next_one.permissions, state = next_one.state, granted_by = next_one.granted_by,
        expires_at = next_one.expires_at, revision = next_one.revision,
        works_since = CASE WHEN saved.state = 'inactive' AND next_one.state = 'active' THEN clock_timestamp() ELSE p.works_since END,
        stopped_at = CASE WHEN next_one.state = saved.state THEN p.stopped_at WHEN step = 'stop' THEN clock_timestamp() END
    WHERE p.id = saved.id RETURNING * INTO next_one;
    IF next_one.state <> saved.state OR (saved.state = 'active' AND wanted IS DISTINCT FROM now_held) THEN
        PERFORM team_private.write_member(owner_id, saved.account_id, CASE WHEN next_one.state = 'active' THEN wanted END,
            CASE step WHEN 'stop' THEN 'remove' ELSE 'change' END, NULL);
    END IF;
    -- Which fields, and rights in full. Never a name or a number.
    PERFORM souqak.add_setting_line(owner_id, 'team', saved.id, step, next_one.revision, jsonb_strip_nulls(jsonb_build_object(
        'name', CASE WHEN next_one.name <> saved.name THEN true END,
        'phone', CASE WHEN next_one.phone IS DISTINCT FROM saved.phone THEN true END,
        'role', CASE WHEN next_one.role <> saved.role THEN jsonb_build_object('from', saved.role, 'to', next_one.role) END,
        'given', CASE WHEN wanted <> now_held THEN to_jsonb(ARRAY(SELECT unnest(wanted) EXCEPT SELECT unnest(now_held) ORDER BY 1)) END,
        'taken', CASE WHEN wanted <> now_held THEN to_jsonb(ARRAY(SELECT unnest(now_held) EXCEPT SELECT unnest(wanted) ORDER BY 1)) END)));
    SELECT * INTO next_one FROM team_private.people p WHERE p.id = saved.id;
    RETURN jsonb_build_object('outcome', 'ok', 'person', team_private.person_view(next_one));
END
$$;

-- ---------------------------------------------------------------- The invited person

-- Only the address that the account has confirmed counts, and only as it is now.
CREATE FUNCTION team_private.is_for(p team_private.people, account text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.state = 'invited' AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = p.merchant_id AND s.active)
        AND EXISTS (SELECT FROM auth_private.accounts a
            WHERE a.id = account AND a.confirm_digest IS NULL AND a.email_key = p.email_key)
$$;

CREATE FUNCTION service_private.own_invitations() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.invitation.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'invitations', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id,
            'store', jsonb_build_object('id', s.id, 'name', s.label), 'role', p.role, 'permissions', p.permissions,
            'expiresAt', p.expires_at) ORDER BY p.created_at DESC, p.id), '[]')
        FROM auth_private.accounts a JOIN team_private.people p ON p.email_key = a.email_key
        JOIN souqak.stores s ON s.id = p.merchant_id
        WHERE a.id = souqak.request_user() AND team_private.is_for(p, a.id) AND p.expires_at > clock_timestamp()));
END
$$;

CREATE FUNCTION service_private.accept_invitation(invitation_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := souqak.request_user();
    store text;
    saved team_private.people%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.invitation.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT p.merchant_id INTO store FROM team_private.people p
    WHERE p.id = invitation_id AND (p.account_id = me OR team_private.is_for(p, me));
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    PERFORM team_private.lock_team(store);
    SELECT * INTO saved FROM team_private.people p WHERE p.id = invitation_id FOR UPDATE;
    -- A second click finds the place already taken by the same person.
    IF saved.account_id = me THEN
        RETURN jsonb_build_object('outcome', 'ok', 'store', store, 'status', saved.state);
    END IF;
    PERFORM FROM auth_private.accounts a WHERE a.id = me FOR SHARE;
    IF saved.id IS NULL OR NOT team_private.is_for(saved, me) THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF EXISTS (SELECT FROM team_private.people p WHERE p.merchant_id = store AND p.account_id = me) THEN
        RETURN '{"outcome":"taken"}';
    END IF;
    -- An invitation is worth only what its giver may still give. Somebody else in the store can renew it.
    IF saved.expires_at <= clock_timestamp() OR NOT team_private.covers(saved.granted_by, store, saved.permissions)
        OR NOT (team_private.covers(saved.granted_by, store, '{vendor.team.invite}')
            OR team_private.covers(saved.granted_by, store, '{vendor.team.manage}')) THEN
        RETURN '{"outcome":"expired"}';
    END IF;
    UPDATE team_private.people p SET account_id = me, state = p.starts, expires_at = NULL,
        works_since = CASE p.starts WHEN 'active' THEN clock_timestamp() END, revision = p.revision + 1
    WHERE p.id = saved.id RETURNING * INTO saved;
    IF saved.state = 'active' THEN
        PERFORM team_private.write_member(store, me, saved.permissions, 'accept', saved.granted_by);
    END IF;
    PERFORM souqak.add_setting_line(store, 'team', saved.id, 'accept', saved.revision, '{}');
    RETURN jsonb_build_object('outcome', 'ok', 'store', store, 'status', saved.state);
END
$$;

REVOKE ALL ON team_private.roles, team_private.people FROM PUBLIC;
REVOKE ALL ON FUNCTION team_private.sorted(text[]), team_private.follow_record(text, jsonb), team_private.keep_people(),
    team_private.write_member(text, text, text[], text, text), team_private.held(team_private.people),
    team_private.covers(text, text, text[]), team_private.is_custom(team_private.people),
    team_private.person_view(team_private.people), team_private.lock_team(text), team_private.may_change_team(text, text),
    team_private.is_for(team_private.people, text),
    service_private.list_team(text, text, text, text, text, integer, integer),
    service_private.add_person(text, uuid, text, text, text, text, text, text),
    service_private.change_person(text, text, text, bigint, jsonb),
    service_private.own_invitations(), service_private.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.list_team(text, text, text, text, text, integer, integer),
    service_private.add_person(text, uuid, text, text, text, text, text, text),
    service_private.change_person(text, text, text, bigint, jsonb),
    service_private.own_invitations(), service_private.accept_invitation(text) TO sq_app;

COMMIT;
