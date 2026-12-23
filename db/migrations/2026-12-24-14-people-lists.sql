-- Address book, delivery copy for an order, profile, saved products, followed stores, search words,
-- favourite suppliers and factories, and the watchlist. Apply after the accounts, permissions, basket, directory and products migrations, under
-- the same migration owner.
-- The app reaches these tables only through the functions below. The person is always
-- souqak.request_user(), so somebody else's record answers exactly like a missing one.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.address.own', 'shopper'),
    ('shopper.profile.own', 'shopper'),
    ('shopper.saved.own', 'shopper'),
    ('shopper.follow.own', 'shopper'),
    ('shopper.search.own', 'shopper'),
    ('vendor.favorite.own', 'business'),
    ('supplier.favorite.own', 'business'),
    ('investor.watchlist.own', 'business');

-- Who, when and which fields. Never the values: they are personal, and what a person deletes must
-- be gone. That is also why there is no foreign key: these lines may outlive the account.
CREATE TABLE souqak.shopper_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id text NOT NULL,
    record text NOT NULL,
    record_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'delete')),
    fields text[] NOT NULL DEFAULT '{}',
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX shopper_history_by_record ON souqak.shopper_history (account_id, record, record_id, id);

-- For any table with an account_id. The arguments are the name of the record and its key column.
CREATE FUNCTION souqak.record_shopper_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
    changed text[] := '{}';
BEGIN
    IF TG_OP = 'UPDATE' THEN
        -- Under the names the screens use: first_name is written as firstName.
        SELECT array_agg(lower(left(c.name, 1)) || substr(c.name, 2) ORDER BY c.name) INTO changed
        FROM jsonb_each(to_jsonb(NEW) - 'revision') n JOIN jsonb_each(to_jsonb(OLD)) o USING (key),
            LATERAL (SELECT replace(initcap(replace(n.key, '_', ' ')), ' ', '') AS name) c
        WHERE n.value IS DISTINCT FROM o.value;
        IF changed IS NULL THEN RETURN NULL; END IF;
    END IF;
    INSERT INTO souqak.shopper_history (account_id, record, record_id, actor, action, fields)
    VALUES (saved->>'account_id', TG_ARGV[0], saved->>TG_ARGV[1],
        coalesce(souqak.request_user(), session_user::text),
        CASE TG_OP WHEN 'INSERT' THEN 'create' WHEN 'UPDATE' THEN 'edit' ELSE 'delete' END, changed);
    RETURN NULL;
END
$$;

-- The person who may change these records, or null. One change at a time per person, so that the
-- limit, the one default and a repeated key are judged after the change before.
CREATE FUNCTION souqak.hold_shopper(permission text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
BEGIN
    IF NOT souqak.shopper_allowed(permission) THEN RETURN NULL; END IF;
    PERFORM 1 FROM souqak.identities i WHERE i.user_id = person FOR NO KEY UPDATE;
    RETURN person;
END
$$;

CREATE TABLE souqak.shopper_addresses (
    account_id text NOT NULL REFERENCES souqak.identities ON DELETE CASCADE,
    -- The key that came with "add", so that a double click finds the first one.
    id uuid NOT NULL,
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    is_default boolean NOT NULL,
    added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    country text NOT NULL CHECK (country = 'SA'),
    first_name text NOT NULL CHECK (btrim(first_name) <> '' AND length(first_name) <= 100),
    last_name text NOT NULL CHECK (btrim(last_name) <> '' AND length(last_name) <= 100),
    region text NOT NULL CHECK (region IN ('riyadh', 'makkah', 'madinah', 'eastern', 'qassim', 'hail',
        'tabuk', 'northern-borders', 'jazan', 'najran', 'bahah', 'jawf', 'asir')),
    city text NOT NULL CHECK (btrim(city) <> '' AND length(city) <= 100),
    district text CHECK (btrim(district) <> '' AND length(district) <= 100),
    building text CHECK (btrim(building) <> '' AND length(building) <= 40),
    -- The list itself is in lib/server/addresses.ts, so a new type needs no migration.
    building_type text NOT NULL CHECK (building_type COLLATE "C" ~ '^[a-z]+(-[a-z]+)*$'),
    postal_code text NOT NULL CHECK (postal_code COLLATE "C" ~ '^[0-9]{5}$'),
    phone text NOT NULL CHECK (phone COLLATE "C" ~ '^[+]9665[0-9]{8}$'),
    full_address text NOT NULL CHECK (btrim(full_address) <> '' AND length(full_address) <= 500),
    PRIMARY KEY (account_id, id)
);
CREATE UNIQUE INDEX shopper_addresses_one_default ON souqak.shopper_addresses (account_id) WHERE is_default;
CREATE TRIGGER record_address_history AFTER INSERT OR UPDATE OR DELETE ON souqak.shopper_addresses
    FOR EACH ROW EXECUTE FUNCTION souqak.record_shopper_history('address', 'id');

-- What the person typed. An order keeps exactly this.
CREATE FUNCTION souqak.address_fields(a souqak.shopper_addresses) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'country', a.country, 'firstName', a.first_name, 'lastName', a.last_name,
        'region', a.region, 'city', a.city, 'district', a.district,
        'building', a.building, 'buildingType', a.building_type,
        'postalCode', a.postal_code, 'phone', a.phone, 'fullAddress', a.full_address)
$$;

CREATE FUNCTION souqak.address_book(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(souqak.address_fields(a) || jsonb_build_object(
        'id', a.id, 'revision', a.revision::text, 'isDefault', a.is_default)
        ORDER BY a.is_default DESC, a.added_at DESC, a.id), '[]')
    FROM souqak.shopper_addresses a WHERE a.account_id = person
$$;

CREATE FUNCTION souqak.read_addresses() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.shopper_allowed('shopper.address.own')
        THEN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(souqak.request_user()))
        ELSE jsonb_build_object('outcome', 'denied') END
$$;

-- Every change answers with the whole book, because it can also change the default of another address.
-- A person keeps at most 20 addresses. A setting that Saad has not decided yet. A caller can lower
-- "most", never raise it or switch it off.
CREATE FUNCTION souqak.add_address(new_id uuid, fields jsonb, make_default boolean, most integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.address.own');
    saved souqak.shopper_addresses%ROWTYPE;
    held integer;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = new_id;
    IF FOUND THEN
        -- The same click again. The same key with other words is a conflict.
        IF souqak.address_fields(saved) IS DISTINCT FROM fields THEN
            RETURN jsonb_build_object('outcome', 'used', 'revision', saved.revision::text);
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
    END IF;
    -- Added before and deleted since: a late repeat must not bring it back.
    IF EXISTS (SELECT FROM souqak.shopper_history h
               WHERE h.account_id = person AND h.record = 'address' AND h.record_id = new_id::text) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    SELECT count(*) INTO held FROM souqak.shopper_addresses a WHERE a.account_id = person;
    IF held >= least(most, 20) THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    IF make_default THEN
        UPDATE souqak.shopper_addresses a SET is_default = false
        WHERE a.account_id = person AND a.is_default;
    END IF;
    INSERT INTO souqak.shopper_addresses (account_id, id, is_default, country, first_name, last_name,
        region, city, district, building, building_type, postal_code, phone, full_address)
    VALUES (person, new_id, make_default OR held = 0, fields->>'country', fields->>'firstName',
        fields->>'lastName', fields->>'region', fields->>'city', fields->>'district',
        fields->>'building', fields->>'buildingType', fields->>'postalCode', fields->>'phone',
        fields->>'fullAddress');
    RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
END
$$;

-- make_default null leaves the default as it is.
CREATE FUNCTION souqak.change_address(
    target uuid, expected bigint, step text, fields jsonb, make_default boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.address.own');
    saved souqak.shopper_addresses%ROWTYPE;
BEGIN
    IF person IS NULL OR step IS NULL OR step NOT IN ('edit', 'default', 'delete') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = target;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;

    IF step = 'delete' THEN
        DELETE FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = target;
        IF saved.is_default THEN
            -- The newest one left takes over, so that a book is never without a default.
            UPDATE souqak.shopper_addresses a SET is_default = true
            WHERE a.account_id = person AND a.id = (
                SELECT n.id FROM souqak.shopper_addresses n WHERE n.account_id = person
                ORDER BY n.added_at DESC, n.id LIMIT 1);
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
    END IF;

    IF step = 'default' THEN
        fields := souqak.address_fields(saved);
        make_default := true;
    ELSIF saved.is_default AND NOT make_default THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'isDefault', 'error', 'choose_another');
    END IF;
    make_default := coalesce(make_default, false) AND NOT saved.is_default;
    IF make_default THEN
        UPDATE souqak.shopper_addresses a SET is_default = false
        WHERE a.account_id = person AND a.is_default;
    END IF;
    IF make_default OR fields IS DISTINCT FROM souqak.address_fields(saved) THEN
        UPDATE souqak.shopper_addresses a SET
            -- The version is of what an order copies. Becoming the default does not change it.
            revision = a.revision + (fields IS DISTINCT FROM souqak.address_fields(saved))::integer,
            is_default = a.is_default OR make_default, country = fields->>'country',
            first_name = fields->>'firstName', last_name = fields->>'lastName',
            region = fields->>'region', city = fields->>'city', district = fields->>'district',
            building = fields->>'building', building_type = fields->>'buildingType',
            postal_code = fields->>'postalCode', phone = fields->>'phone',
            full_address = fields->>'fullAddress'
        WHERE a.account_id = person AND a.id = target;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
END
$$;

-- For an order, inside the order's own transaction. The order keeps the copies, so a later edit or
-- deletion changes no order. The versions are the ones the person saw at checkout. Pickup has no
-- delivery address.
CREATE FUNCTION souqak.copy_delivery(
    method text, address uuid, address_revision bigint, billing uuid, billing_revision bigint
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    copies jsonb := jsonb_build_object('outcome', 'ok', 'address', NULL);
    chosen record;
    saved souqak.shopper_addresses%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.address.own')
        OR method IS NULL OR method NOT IN ('pickup', 'shipping') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    FOR chosen IN
        SELECT * FROM (VALUES ('address', address, address_revision), ('billing', billing, billing_revision))
            AS v (field, id, revision)
        WHERE v.field = 'billing' OR method = 'shipping'
    LOOP
        SELECT * INTO saved FROM souqak.shopper_addresses a
        WHERE a.account_id = souqak.request_user() AND a.id = chosen.id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'missing', 'field', chosen.field);
        END IF;
        IF saved.revision IS DISTINCT FROM chosen.revision THEN
            RETURN jsonb_build_object('outcome', 'stale', 'field', chosen.field,
                'revision', saved.revision::text);
        END IF;
        copies := copies || jsonb_build_object(chosen.field, souqak.address_fields(saved));
    END LOOP;
    RETURN copies;
END
$$;

CREATE FUNCTION souqak.utc_text(moment timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- One profile per person, from the moment the account is confirmed. Everything a person has not
-- filled in is null. The photo comes with piece 7, as a file attached to this record.
CREATE TABLE souqak.shopper_profiles (
    account_id text PRIMARY KEY REFERENCES souqak.identities ON DELETE CASCADE,
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    -- Null for an account that is older than this table: nobody recorded the day.
    since timestamptz,
    full_name text CHECK (btrim(full_name) <> '' AND length(full_name) <= 200),
    country text CHECK (country COLLATE "C" ~ '^[A-Z]{2}$'),
    language text CHECK (language IN ('ar', 'en')),
    birth_date date CHECK (birth_date >= DATE '1900-01-01' AND birth_date <= DATE '2200-01-01'),
    -- Only a number that was confirmed with a code.
    phone text CHECK (phone COLLATE "C" ~ '^[+]9665[0-9]{8}$'),
    -- The accounts keep only a digest of the address. This is the readable one, for its owner.
    email text CHECK (length(email) <= 254),
    -- The three interests chosen at registration, or none.
    interests text[] CHECK (cardinality(interests) = 3 AND array_position(interests, NULL) IS NULL
        AND interests <@ ARRAY['electronics', 'fashion', 'home', 'sports', 'beauty', 'grocery', 'toys']
        AND interests[1] <> interests[2] AND interests[1] <> interests[3] AND interests[2] <> interests[3])
);
INSERT INTO souqak.shopper_profiles (account_id) SELECT i.user_id FROM souqak.identities i;
CREATE FUNCTION souqak.start_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.shopper_profiles (account_id, since) VALUES (NEW.user_id, clock_timestamp());
    RETURN NULL;
END
$$;
CREATE TRIGGER start_profile AFTER INSERT ON souqak.identities
    FOR EACH ROW EXECUTE FUNCTION souqak.start_profile();
CREATE TRIGGER record_profile_history AFTER UPDATE ON souqak.shopper_profiles
    FOR EACH ROW EXECUTE FUNCTION souqak.record_shopper_history('profile', 'account_id');

-- What the profile form saves.
CREATE FUNCTION souqak.profile_fields(p souqak.shopper_profiles) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('fullName', p.full_name, 'country', p.country, 'language', p.language,
        'birthDate', p.birth_date, 'phone', p.phone, 'interests', to_jsonb(p.interests))
$$;

-- After a change of address the stored one no longer belongs to the account, so it is not shown.
CREATE FUNCTION souqak.owns_email(person text, address text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM auth_private.accounts a
        WHERE a.id = person AND a.email_key = encode(sha256(convert_to(address, 'UTF8')), 'hex'))
$$;

CREATE FUNCTION souqak.profile_answer(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok', 'profile', souqak.profile_fields(p) || jsonb_build_object(
        'revision', p.revision::text,
        'since', souqak.utc_text(p.since),
        'email', CASE WHEN souqak.owns_email(person, p.email) THEN p.email END))
    FROM souqak.shopper_profiles p WHERE p.account_id = person
$$;

CREATE FUNCTION souqak.read_profile() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.shopper_allowed('shopper.profile.own')
        THEN souqak.profile_answer(souqak.request_user())
        ELSE jsonb_build_object('outcome', 'denied') END
$$;

-- Changes only the fields that are given. A new phone number needs a code first, see below.
CREATE FUNCTION souqak.change_profile(expected bigint, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.profile.own');
    saved souqak.shopper_profiles%ROWTYPE;
    wanted jsonb;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF jsonb_typeof(fields) IS DISTINCT FROM 'object' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'profile', 'error', 'invalid');
    END IF;
    SELECT * INTO saved FROM souqak.shopper_profiles p WHERE p.account_id = person;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF fields->>'phone' IS NOT NULL AND fields->>'phone' IS DISTINCT FROM saved.phone THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'phone', 'error', 'confirm_first');
    END IF;
    -- A number that the person removes, or only asked a code for, is deleted everywhere.
    IF fields ? 'phone' AND fields->>'phone' IS NULL THEN
        DELETE FROM souqak.phone_codes c WHERE c.account_id = person;
    END IF;
    wanted := souqak.profile_fields(saved) || fields;
    IF wanted <> souqak.profile_fields(saved) THEN
        UPDATE souqak.shopper_profiles p SET revision = p.revision + 1,
            full_name = wanted->>'fullName', country = wanted->>'country', language = wanted->>'language',
            birth_date = (wanted->>'birthDate')::date, phone = wanted->>'phone',
            interests = CASE WHEN jsonb_typeof(wanted->'interests') = 'array'
                THEN ARRAY(SELECT jsonb_array_elements_text(wanted->'interests')) END
        WHERE p.account_id = person;
    END IF;
    RETURN souqak.profile_answer(person);
END
$$;

-- Keeps the address a person signed in with, only when it is the account's own. Anything else
-- changes nothing. The version stays, because no form edits the address.
CREATE FUNCTION souqak.remember_email(address text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE souqak.shopper_profiles p SET email = address
    WHERE p.account_id = souqak.request_user() AND p.email IS DISTINCT FROM address
        AND souqak.shopper_allowed('shopper.profile.own') AND souqak.owns_email(p.account_id, address);
    RETURN FOUND;
END
$$;

-- The newest code of each person, for a number that is not in the profile yet. Of the code only a
-- digest is kept. A confirmed line stays for a while, so that a double click is safe. Lines that ended
-- more than an hour ago are deleted, because they hold a phone number.
CREATE TABLE souqak.phone_codes (
    account_id text PRIMARY KEY REFERENCES souqak.identities ON DELETE CASCADE,
    key uuid NOT NULL,
    phone text NOT NULL CHECK (phone COLLATE "C" ~ '^[+]9665[0-9]{8}$'),
    digest text NOT NULL CHECK (digest COLLATE "C" ~ '^[a-f0-9]{64}$'),
    asked_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    tries integer NOT NULL DEFAULT 0,
    -- Set by the server when the message has left.
    sent boolean NOT NULL DEFAULT false,
    confirmed boolean NOT NULL DEFAULT false
);
CREATE INDEX phone_codes_by_end ON souqak.phone_codes (expires_at);

-- The caller sends the message only when "send" is true. A code lasts 5 minutes. The limits are fixed
-- here, so that no caller can raise them. Settings that Saad has not decided yet:
--   one person to one number: 2 an hour, 3 a day, so that one account cannot fill a number's budget;
--   one person, and one number: 5 an hour, 10 a day.
CREATE FUNCTION souqak.request_phone_code(new_key uuid, new_phone text, new_digest text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.profile.own');
    last souqak.phone_codes%ROWTYPE;
    number text;
    budget record;
    wait_ms bigint;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF new_phone IS NULL OR new_phone COLLATE "C" !~ '^[+]9665[0-9]{8}$' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'phone', 'error', 'invalid');
    END IF;
    DELETE FROM souqak.phone_codes c WHERE c.account_id IN (
        SELECT o.account_id FROM souqak.phone_codes o
        WHERE o.expires_at < clock_timestamp() - interval '1 hour' FOR UPDATE SKIP LOCKED);
    SELECT * INTO last FROM souqak.phone_codes c WHERE c.account_id = person AND c.key = new_key;
    IF FOUND THEN
        IF last.phone <> new_phone THEN
            RETURN jsonb_build_object('outcome', 'used');
        END IF;
        -- The same click again. A message that never left, or a code that has ended, is sent again. The
        -- half minute is for the double click whose first message is still on its way.
        IF last.confirmed OR (last.expires_at > clock_timestamp()
            AND (last.sent OR last.asked_at > clock_timestamp() - interval '30 seconds')) THEN
            RETURN jsonb_build_object('outcome', 'ok', 'send', false);
        END IF;
    END IF;
    IF EXISTS (SELECT FROM souqak.shopper_profiles p WHERE p.account_id = person AND p.phone = new_phone) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'phone', 'error', 'unchanged');
    END IF;
    number := encode(sha256(convert_to(new_phone, 'UTF8')), 'hex');
    -- A request that one limit refuses counts against none of them: the block takes the counting back.
    BEGIN
        FOR budget IN SELECT * FROM (VALUES
            ('phoneCodePair:' || person || ':' || number, 2, 3600000::bigint),
            ('phoneCodePairDay:' || person || ':' || number, 3, 86400000),
            ('phoneCode:' || person, 5, 3600000),
            ('phoneCodeDay:' || person, 10, 86400000),
            ('phoneCodeTo:' || number, 5, 3600000),
            ('phoneCodeToDay:' || number, 10, 86400000)
        ) AS v (key, most, window_ms) LOOP
            wait_ms := auth_private.throttle(budget.key, budget.most, budget.window_ms,
                (extract(epoch FROM clock_timestamp()) * 1000)::bigint);
            IF wait_ms IS NOT NULL THEN RAISE SQLSTATE 'SQ429'; END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ429' THEN
        RETURN jsonb_build_object('outcome', 'too_many', 'retryAfterMs', wait_ms);
    END;
    INSERT INTO souqak.phone_codes (account_id, key, phone, digest, asked_at, expires_at)
    VALUES (person, new_key, new_phone, new_digest, clock_timestamp(), clock_timestamp() + interval '5 minutes')
    ON CONFLICT (account_id) DO UPDATE SET key = excluded.key, phone = excluded.phone,
        digest = excluded.digest, asked_at = excluded.asked_at, expires_at = excluded.expires_at,
        tries = 0, sent = false, confirmed = false;
    RETURN jsonb_build_object('outcome', 'ok', 'send', true);
END
$$;

CREATE FUNCTION souqak.mark_phone_code_sent(sent_key uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE souqak.phone_codes c SET sent = true
    WHERE c.account_id = souqak.request_user() AND c.key = sent_key
        AND souqak.shopper_allowed('shopper.profile.own')
$$;

-- When the message could not be sent, so that the same key can try again.
CREATE FUNCTION souqak.forget_phone_code(old_key uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM souqak.phone_codes c
    WHERE c.account_id = souqak.request_user() AND c.key = old_key AND NOT c.confirmed
        AND souqak.shopper_allowed('shopper.profile.own')
$$;

-- Five tries for one code.
CREATE FUNCTION souqak.confirm_phone(sent_key uuid, typed_digest text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.profile.own');
    sent souqak.phone_codes%ROWTYPE;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO sent FROM souqak.phone_codes c WHERE c.account_id = person AND c.key = sent_key;
    IF NOT FOUND OR (NOT sent.confirmed
        AND (sent.expires_at <= clock_timestamp() OR sent.tries >= 5)) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'code', 'error', 'expired');
    END IF;
    IF sent.digest IS DISTINCT FROM typed_digest THEN
        UPDATE souqak.phone_codes c SET tries = c.tries + 1 WHERE c.account_id = person;
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'code', 'error', 'invalid');
    END IF;
    IF NOT sent.confirmed THEN
        UPDATE souqak.phone_codes c SET confirmed = true WHERE c.account_id = person;
        UPDATE souqak.shopper_profiles p SET phone = sent.phone, revision = p.revision + 1
        WHERE p.account_id = person;
    END IF;
    RETURN souqak.profile_answer(person);
END
$$;

---------------------------------------------------------------------------------------------------
-- Saved products, favourite suppliers and an investor's watchlist. Each thing once per person. A list
-- leaves out what is not on sale or not to be seen now, and says how many that is.

-- A saved product is the same row as the basket line, so saving never makes a second one. The time is
-- kept while it stays saved, whoever changes the row.
ALTER TABLE souqak.shopper_items ADD COLUMN saved_at timestamptz;
UPDATE souqak.shopper_items SET saved_at = clock_timestamp() WHERE saved;
CREATE FUNCTION souqak.time_saved_item() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    NEW.saved_at := CASE WHEN NOT NEW.saved THEN NULL
        WHEN TG_OP = 'UPDATE' THEN coalesce(OLD.saved_at, clock_timestamp())
        ELSE clock_timestamp() END;
    RETURN NEW;
END
$$;
CREATE TRIGGER time_saved_item BEFORE INSERT OR UPDATE ON souqak.shopper_items
    FOR EACH ROW EXECUTE FUNCTION souqak.time_saved_item();

-- Save or remove. Does not raise the version of the basket: checkout compares it, and no quantity
-- changes here. At most 500 saved products.
CREATE FUNCTION souqak.set_saved(listing text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    found_product record;
    target text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.saved.own') OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The basket writes the same rows, and waits for the same lock.
    INSERT INTO souqak.shopper_baskets (account_id) VALUES (person) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR UPDATE;

    SELECT c.product_id, c.merchant_id, c.legacy_selection INTO found_product
    FROM souqak.shopper_catalog c WHERE c.slug = listing;
    IF wanted THEN
        IF found_product.product_id IS NULL THEN
            RETURN jsonb_build_object('outcome', 'missing', 'field', 'slug');
        END IF;
        target := found_product.product_id;
    ELSE
        -- Also a product that is no longer on sale can be removed.
        target := coalesce((SELECT i.product_id FROM souqak.shopper_items i
            WHERE i.account_id = person AND i.slug = listing), found_product.product_id);
        DELETE FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.product_id = target AND i.quantity IS NULL;
        UPDATE souqak.shopper_items i SET saved = false
        WHERE i.account_id = person AND i.product_id = target AND i.saved;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;

    -- By product, so that a changed address of the listing cannot save it twice.
    IF EXISTS (SELECT FROM souqak.shopper_items i
               WHERE i.account_id = person AND i.product_id = target AND i.saved) THEN
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF (SELECT count(*) FROM souqak.shopper_items i WHERE i.account_id = person AND i.saved) >= 500 THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    UPDATE souqak.shopper_items i SET saved = true
    WHERE i.account_id = person AND i.slug = (SELECT o.slug FROM souqak.shopper_items o
        WHERE o.account_id = person AND o.product_id = target ORDER BY o.slug = listing DESC, o.slug LIMIT 1);
    IF NOT FOUND THEN
        INSERT INTO souqak.shopper_items
            (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
        VALUES (person, listing, NULL, true, target, found_product.merchant_id, found_product.legacy_selection)
        ON CONFLICT (account_id, slug) DO NOTHING;
        -- The basket still holds another product under this address.
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'used');
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

CREATE FUNCTION souqak.list_saved(page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    result jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.saved.own') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT i.product_id, max(i.saved_at) AS saved_at FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.saved GROUP BY i.product_id
    ), shown AS (
        SELECT c.slug, c.product_id, m.saved_at, p.name_ar, p.name_en, p.price_halalas,
            p.original_halalas, p.rating, p.store_label, p.image, c.merchant_id
        FROM mine m
        JOIN souqak.shopper_catalog c ON c.product_id = m.product_id
        JOIN souqak.public_catalog p ON p.slug = c.slug
    ), part AS (
        SELECT * FROM shown ORDER BY saved_at DESC, slug LIMIT size OFFSET (page - 1) * size
    ), named AS (
        SELECT s.*, n.name_ar AS store_ar, n.name_en AS store_en
        FROM part s CROSS JOIN LATERAL souqak.order_store_name(s.merchant_id) n
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'slug', s.slug, 'productId', s.product_id, 'savedAt', souqak.utc_text(s.saved_at),
            'nameAr', s.name_ar, 'nameEn', s.name_en, 'priceMinor', s.price_halalas,
            'originalMinor', s.original_halalas, 'currency', 'SAR', 'rating', s.rating,
            'store', s.store_label, 'storeId', s.merchant_id, 'storeAr', s.store_ar, 'storeEn', s.store_en,
            'image', s.image) ORDER BY s.saved_at DESC, s.slug)
            FROM named s), '[]')) INTO result;
    RETURN result;
END
$$;

-- What a business keeps a heart on. Of the person, for the business they act for.
CREATE TABLE souqak.business_hearts (
    account_id text NOT NULL REFERENCES souqak.identities ON DELETE CASCADE,
    merchant_id text NOT NULL REFERENCES souqak.stores ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('supplier', 'factory', 'investment', 'product')),
    -- The store itself, or for 'product' the product of a supplier. A public id in the directory can
    -- change, and is never stored. No link: a target that is gone is left out of the lists like a hidden one.
    target_id text NOT NULL,
    added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, merchant_id, kind, target_id)
);

-- The business of this request, when the person may act for it with this right. Or null.
CREATE FUNCTION souqak.heart_business(permission text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := nullif(current_setting('souqak.merchant_id', true), '');
BEGIN
    IF business IS NULL OR NOT souqak.allowed(business, permission) THEN RETURN NULL; END IF;
    RETURN business;
END
$$;

-- May an investor be shown this store? No table says yet that a store agreed to it (piece 18 decides
-- here). Until then: the store is open.
CREATE FUNCTION souqak.investor_may_see(store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.active);
END
$$;

-- At most 500 hearts of one kind per person and business.
CREATE FUNCTION souqak.put_heart(business text, heart text, target text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- One change at a time per person, so that the count holds also for two saves at the same moment.
    PERFORM 1 FROM souqak.identities i WHERE i.user_id = souqak.request_user() FOR NO KEY UPDATE;
    IF EXISTS (SELECT FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
               AND h.merchant_id = business AND h.kind = heart AND h.target_id = target) THEN
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF (SELECT count(*) FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
        AND h.merchant_id = business AND h.kind = heart) >= 500 THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id)
    VALUES (souqak.request_user(), business, heart, target) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- A vendor keeps suppliers, a supplier keeps factories: the two directories.
CREATE FUNCTION souqak.favorite_permission(profile_kind text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE profile_kind WHEN 'supplier' THEN 'vendor.favorite.own'
        WHEN 'factory' THEN 'supplier.favorite.own' END
$$;

CREATE FUNCTION souqak.set_favorite_profile(profile_kind text, public_id text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business(souqak.favorite_permission(profile_kind));
    target text;
BEGIN
    IF business IS NULL OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.merchant_id INTO target FROM directory.profiles p
    WHERE p.kind = profile_kind AND p.item->>'id' = public_id;
    IF NOT wanted THEN
        -- The same answer for every id, so that removing tells nothing about who exists.
        DELETE FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
            AND h.merchant_id = business AND h.kind = profile_kind AND h.target_id = target;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF NOT EXISTS (SELECT FROM directory.profiles p JOIN souqak.stores s ON s.id = p.merchant_id
                   WHERE p.merchant_id = target AND p.kind = profile_kind AND p.active AND p.listed AND s.active) THEN
        RETURN jsonb_build_object('outcome', 'missing', 'field', profile_kind);
    END IF;
    RETURN souqak.put_heart(business, profile_kind, target);
END
$$;

CREATE FUNCTION souqak.list_favorite_profiles(profile_kind text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business(souqak.favorite_permission(profile_kind));
    result jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT h.target_id, h.added_at FROM souqak.business_hearts h
        WHERE h.account_id = souqak.request_user() AND h.merchant_id = business AND h.kind = profile_kind
    ), shown AS (
        SELECT m.added_at, p.item FROM mine m
        JOIN directory.profiles p ON p.merchant_id = m.target_id AND p.kind = profile_kind
        JOIN souqak.stores s ON s.id = p.merchant_id
        WHERE p.active AND p.listed AND s.active
    ), part AS (
        SELECT * FROM shown ORDER BY added_at DESC, item->>'id' LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object(profile_kind, s.item,
            'addedAt', souqak.utc_text(s.added_at)) ORDER BY s.added_at DESC, s.item->>'id')
            FROM part s), '[]')) INTO result;
    RETURN result;
END
$$;

-- A supplier's product that a vendor keeps. No reader for traders exists yet (piece 6): until it does,
-- published, in an open supplier store that the directory shows. That piece replaces this.
CREATE VIEW souqak.trader_products AS
    SELECT p.id, p.name_ar, p.name_en, p.price_halalas, d.item->>'id' AS supplier
    FROM souqak.products p
    JOIN souqak.stores s ON s.id = p.merchant_id AND s.active AND s.kind = 'supplier'
    JOIN directory.profiles d ON d.merchant_id = s.id AND d.kind = 'supplier' AND d.active AND d.listed
    WHERE p.published;

CREATE FUNCTION souqak.set_favorite_product(product text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business('vendor.favorite.own');
BEGIN
    IF business IS NULL OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT wanted THEN
        DELETE FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
            AND h.merchant_id = business AND h.kind = 'product' AND h.target_id = product;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.trader_products t WHERE t.id = product) THEN
        RETURN jsonb_build_object('outcome', 'missing', 'field', 'product');
    END IF;
    RETURN souqak.put_heart(business, 'product', product);
END
$$;

CREATE FUNCTION souqak.list_favorite_products(page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business('vendor.favorite.own');
    result jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT h.target_id, h.added_at FROM souqak.business_hearts h
        WHERE h.account_id = souqak.request_user() AND h.merchant_id = business AND h.kind = 'product'
    ), shown AS (
        SELECT t.*, m.added_at FROM mine m JOIN souqak.trader_products t ON t.id = m.target_id
    ), part AS (
        SELECT * FROM shown ORDER BY added_at DESC, id LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('productId', s.id, 'supplier', s.supplier,
            'nameAr', s.name_ar, 'nameEn', s.name_en, 'priceMinor', s.price_halalas, 'currency', 'SAR',
            'addedAt', souqak.utc_text(s.added_at)) ORDER BY s.added_at DESC, s.id) FROM part s), '[]')) INTO result;
    RETURN result;
END
$$;

CREATE FUNCTION souqak.set_watched(store text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business('investor.watchlist.own');
BEGIN
    IF business IS NULL OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT wanted THEN
        DELETE FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
            AND h.merchant_id = business AND h.kind = 'investment' AND h.target_id = store;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF NOT souqak.investor_may_see(store) THEN
        RETURN jsonb_build_object('outcome', 'missing', 'field', 'store');
    END IF;
    RETURN souqak.put_heart(business, 'investment', store);
END
$$;

CREATE FUNCTION souqak.list_watched(page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business('investor.watchlist.own');
    result jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT h.target_id, h.added_at FROM souqak.business_hearts h
        WHERE h.account_id = souqak.request_user() AND h.merchant_id = business AND h.kind = 'investment'
    ), shown AS (
        SELECT * FROM mine m WHERE souqak.investor_may_see(m.target_id)
    ), part AS (
        SELECT * FROM shown ORDER BY added_at DESC, target_id LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('store', s.target_id,
            'addedAt', souqak.utc_text(s.added_at)) ORDER BY s.added_at DESC, s.target_id)
            FROM part s), '[]')) INTO result;
    RETURN result;
END
$$;

---------------------------------------------------------------------------------------------------
-- A shopper follows a store. Only a store that sells to the public can be followed, and its number of
-- followers is public. Who follows is not.
CREATE TABLE souqak.shopper_follows (
    account_id text NOT NULL REFERENCES souqak.identities ON DELETE CASCADE,
    store_id text NOT NULL REFERENCES souqak.stores ON DELETE CASCADE,
    followed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, store_id)
);
CREATE INDEX shopper_follows_by_store ON souqak.shopper_follows (store_id);

-- At most 500.
CREATE FUNCTION souqak.set_followed(store text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.follow.own');
BEGIN
    IF person IS NULL OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT wanted THEN
        DELETE FROM souqak.shopper_follows f WHERE f.account_id = person AND f.store_id = store;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.open_shops s WHERE s.id = store) THEN
        RETURN jsonb_build_object('outcome', 'missing', 'field', 'store');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.shopper_follows f WHERE f.account_id = person AND f.store_id = store)
        AND (SELECT count(*) FROM souqak.shopper_follows f WHERE f.account_id = person) >= 500 THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    INSERT INTO souqak.shopper_follows (account_id, store_id) VALUES (person, store) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

CREATE FUNCTION souqak.list_followed(page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    result jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.follow.own') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT f.store_id, f.followed_at FROM souqak.shopper_follows f WHERE f.account_id = person
    ), shown AS (
        SELECT m.* FROM mine m JOIN souqak.open_shops s ON s.id = m.store_id
    ), part AS (
        SELECT * FROM shown ORDER BY followed_at DESC, store_id LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('store', s.store_id,
            'followedAt', souqak.utc_text(s.followed_at)) ORDER BY s.followed_at DESC, s.store_id)
            FROM part s), '[]')) INTO result;
    RETURN result;
END
$$;

-- For anybody, also a guest. A store that the public cannot see answers like one that does not exist.
CREATE FUNCTION souqak.store_followers(store text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN EXISTS (SELECT FROM souqak.open_shops s WHERE s.id = store)
        THEN jsonb_build_object('outcome', 'ok',
            'followers', (SELECT count(*) FROM souqak.shopper_follows f WHERE f.store_id = store))
        ELSE jsonb_build_object('outcome', 'missing') END
$$;

-- The last five words a signed-in person searched for, each once. Only that person reads them, and
-- what they remove is gone.
CREATE TABLE souqak.shopper_searches (
    account_id text NOT NULL REFERENCES souqak.identities ON DELETE CASCADE,
    term text NOT NULL CHECK (btrim(term) <> '' AND length(term) <= 100),
    searched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, term)
);

CREATE FUNCTION souqak.search_words(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok', 'terms', coalesce(jsonb_agg(t.term ORDER BY t.searched_at DESC, t.term), '[]'))
    FROM souqak.shopper_searches t WHERE t.account_id = person
$$;

-- step: 'read', 'add' the word, 'remove' the word, or 'clear' all. Answers with what is left.
CREATE FUNCTION souqak.search_history(step text, word text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.search.own');
BEGIN
    IF person IS NULL OR step IS NULL OR step NOT IN ('read', 'add', 'remove', 'clear') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF step = 'add' THEN
        INSERT INTO souqak.shopper_searches (account_id, term) VALUES (person, word)
        ON CONFLICT (account_id, term) DO UPDATE SET searched_at = clock_timestamp();
        DELETE FROM souqak.shopper_searches t WHERE t.account_id = person AND t.term NOT IN (
            SELECT n.term FROM souqak.shopper_searches n WHERE n.account_id = person
            ORDER BY n.searched_at DESC, n.term LIMIT 5);
    ELSIF step <> 'read' THEN
        DELETE FROM souqak.shopper_searches t WHERE t.account_id = person AND (step = 'clear' OR t.term = word);
    END IF;
    RETURN souqak.search_words(person);
END
$$;

ALTER TABLE souqak.shopper_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.phone_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.business_hearts ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_searches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.shopper_history, souqak.shopper_addresses, souqak.shopper_profiles, souqak.phone_codes,
    souqak.business_hearts, souqak.shopper_follows, souqak.shopper_searches
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
REVOKE ALL ON FUNCTION souqak.record_shopper_history(), souqak.hold_shopper(text),
    souqak.address_fields(souqak.shopper_addresses), souqak.address_book(text), souqak.start_profile(),
    souqak.profile_fields(souqak.shopper_profiles), souqak.owns_email(text, text),
    souqak.profile_answer(text), souqak.utc_text(timestamptz), souqak.time_saved_item(),
    souqak.heart_business(text), souqak.investor_may_see(text), souqak.put_heart(text, text, text),
    souqak.favorite_permission(text), souqak.search_words(text) FROM PUBLIC;
REVOKE ALL ON souqak.trader_products FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
DO $$
DECLARE
    signature text;
BEGIN
    FOREACH signature IN ARRAY ARRAY[
        'read_addresses()', 'add_address(uuid, jsonb, boolean, integer)',
        'change_address(uuid, bigint, text, jsonb, boolean)',
        'copy_delivery(text, uuid, bigint, uuid, bigint)',
        'read_profile()', 'change_profile(bigint, jsonb)', 'remember_email(text)',
        'request_phone_code(uuid, text, text)', 'mark_phone_code_sent(uuid)', 'forget_phone_code(uuid)',
        'confirm_phone(uuid, text)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION souqak.%s FROM PUBLIC', signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION souqak.%s TO sq_shopper', signature);
    END LOOP;
    FOREACH signature IN ARRAY ARRAY['set_saved(text, boolean)', 'list_saved(integer, integer)',
        'set_followed(text, boolean)', 'list_followed(integer, integer)', 'search_history(text, text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION souqak.%s FROM PUBLIC', signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION souqak.%s TO sq_shopper', signature);
    END LOOP;
    REVOKE ALL ON FUNCTION souqak.store_followers(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION souqak.store_followers(text) TO sq_guest, sq_shopper, sq_member;
    FOREACH signature IN ARRAY ARRAY['set_favorite_profile(text, text, boolean)',
        'list_favorite_profiles(text, integer, integer)', 'set_watched(text, boolean)',
        'set_favorite_product(text, boolean)', 'list_favorite_products(integer, integer)',
        'list_watched(integer, integer)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION souqak.%s FROM PUBLIC', signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION souqak.%s TO sq_member', signature);
    END LOOP;
END
$$;

COMMIT;
