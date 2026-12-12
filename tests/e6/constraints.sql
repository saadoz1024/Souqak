-- Run as the fixture owner before switching to any application principal.
BEGIN;

INSERT INTO souqak.documents (id, merchant_id, order_id, request_id) VALUES
    ('d3', 'merchant-a', 'o1', NULL),
    ('f3', 'merchant-a', NULL, 'r1');
SELECT test.ok(ARRAY(SELECT storage_key FROM souqak.documents WHERE id IN ('d3', 'f3') ORDER BY id) =
               ARRAY['merchant-a/supplier-document/o1/d3','merchant-a/factory-attachment/r1/f3'],
               'Both valid parent types receive scoped storage keys');

DO $$
DECLARE
    bad record;
BEGIN
    FOR bad IN SELECT * FROM (VALUES
        ('other merchant order',   'o2', NULL),
        ('other merchant request', NULL, 'r2'),
        ('orphan order',           'o9', NULL),
        ('orphan request',         NULL, 'r9'),
        ('neither parent',         NULL, NULL),
        ('both parents',           'o1', 'r1')
    ) AS cases(label, order_id, request_id)
    LOOP
        BEGIN
            INSERT INTO souqak.documents (id, merchant_id, order_id, request_id)
            VALUES ('d4', 'merchant-a', bad.order_id, bad.request_id);
            RAISE EXCEPTION 'Accepted invalid document: %', bad.label;
        EXCEPTION WHEN check_violation OR foreign_key_violation THEN NULL;
        END;
    END LOOP;

    BEGIN
        INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
        VALUES ('user-a', 'merchant-a', false, ARRAY['vendor.catalog.read']);
        RAISE EXCEPTION 'Accepted duplicate user and merchant';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    BEGIN
        UPDATE souqak.memberships
        SET permissions = ARRAY['vendor.catalog.read', 'investor.metrics.write']
        WHERE user_id = 'user-a' AND merchant_id = 'merchant-a';
        RAISE EXCEPTION 'Expected rejection of an unknown permission';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        UPDATE souqak.products SET id = 'bad/id' WHERE id = 'p1';
        RAISE EXCEPTION 'Invalid product ID accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END $$;

ROLLBACK;
RESET ROLE;
