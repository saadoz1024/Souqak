BEGIN;

ALTER TABLE aftercare_private.orders
    ADD UNIQUE (order_ref, tenant_id, buyer_id);

CREATE TABLE aftercare_private.return_lines (
    order_ref text COLLATE "C" NOT NULL,
    tenant_id text COLLATE "C" NOT NULL,
    buyer_id text COLLATE "C" NOT NULL,
    line_ref text COLLATE "C" NOT NULL CHECK (line_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
    received_units bigint NOT NULL CHECK (received_units BETWEEN 1 AND 9007199254740991),
    unit_label text NOT NULL CHECK (unit_label ~ '[^[:space:]]'),
    PRIMARY KEY (order_ref, tenant_id, buyer_id, line_ref),
    FOREIGN KEY (order_ref, tenant_id, buyer_id)
        REFERENCES aftercare_private.orders (order_ref, tenant_id, buyer_id)
);

-- One row is both the receipt and the attempt. A fixture can seed an earlier
-- receipt without an attempt so that it still counts against the line.
CREATE TABLE aftercare_private.return_requests (
    return_ref uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_ref text COLLATE "C" NOT NULL,
    tenant_id text COLLATE "C" NOT NULL,
    buyer_id text COLLATE "C" NOT NULL,
    line_ref text COLLATE "C" NOT NULL,
    attempt_ref text COLLATE "C" CHECK (attempt_ref ~ '^[A-Za-z0-9_-]{1,80}$'),
    requested_units bigint NOT NULL CHECK (requested_units BETWEEN 1 AND 9007199254740991),
    unit_label text NOT NULL CHECK (unit_label ~ '[^[:space:]]'),
    recorded_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (order_ref, tenant_id, buyer_id, line_ref)
        REFERENCES aftercare_private.return_lines (order_ref, tenant_id, buyer_id, line_ref),
    CONSTRAINT return_requests_attempt_unique UNIQUE (tenant_id, buyer_id, attempt_ref)
);
CREATE INDEX return_requests_by_line ON aftercare_private.return_requests (order_ref, line_ref);

REVOKE ALL ON aftercare_private.return_lines, aftercare_private.return_requests FROM PUBLIC;
ALTER TABLE aftercare_private.return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE aftercare_private.return_requests ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION aftercare_private.request_return(
    tenant text, buyer text, target text, target_line text, quantity bigint, attempt text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    order_status text;
    line aftercare_private.return_lines%ROWTYPE;
    receipt aftercare_private.return_requests%ROWTYPE;
    used numeric;
BEGIN
    IF (quantity BETWEEN 1 AND 9007199254740991) IS NOT TRUE
       OR (attempt COLLATE "C" ~ '^[A-Za-z0-9_-]{1,80}$') IS NOT TRUE
       OR (target_line COLLATE "C" ~ '^[A-Za-z0-9_-]{1,80}$') IS NOT TRUE THEN
        RETURN '{"status":"invalid"}';
    END IF;

    -- The quantity read must see the commit of the previous holder of the
    -- order lock. The lock also holds the order's eligibility through commit.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Return admission requires read committed isolation';
    END IF;
    SELECT o.status INTO order_status FROM aftercare_private.orders o
    WHERE (o.order_ref, o.tenant_id, o.buyer_id) = (target, tenant, buyer)
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"status":"denied"}';
    END IF;

    SELECT * INTO receipt FROM aftercare_private.return_requests r
    WHERE (r.tenant_id, r.buyer_id, r.attempt_ref) = (tenant, buyer, attempt);
    IF FOUND THEN
        IF (receipt.order_ref, receipt.line_ref, receipt.requested_units) <> (target, target_line, quantity) THEN
            RETURN '{"status":"conflict"}';
        END IF;
    ELSE
        SELECT * INTO line FROM aftercare_private.return_lines l
        WHERE (l.order_ref, l.tenant_id, l.buyer_id, l.line_ref) = (target, tenant, buyer, target_line)
        FOR SHARE;
        IF NOT FOUND THEN
            RETURN '{"status":"denied"}';
        END IF;

        SELECT coalesce(sum(r.requested_units), 0) INTO used FROM aftercare_private.return_requests r
        WHERE (r.order_ref, r.tenant_id, r.buyer_id, r.line_ref) = (target, tenant, buyer, target_line);
        IF order_status <> 'received' OR quantity > line.received_units - used THEN
            RETURN '{"status":"conflict"}';
        END IF;

        INSERT INTO aftercare_private.return_requests
            (order_ref, tenant_id, buyer_id, line_ref, attempt_ref, requested_units, unit_label)
        VALUES (target, tenant, buyer, target_line, attempt, quantity, line.unit_label)
        ON CONFLICT ON CONSTRAINT return_requests_attempt_unique DO NOTHING
        RETURNING * INTO receipt;
        IF NOT FOUND THEN
            RETURN '{"status":"conflict"}';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'status', 'requested',
        'returnRef', receipt.return_ref,
        'orderRef', receipt.order_ref,
        'requestedUnits', receipt.requested_units,
        'unitLabel', receipt.unit_label,
        'recordedAt', to_char(receipt.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    );
END
$$;
REVOKE ALL ON FUNCTION aftercare_private.request_return(text,text,text,text,bigint,text) FROM PUBLIC;

COMMIT;
