-- Address book and the delivery copy for an order. Apply after the accounts, permissions and
-- products migrations, under the same migration owner.
-- The app reaches these tables only through the functions below. The person is always
-- souqak.request_user(), so somebody else's record answers exactly like a missing one.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.address.own', 'shopper');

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
CREATE FUNCTION souqak.add_address(new_id uuid, fields jsonb, make_default boolean, most integer) RETURNS jsonb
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
    IF held >= most THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    IF make_default THEN
        UPDATE souqak.shopper_addresses a SET is_default = false, revision = a.revision + 1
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
            UPDATE souqak.shopper_addresses a SET is_default = true, revision = a.revision + 1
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
        UPDATE souqak.shopper_addresses a SET is_default = false, revision = a.revision + 1
        WHERE a.account_id = person AND a.is_default;
    END IF;
    IF make_default OR fields IS DISTINCT FROM souqak.address_fields(saved) THEN
        UPDATE souqak.shopper_addresses a SET revision = a.revision + 1,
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

ALTER TABLE souqak.shopper_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.shopper_history, souqak.shopper_addresses
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
REVOKE ALL ON FUNCTION souqak.record_shopper_history(), souqak.hold_shopper(text),
    souqak.address_fields(souqak.shopper_addresses), souqak.address_book(text),
    souqak.read_addresses(), souqak.add_address(uuid, jsonb, boolean, integer),
    souqak.change_address(uuid, bigint, text, jsonb, boolean),
    souqak.copy_delivery(text, uuid, bigint, uuid, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_addresses(), souqak.add_address(uuid, jsonb, boolean, integer),
    souqak.change_address(uuid, bigint, text, jsonb, boolean),
    souqak.copy_delivery(text, uuid, bigint, uuid, bigint) TO sq_shopper;

COMMIT;
