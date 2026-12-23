-- The one list of permission names. Apply after the app connection migration, under the same
-- migration owner. A later migration adds its own names and touches nobody else's:
--   INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.example.write', 'business');
-- Add the same name to lib/membership.ts. tests/permissions.mjs fails while the two differ.
--   business  granted to a member of a store. Check with souqak.allowed(store, name).
--   shopper   held by every confirmed account, for its own records only. Check with
--             souqak.shopper_allowed(name), and still compare the owner of the record.
--   staff     granted to a person who works for Souqak and belongs to no store. Check with
--             souqak.staff_allowed(name).
BEGIN;

CREATE TABLE souqak.permissions (
    -- Lower-case words joined by dots. A word may contain hyphens.
    name text PRIMARY KEY
        CHECK (name COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$'),
    kind text NOT NULL CHECK (kind IN ('business', 'shopper', 'staff'))
);

-- Nobody is staff after this file. The database owner enters the first person.
CREATE TABLE souqak.staff (
    user_id text PRIMARY KEY REFERENCES souqak.identities,
    active boolean NOT NULL,
    permissions text[] NOT NULL
        CONSTRAINT staff_permissions_flat CHECK (coalesce(array_ndims(permissions), 1) = 1)
);

ALTER TABLE souqak.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.permissions, souqak.staff
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Exactly the names a membership could hold before this file, so nobody's access changes.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.catalog.read', 'business'),
    ('vendor.catalog.publish', 'business'),
    ('supplier.order.read', 'business'),
    ('supplier.document.read', 'business'),
    ('investor.metrics.read', 'business'),
    ('factory.request.read', 'business'),
    ('factory.attachment.read', 'business');

-- The trigger below replaces the fixed list of names. The constraint that stays gets a new
-- name on purpose: a migration that still replaces the old list fails instead of erasing names.
ALTER TABLE souqak.memberships
    DROP CONSTRAINT memberships_permissions_check,
    ADD CONSTRAINT memberships_permissions_flat CHECK (coalesce(array_ndims(permissions), 1) = 1);

-- Every name in the row must be known, with the kind the trigger names.
CREATE FUNCTION souqak.check_permission_names() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM unnest(NEW.permissions) AS given(name)
        WHERE NOT EXISTS (
            SELECT FROM souqak.permissions p WHERE p.name = given.name AND p.kind = TG_ARGV[0])
    ) THEN
        RAISE EXCEPTION 'Only known % permissions belong in %', TG_ARGV[0], TG_TABLE_NAME
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION souqak.check_permission_names() FROM PUBLIC;
CREATE TRIGGER check_permission_names AFTER INSERT OR UPDATE OF permissions ON souqak.memberships
    FOR EACH ROW EXECUTE FUNCTION souqak.check_permission_names('business');
CREATE TRIGGER check_permission_names AFTER INSERT OR UPDATE OF permissions ON souqak.staff
    FOR EACH ROW EXECUTE FUNCTION souqak.check_permission_names('staff');

-- True for a known person and a shopper name. It says nothing about who owns a record.
-- Row rules ask this and the next one for every row, so both are plpgsql: PostgreSQL plans an SQL
-- function again on every call.
CREATE FUNCTION souqak.shopper_allowed(permission text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN souqak.request_user() IS NOT NULL AND EXISTS (
        SELECT FROM souqak.permissions p WHERE p.name = permission AND p.kind = 'shopper');
END
$$;
REVOKE ALL ON FUNCTION souqak.shopper_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_allowed(text) TO sq_shopper;

-- True for an active staff member who holds this staff name.
CREATE FUNCTION souqak.staff_allowed(permission text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (
        SELECT FROM souqak.staff s
        JOIN souqak.permissions p ON p.name = ANY(s.permissions)
        WHERE s.user_id = souqak.request_user() AND s.active
          AND p.name = permission AND p.kind = 'staff');
END
$$;
REVOKE ALL ON FUNCTION souqak.staff_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.staff_allowed(text) TO sq_member;

-- The name for people, which the first product takes over. The next ones take the name that the
-- store's products carry. Null for a store from before this file.
ALTER TABLE souqak.stores ADD COLUMN label text CHECK (btrim(label) <> '');

-- A store has no name of its own yet, only the label on its products.
CREATE FUNCTION souqak.order_store_name(store text) RETURNS TABLE (name_ar text, name_en text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT label, label FROM (
        SELECT coalesce((SELECT s.label FROM souqak.stores s WHERE s.id = store),
                        (SELECT p.store_label FROM souqak.products p
                         WHERE p.merchant_id = store AND p.published ORDER BY p.id LIMIT 1), store) AS label) AS found
$$;
REVOKE ALL ON FUNCTION souqak.order_store_name(text) FROM PUBLIC;

COMMIT;
