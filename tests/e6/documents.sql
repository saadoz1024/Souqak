BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;
SELECT test.check_actor('e6_alice');
SET LOCAL souqak.merchant_id = 'merchant-a';

SELECT test.ok(array_agg(id ORDER BY status) = ARRAY['o1'], 'Alice sees only order A') FROM souqak.orders;
SELECT test.ok(array_agg(id ORDER BY status) = ARRAY['r1'], 'Alice sees only request A') FROM souqak.requests;
SELECT test.ok(array_agg(id ORDER BY id) = ARRAY['d1', 'f1'], 'Alice sees only files A') FROM souqak.documents;

DO $$ BEGIN
    PERFORM notes FROM souqak.orders;
    RAISE EXCEPTION 'Alice read order notes';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$ BEGIN
    PERFORM notes FROM souqak.requests;
    RAISE EXCEPTION 'Alice read request notes';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$ BEGIN
    PERFORM storage_key FROM souqak.documents;
    RAISE EXCEPTION 'Alice read storage keys';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

DO $$ BEGIN
    UPDATE souqak.orders SET status = status WHERE id = 'o1';
    RAISE EXCEPTION 'Alice updated an order';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$ BEGIN
    UPDATE souqak.requests SET status = status WHERE id = 'r1';
    RAISE EXCEPTION 'Alice updated a request';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
DO $$ BEGIN
    UPDATE souqak.documents SET id = id WHERE id = 'd1';
    RAISE EXCEPTION 'Alice updated a document';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

-- Alice has catalog access only in B. Grants from A must not follow her.
SET LOCAL souqak.merchant_id = 'merchant-b';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.orders), 'Catalog access hides orders');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.requests), 'Catalog access hides requests');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Catalog access hides files');
SELECT test.ok(souqak.order_count() IS NULL, 'Catalog access hides order count');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_bob;
SELECT test.check_actor('e6_bob');
SET LOCAL souqak.merchant_id = 'merchant-b';
SELECT test.ok(array_agg(id ORDER BY status) = ARRAY['o2'], 'Bob sees only order B') FROM souqak.orders;
SELECT test.ok(array_agg(id ORDER BY status) = ARRAY['r2'], 'Bob sees only request B') FROM souqak.requests;
SELECT test.ok(array_agg(id ORDER BY id) = ARRAY['d2', 'f2'], 'Bob sees only files B') FROM souqak.documents;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.orders), 'Bob cannot select orders A');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.requests), 'Bob cannot select requests A');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Bob cannot select files A');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_parents;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(EXISTS (SELECT id FROM souqak.orders) AND EXISTS (SELECT id FROM souqak.requests)
               AND NOT EXISTS (SELECT id FROM souqak.documents), 'Parent access alone reveals no files');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_supplier;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.documents) = ARRAY['d1'], 'Only supplier document');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.requests), 'Supplier cannot read factory requests');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_factory;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.documents) = ARRAY['f1'], 'Only factory attachment');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.orders), 'Factory cannot read supplier orders');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_mismatch;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Crossed parent and file grants deny both');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_files;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.orders), 'File grants hide orders');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.requests), 'File grants hide requests');
-- Query IDs directly so a test-side join cannot hide a broken parent check.
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Both file types require parent read');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_investor;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(souqak.order_count() = 1, 'Investor counts only orders A');
SELECT test.ok(NOT souqak.publish_product('p2'), 'Investor cannot publish products');
SELECT test.ok(NOT EXISTS (SELECT id, status FROM souqak.orders), 'Investor cannot see order details');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Investor cannot see files');
DO $$ BEGIN
    UPDATE souqak.orders SET status = status WHERE id = 'o1';
    RAISE EXCEPTION 'Investor updated an order';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
SET LOCAL souqak.merchant_id = 'merchant-b';
SELECT test.ok(souqak.order_count() IS NULL, 'Investor cannot count another merchant');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_revoked;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.orders), 'Inactive membership hides orders');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.requests), 'Inactive membership hides requests');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.documents), 'Inactive membership hides files');
SELECT test.ok(souqak.order_count() IS NULL, 'Inactive membership hides order count');
ROLLBACK;
