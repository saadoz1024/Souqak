BEGIN;
SET LOCAL SESSION AUTHORIZATION sq_publish;
SELECT test.check_actor('sq_publish');
SELECT test.ok(NOT has_schema_privilege('souqak','CREATE')
               AND NOT has_column_privilege('souqak.products','cost_halalas','SELECT')
               AND NOT has_column_privilege('souqak.products','merchant_id','UPDATE')
               AND has_column_privilege('souqak.products','published','UPDATE')
               AND (SELECT proowner = current_user::regrole
                    FROM pg_proc WHERE oid = 'souqak.publish_product(text)'::regprocedure),
               'publication function belongs to the constrained writer');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;

SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'missing selection hides all private products');
SELECT test.ok(NOT souqak.publish_product('p2'), 'missing selection blocks publication');

SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products ORDER BY id) = ARRAY['p1', 'p2'],
               'Alice sees only A including its draft');
SELECT test.ok(NOT souqak.publish_product('p4'), 'A publication cannot target a B draft');
SELECT test.ok(NOT souqak.publish_product('p1'), 'already published');
SELECT test.ok(NOT souqak.publish_product('missing'), 'unknown draft');
SELECT test.ok(NOT has_any_column_privilege('souqak.products','UPDATE') AND
               NOT pg_has_role(current_user, 'sq_publish', 'MEMBER'), 'no direct or inherited update');

DO $$
BEGIN
    UPDATE souqak.products SET published = false WHERE id = 'p1';
    RAISE EXCEPTION 'publication cannot be reversed';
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
SELECT test.ok(NOT souqak.publish_product('p4'), 'Alice cannot borrow the A publication grant on B');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_bob;
SET LOCAL souqak.merchant_id = 'merchant-a';
SET LOCAL souqak.user_id = 'user-a';
SET LOCAL souqak.permissions = 'vendor.catalog.publish';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'selecting A does not make Bob a member');
SELECT test.ok(NOT souqak.publish_product('p2'), 'Bob cannot publish on A');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_publisher;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.products), 'Publishing does not imply catalog read');
SELECT test.ok(souqak.publish_product('p2'), 'Publish-only principal can target an owned draft');
SELECT test.ok(NOT souqak.publish_product('p2'), 'Publication is a one-way draft transition');
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.products), 'Still no read access after publication');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_revoked;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(ARRAY(SELECT id FROM souqak.products) = ARRAY[]::text[],
               'inactive membership hides private products');
SELECT test.ok(NOT souqak.publish_product('p2'), 'inactive membership blocks publication');
DO $$
BEGIN
    UPDATE souqak.memberships SET active = true;
    RAISE EXCEPTION 'inactive member could reactivate memberships';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
ROLLBACK;
