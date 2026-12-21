BEGIN;

CREATE SCHEMA aftercare_private;
REVOKE ALL ON SCHEMA aftercare_private FROM PUBLIC;

-- The archived fixture has its own order references and lifecycle. Checkout
-- submissions have neither, so no checkout row is enrolled by this migration.
CREATE TABLE aftercare_private.orders (
    order_ref text COLLATE "C" PRIMARY KEY CHECK (order_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
    tenant_id text COLLATE "C" NOT NULL CHECK (tenant_id ~ '^[A-Za-z0-9_-]{1,80}$'),
    buyer_id text COLLATE "C" NOT NULL CHECK (buyer_id ~ '^[A-Za-z0-9_-]{1,80}$'),
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    status text NOT NULL CHECK (status IN ('pending', 'received', 'cancelled')),
    cancel_attempt text COLLATE "C" CHECK (cancel_attempt ~ '^[A-Za-z0-9_-]{1,80}$'),
    CHECK ((status = 'cancelled') = (cancel_attempt IS NOT NULL)),
    CHECK (cancel_attempt IS NULL OR revision >= 2),
    CONSTRAINT orders_cancel_attempt_unique UNIQUE (tenant_id, buyer_id, cancel_attempt)
);
REVOKE ALL ON aftercare_private.orders FROM PUBLIC;
ALTER TABLE aftercare_private.orders ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION aftercare_private.cancel_order(
    tenant text, buyer text, target text, expected bigint, attempt text
)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owned aftercare_private.orders%ROWTYPE;
    violated_constraint text;
BEGIN
    IF (expected BETWEEN 1 AND 9007199254740991) IS NOT TRUE
       OR (attempt COLLATE "C" ~ '^[A-Za-z0-9_-]{1,80}$') IS NOT TRUE THEN
        RETURN 'invalid';
    END IF;

    SELECT * INTO owned FROM aftercare_private.orders o
    WHERE (o.order_ref, o.tenant_id, o.buyer_id) = (target, tenant, buyer)
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'denied';
    END IF;

    IF owned.cancel_attempt = attempt AND owned.revision = expected + 1 THEN
        RETURN 'cancelled';
    END IF;
    IF owned.status <> 'pending' OR owned.revision <> expected OR expected = 9007199254740991 THEN
        RETURN 'conflict';
    END IF;

    -- The unique constraint arbitrates attempts shared by concurrent writes
    -- to different orders. Keeping the receipt on the order makes it atomic.
    UPDATE aftercare_private.orders SET status = 'cancelled', revision = expected + 1,
        cancel_attempt = attempt
    WHERE order_ref = owned.order_ref;
    RETURN 'cancelled';
EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS violated_constraint = CONSTRAINT_NAME;
    IF violated_constraint = 'orders_cancel_attempt_unique' THEN
        RETURN 'conflict';
    END IF;
    RAISE;
END
$$;
REVOKE ALL ON FUNCTION aftercare_private.cancel_order(text,text,text,bigint,text) FROM PUBLIC;

COMMIT;
