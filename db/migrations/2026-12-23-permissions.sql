-- The one list of permission names. Apply after the app connection migration, under the same
-- migration owner. A later migration adds its own names and touches nobody else's:
--   INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.example.write', 'business');
-- Add the same name to lib/membership.ts. tests/permissions.mjs fails while the two differ.
--   business  granted to a member of a store. Check with souqak.allowed(store, name).
--   shopper   held by every confirmed account, for its own records only. Check with
--             souqak.shopper_allowed(name), and still compare the owner of the record.
BEGIN;

CREATE TABLE souqak.permissions (
    -- Lower-case words joined by dots. A word may contain hyphens.
    name text PRIMARY KEY
        CHECK (name COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$'),
    kind text NOT NULL CHECK (kind IN ('business', 'shopper'))
);
ALTER TABLE souqak.permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.permissions FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Exactly the names a membership could hold before this file, so nobody's access changes.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.catalog.read', 'business'),
    ('vendor.catalog.publish', 'business'),
    ('supplier.order.read', 'business'),
    ('supplier.document.read', 'business'),
    ('investor.metrics.read', 'business'),
    ('factory.request.read', 'business'),
    ('factory.attachment.read', 'business'),
    ('shopper.basket.own', 'shopper');

-- The trigger below replaces the fixed list of names. The constraint that stays gets a new
-- name on purpose: a migration that still replaces the old list fails instead of erasing names.
ALTER TABLE souqak.memberships
    DROP CONSTRAINT memberships_permissions_check,
    ADD CONSTRAINT memberships_permissions_flat CHECK (coalesce(array_ndims(permissions), 1) = 1);

CREATE FUNCTION souqak.check_membership_permissions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM unnest(NEW.permissions) AS given(name)
        WHERE NOT EXISTS (
            SELECT FROM souqak.permissions p WHERE p.name = given.name AND p.kind = 'business')
    ) THEN
        RAISE EXCEPTION 'A membership holds only known business permissions' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION souqak.check_membership_permissions() FROM PUBLIC;
CREATE TRIGGER check_membership_permissions AFTER INSERT OR UPDATE OF permissions ON souqak.memberships
    FOR EACH ROW EXECUTE FUNCTION souqak.check_membership_permissions();

-- True for a known person and a shopper name. It says nothing about who owns a record.
CREATE FUNCTION souqak.shopper_allowed(permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.request_user() IS NOT NULL AND EXISTS (
        SELECT FROM souqak.permissions p WHERE p.name = permission AND p.kind = 'shopper')
$$;
REVOKE ALL ON FUNCTION souqak.shopper_allowed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_allowed(text) TO sq_shopper;

COMMIT;
