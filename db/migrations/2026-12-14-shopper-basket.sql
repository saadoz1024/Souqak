-- Local prototype. Provision sq_shopper NOLOGIN separately. Only dedicated
-- unprivileged server principals inherit it. Map J1 UUIDs in identities.
BEGIN;
GRANT USAGE ON SCHEMA souqak TO sq_shopper;

-- Keep identities and first slug bindings after a listing or store disappears.
-- The seed records the catalog at migration time, so it cannot establish a
-- pre-migration guest draft's selection.
-- The application roles cannot change this history.
LOCK TABLE souqak.stores, souqak.products IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE souqak.basket_merchant_identities (
    merchant_id text PRIMARY KEY
);
CREATE TABLE souqak.basket_product_identities (
    product_id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES souqak.basket_merchant_identities,
    UNIQUE (product_id, merchant_id)
);
CREATE TABLE souqak.basket_slug_origins (
    slug text PRIMARY KEY,
    product_id text NOT NULL REFERENCES souqak.basket_product_identities
);
INSERT INTO souqak.basket_merchant_identities SELECT id FROM souqak.stores;
INSERT INTO souqak.basket_product_identities SELECT id, merchant_id FROM souqak.products;
INSERT INTO souqak.basket_slug_origins SELECT slug, id FROM souqak.products;

CREATE FUNCTION souqak.record_basket_merchant_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO souqak.basket_merchant_identities VALUES (NEW.id);
    ELSIF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Merchant identity is immutable' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END
$$;
CREATE FUNCTION souqak.record_basket_product_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO souqak.basket_product_identities VALUES (NEW.id, NEW.merchant_id);
    ELSIF (NEW.id, NEW.merchant_id) IS DISTINCT FROM (OLD.id, OLD.merchant_id) THEN
        RAISE EXCEPTION 'Product identity is immutable' USING ERRCODE = '23514';
    ELSIF NEW.slug = OLD.slug THEN
        RETURN NULL;
    END IF;
    INSERT INTO souqak.basket_slug_origins VALUES (NEW.slug, NEW.id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION souqak.record_basket_merchant_identity(),
    souqak.record_basket_product_identity() FROM PUBLIC;
CREATE TRIGGER record_basket_merchant_identity AFTER INSERT OR UPDATE ON souqak.stores
    FOR EACH ROW EXECUTE FUNCTION souqak.record_basket_merchant_identity();
CREATE TRIGGER record_basket_product_identity AFTER INSERT OR UPDATE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.record_basket_product_identity();

CREATE VIEW souqak.shopper_catalog AS
SELECT p.slug, p.id AS product_id, p.merchant_id, c.price_halalas,
    (o.product_id = p.id) AS legacy_selection
FROM souqak.public_catalog c
JOIN souqak.products p USING (slug)
JOIN souqak.basket_slug_origins o USING (slug);
REVOKE ALL ON souqak.basket_merchant_identities, souqak.basket_product_identities,
    souqak.basket_slug_origins, souqak.shopper_catalog FROM PUBLIC, sq_guest, sq_member, sq_publish;
GRANT SELECT ON souqak.shopper_catalog TO sq_shopper;

CREATE FUNCTION souqak.shopper_id() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT user_id FROM souqak.identities WHERE principal = session_user
$$;
REVOKE ALL ON FUNCTION souqak.shopper_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_id() TO sq_shopper;

CREATE TABLE souqak.shopper_baskets (
    account_id text PRIMARY KEY REFERENCES souqak.identities,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);
CREATE TABLE souqak.shopper_items (
    account_id text REFERENCES souqak.shopper_baskets,
    slug text CHECK (slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    quantity smallint CHECK (quantity BETWEEN 1 AND 99),
    saved boolean NOT NULL,
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    legacy_selection boolean NOT NULL,
    PRIMARY KEY (account_id, slug),
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.basket_product_identities (product_id, merchant_id),
    CHECK (saved OR quantity IS NOT NULL)
);
-- Global uniqueness prevents a second account claiming the same guest snapshot.
CREATE TABLE souqak.shopper_merges (
    merge_id uuid PRIMARY KEY,
    account_id text NOT NULL REFERENCES souqak.shopper_baskets
);
ALTER TABLE souqak.shopper_baskets ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_merges ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_basket ON souqak.shopper_baskets TO sq_shopper
    USING (account_id = souqak.shopper_id()) WITH CHECK (account_id = souqak.shopper_id());
CREATE POLICY own_items ON souqak.shopper_items TO sq_shopper
    USING (account_id = souqak.shopper_id()) WITH CHECK (account_id = souqak.shopper_id());
CREATE POLICY claim_once ON souqak.shopper_merges FOR INSERT TO sq_shopper
    WITH CHECK (account_id = souqak.shopper_id());
REVOKE ALL ON souqak.shopper_baskets, souqak.shopper_items, souqak.shopper_merges
    FROM PUBLIC, sq_guest, sq_member, sq_publish;
GRANT SELECT, INSERT (account_id), UPDATE (revision) ON souqak.shopper_baskets TO sq_shopper;
GRANT SELECT, INSERT, UPDATE (quantity, saved), DELETE ON souqak.shopper_items TO sq_shopper;
GRANT INSERT ON souqak.shopper_merges TO sq_shopper;
COMMIT;
