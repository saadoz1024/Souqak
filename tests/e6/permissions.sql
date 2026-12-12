BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;

SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'missing selection hides all private products');
WITH changed AS (
    UPDATE souqak.products SET published = true WHERE id = 'p2' RETURNING id
)
SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
               'missing selection blocks publication');

SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products ORDER BY id) = ARRAY['p1', 'p2'],
               'Alice sees only A including its draft');
WITH changed AS (
    UPDATE souqak.products SET published = true WHERE id = 'p4' RETURNING id
)
SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
               'A publication cannot target a B draft');

-- Either the update policy hides published rows or its check rejects the new row.
DO $$
DECLARE result record;
BEGIN
    WITH changed AS (
        UPDATE souqak.products SET published = false WHERE id = 'p1' RETURNING id
    )
    SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
                   'publication cannot be reversed') INTO result;
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

DO $$
BEGIN
    UPDATE souqak.products SET merchant_id = 'merchant-b' WHERE id = 'p2';
    RAISE EXCEPTION 'Alice could reassign product ownership';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

DO $$
BEGIN
    PERFORM cost_halalas FROM souqak.products WHERE id = 'p1';
    RAISE EXCEPTION 'Alice could read private cost';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

SET LOCAL souqak.merchant_id = 'merchant-b';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products ORDER BY id) = ARRAY['p3', 'p4'],
               'Alice can read B including its draft');
WITH changed AS (
    UPDATE souqak.products SET published = true WHERE id = 'p4' RETURNING id
)
SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
               'Alice cannot borrow the A publication grant on B');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_bob;
SET LOCAL souqak.merchant_id = 'merchant-a';
SET LOCAL souqak.user_id = 'user-a';
SET LOCAL souqak.permissions = 'vendor.catalog.publish';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'selecting A does not make Bob a member');
WITH changed AS (
    UPDATE souqak.products SET published = true WHERE id = 'p2' RETURNING id
)
SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
               'Bob cannot publish on A');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_revoked;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'inactive membership hides private products');
WITH changed AS (
    UPDATE souqak.products SET published = true WHERE id = 'p2' RETURNING id
)
SELECT test.ok(ARRAY(SELECT id FROM changed) = ARRAY[]::text[],
               'inactive membership blocks publication');
DO $$
BEGIN
    UPDATE souqak.memberships SET active = true;
    RAISE EXCEPTION 'inactive member could reactivate memberships';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
ROLLBACK;
