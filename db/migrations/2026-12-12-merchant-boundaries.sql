-- Requires pre-provisioned unprivileged NOLOGIN roles sq_guest, sq_member, sq_publish.
-- Only the dedicated migration owner may SET ROLE sq_publish, never application principals.
BEGIN;
CREATE SCHEMA souqak;
REVOKE ALL ON SCHEMA souqak FROM PUBLIC;
GRANT USAGE ON SCHEMA souqak TO sq_guest, sq_member;

CREATE TABLE souqak.stores (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    active boolean NOT NULL DEFAULT false
);

-- The trusted principal is a database session identity, never an input field.
CREATE TABLE souqak.identities (
    user_id text PRIMARY KEY CHECK (user_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    principal name UNIQUE NOT NULL
);
CREATE TABLE souqak.memberships (
    user_id text REFERENCES souqak.identities,
    merchant_id text REFERENCES souqak.stores,
    active boolean NOT NULL DEFAULT false,
    permissions text[] NOT NULL DEFAULT '{}' CHECK (
        permissions <@ ARRAY[
            'vendor.catalog.read','vendor.catalog.publish','supplier.order.read',
            'supplier.document.read','investor.metrics.read',
            'factory.request.read','factory.attachment.read'
        ] AND coalesce(array_ndims(permissions), 1) = 1
    ),
    PRIMARY KEY (user_id, merchant_id)
);

CREATE TABLE souqak.products (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    slug text UNIQUE NOT NULL CHECK (slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    published boolean NOT NULL DEFAULT false,
    name_ar text NOT NULL CHECK (btrim(name_ar) <> ''),
    name_en text NOT NULL CHECK (btrim(name_en) <> ''),
    description_ar text NOT NULL CHECK (btrim(description_ar) <> ''),
    description_en text NOT NULL CHECK (btrim(description_en) <> ''),
    category text NOT NULL CHECK (category COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    brand text NOT NULL CHECK (btrim(brand) <> ''),
    price_halalas bigint NOT NULL CHECK (price_halalas BETWEEN 0 AND 9007199254740991),
    original_halalas bigint NOT NULL CHECK (original_halalas BETWEEN 0 AND 9007199254740991),
    rating numeric NOT NULL CHECK (rating BETWEEN 0 AND 5),
    store_label text NOT NULL CHECK (btrim(store_label) <> ''),
    cost_halalas bigint NOT NULL CHECK (cost_halalas >= 0)
);
CREATE INDEX products_by_merchant ON souqak.products (merchant_id);

CREATE TABLE souqak.orders (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    status text NOT NULL,
    notes text,
    UNIQUE (merchant_id, id)
);
CREATE TABLE souqak.requests (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    status text NOT NULL,
    notes text,
    UNIQUE (merchant_id, id)
);
CREATE TABLE souqak.documents (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    merchant_id text NOT NULL,
    order_id text,
    request_id text,
    CHECK (num_nonnulls(order_id, request_id) = 1),
    FOREIGN KEY (merchant_id, order_id) REFERENCES souqak.orders (merchant_id, id),
    FOREIGN KEY (merchant_id, request_id) REFERENCES souqak.requests (merchant_id, id),
    storage_key text GENERATED ALWAYS AS (
        merchant_id || CASE WHEN order_id IS NOT NULL THEN '/supplier-document/' || order_id
                            ELSE '/factory-attachment/' || request_id END || '/' || id
    ) STORED
);
CREATE INDEX documents_by_order ON souqak.documents (merchant_id, order_id);
CREATE INDEX documents_by_request ON souqak.documents (merchant_id, request_id);

ALTER TABLE souqak.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA souqak FROM PUBLIC, sq_guest, sq_member, sq_publish;

-- This owner-executed view is the complete guest surface. No base table grant is needed.
CREATE VIEW souqak.public_catalog WITH (security_barrier = true) AS
SELECT p.slug, p.name_ar, p.name_en, p.description_ar, p.description_en, p.category, p.brand,
       p.price_halalas, p.original_halalas, p.rating, p.store_label,
       '/design/' || p.slug || '.webp' AS image
FROM souqak.products p JOIN souqak.stores s ON s.id = p.merchant_id
WHERE p.published AND s.active;
GRANT SELECT ON souqak.public_catalog TO sq_guest, sq_member;

GRANT SELECT (id, slug, published) ON souqak.products TO sq_member;
GRANT SELECT (id), UPDATE (published) ON souqak.products TO sq_publish;
GRANT SELECT (id, status) ON souqak.orders, souqak.requests TO sq_member;
GRANT SELECT (id) ON souqak.documents TO sq_member;

-- A caller can select a merchant but cannot establish identity through a setting.
-- The schema owner can resolve protected memberships. Callers get only a boolean.
CREATE FUNCTION souqak.allowed(owner_id text, permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM souqak.identities i
        JOIN souqak.memberships m USING (user_id)
        JOIN souqak.stores s ON s.id = m.merchant_id
        WHERE i.principal = session_user
          AND m.merchant_id = owner_id
          AND m.merchant_id = current_setting('souqak.merchant_id', true)
          AND m.active AND permission = ANY(m.permissions)
          AND (permission <> 'vendor.catalog.publish' OR s.active)
    )
$$;
REVOKE ALL ON FUNCTION souqak.allowed(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.allowed(text, text) TO sq_member, sq_publish;

CREATE POLICY product_read ON souqak.products FOR SELECT TO sq_member
    USING (souqak.allowed(merchant_id, 'vendor.catalog.read'));
CREATE POLICY publication_target ON souqak.products FOR SELECT TO sq_publish
    USING (souqak.allowed(merchant_id, 'vendor.catalog.publish'));
CREATE POLICY publish_draft ON souqak.products FOR UPDATE TO sq_publish
    USING (NOT published AND souqak.allowed(merchant_id, 'vendor.catalog.publish'))
    WITH CHECK (published AND souqak.allowed(merchant_id, 'vendor.catalog.publish'));

-- WHERE id requires SELECT. Confine that privilege to a non-owner that is subject
-- to RLS, so a publish-only user can target a draft without reading draft IDs.
CREATE FUNCTION souqak.publish_product(target_id text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE souqak.products SET published = true WHERE id = target_id;
    RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION souqak.publish_product(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.publish_product(text) TO sq_member;
GRANT USAGE, CREATE ON SCHEMA souqak TO sq_publish;
ALTER FUNCTION souqak.publish_product(text) OWNER TO sq_publish;
REVOKE CREATE ON SCHEMA souqak FROM sq_publish;

CREATE POLICY order_read ON souqak.orders FOR SELECT TO sq_member
    USING (souqak.allowed(merchant_id, 'supplier.order.read'));
CREATE POLICY request_read ON souqak.requests FOR SELECT TO sq_member
    USING (souqak.allowed(merchant_id, 'factory.request.read'));
-- Composite foreign keys bind the parent to this merchant. Check both grants.
CREATE POLICY document_read ON souqak.documents FOR SELECT TO sq_member
    USING (
        (order_id IS NOT NULL AND souqak.allowed(merchant_id, 'supplier.order.read')
                              AND souqak.allowed(merchant_id, 'supplier.document.read'))
        OR
        (request_id IS NOT NULL AND souqak.allowed(merchant_id, 'factory.request.read')
                                AND souqak.allowed(merchant_id, 'factory.attachment.read'))
    );

-- Aggregate without disclosing the underlying order rows to an investor.
CREATE FUNCTION souqak.order_count() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.allowed(current_setting('souqak.merchant_id', true), 'investor.metrics.read')
        THEN (SELECT count(*) FROM souqak.orders
              WHERE merchant_id = current_setting('souqak.merchant_id', true))
    END
$$;
REVOKE ALL ON FUNCTION souqak.order_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.order_count() TO sq_member;
COMMIT;
