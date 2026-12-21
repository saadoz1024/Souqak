-- Disposable synthetic order-reader fixture. Apply as the checkout migration owner.
BEGIN;

CREATE TABLE inventory.synthetic_order_reads (
    account_id text,
    merchant_id text,
    request_key uuid,
    tenant_id text NOT NULL CHECK (tenant_id COLLATE "C" ~ '^[A-Za-z0-9_-]{1,80}$'),
    order_id text NOT NULL CHECK (order_id COLLATE "C" ~ '^[A-Za-z0-9_-]{1,80}$'),
    status text CHECK (status IN ('confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
    PRIMARY KEY (account_id, merchant_id, request_key),
    UNIQUE (account_id, tenant_id, order_id),
    FOREIGN KEY (account_id, merchant_id, request_key)
        REFERENCES inventory.checkout_orders (account_id, merchant_id, request_key)
);
REVOKE ALL ON inventory.synthetic_order_reads FROM PUBLIC, sq_shopper, sq_guest, sq_member, sq_publish;
ALTER TABLE inventory.synthetic_order_reads ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION souqak.read_synthetic_shopper_orders(account text, tenant text, selected_order text)
RETURNS TABLE ("accountId" text, "tenantId" text, id text, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT o.account_id, o.tenant_id, o.order_id,
           CASE WHEN selected_order IS NOT NULL THEN o.status END
    FROM inventory.synthetic_order_reads o
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    WHERE o.account_id = account AND o.account_id = souqak.shopper_id()
      AND o.tenant_id = tenant
      AND (selected_order IS NULL OR o.order_id = selected_order)
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

REVOKE ALL ON FUNCTION souqak.read_synthetic_shopper_orders(text,text,text) FROM PUBLIC;

COMMIT;
