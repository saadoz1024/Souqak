BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.finance.read', 'business'),
    ('vendor.wallet-reference.export', 'business');

CREATE TABLE souqak.synthetic_wallet_transactions (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    id uuid NOT NULL,
    operation text NOT NULL CHECK (operation IN ('earnings', 'fee')),
    order_number text NOT NULL CHECK (order_number COLLATE "C" ~ '^[0-9]{1,18}$'),
    amount_minor integer NOT NULL,
    recorded_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('paid', 'transit', 'rejected')),
    export_reference text CHECK (export_reference COLLATE "C" ~ '^SYN-[A-Z0-9-]{1,60}$'),
    PRIMARY KEY (merchant_id, id)
);

CREATE INDEX synthetic_wallet_transactions_recent
    ON souqak.synthetic_wallet_transactions (merchant_id, recorded_at DESC, id DESC);

CREATE TABLE souqak.wallet_reference_entitlements (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores
);

ALTER TABLE souqak.synthetic_wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.wallet_reference_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.synthetic_wallet_transactions, souqak.wallet_reference_entitlements
    FROM PUBLIC, sq_guest, sq_member, sq_shopper, sq_publish, sq_app;

CREATE FUNCTION souqak.reads_vendor_wallet(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.allowed(store, 'vendor.finance.read')
       AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.active AND s.kind = 'vendor')
$$;

CREATE FUNCTION souqak.exports_wallet_reference(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.allowed(store, 'vendor.wallet-reference.export')
       AND EXISTS (SELECT FROM souqak.wallet_reference_entitlements e WHERE e.merchant_id = store)
$$;

-- A direct detail link resolves within the business independently of the list filter.
-- The detail response signals eligibility without disclosing the export reference.
CREATE FUNCTION souqak.read_vendor_wallet(wanted uuid, wanted_status text, after_rows integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    items jsonb;
BEGIN
    IF NOT souqak.reads_vendor_wallet(store) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'operation', t.operation, 'orderNumber', t.order_number,
        'amountMinor', t.amount_minor, 'recordedAt', t.recorded_at, 'status', t.status
    ) ORDER BY t.recorded_at DESC, t.id DESC), '[]'::jsonb) INTO items
    FROM (
        SELECT id, operation, order_number, amount_minor, recorded_at, status
        FROM souqak.synthetic_wallet_transactions
        WHERE merchant_id = store
          AND CASE WHEN wanted IS NOT NULL THEN id = wanted ELSE wanted_status IS NULL OR status = wanted_status END
        ORDER BY recorded_at DESC, id DESC
        LIMIT CASE WHEN wanted IS NULL THEN 21 ELSE 1 END
        OFFSET CASE WHEN wanted IS NULL THEN greatest(0, least(after_rows, 1999980)) ELSE 0 END
    ) t;

    IF wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'ok', 'items', items - 20, 'hasNext', jsonb_array_length(items) > 20);
    ELSIF jsonb_array_length(items) = 0 THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;

    RETURN jsonb_build_object('outcome', 'ok', 'transaction', items -> 0, 'exportAllowed',
        souqak.exports_wallet_reference(store) AND EXISTS (
            SELECT FROM souqak.synthetic_wallet_transactions
            WHERE merchant_id = store AND id = wanted AND export_reference IS NOT NULL));
END
$$;

CREATE FUNCTION souqak.export_wallet_reference(wanted uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    reference text;
BEGIN
    IF NOT souqak.reads_vendor_wallet(store) OR NOT souqak.exports_wallet_reference(store) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT export_reference INTO reference FROM souqak.synthetic_wallet_transactions
    WHERE merchant_id = store AND id = wanted;
    IF reference IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'reference', reference);
END
$$;

REVOKE ALL ON FUNCTION souqak.reads_vendor_wallet(text), souqak.exports_wallet_reference(text),
    souqak.read_vendor_wallet(uuid,text,integer), souqak.export_wallet_reference(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_vendor_wallet(uuid,text,integer),
    souqak.export_wallet_reference(uuid) TO sq_app;

COMMIT;
