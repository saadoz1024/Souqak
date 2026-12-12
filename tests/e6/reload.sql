-- Only the private test cluster survives these transaction boundaries.
BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_publisher;
SET LOCAL souqak.merchant_id = 'merchant-c';
SELECT test.ok(NOT souqak.publish_product('p6'), 'inactive store denies publication');
ROLLBACK;

BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;
SELECT test.check_actor('e6_alice');
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(souqak.publish_product('p2'), 'publish own draft');
COMMIT;

\connect postgres
BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_guest;
SELECT test.check_actor('e6_guest');
SELECT test.ok(ARRAY(SELECT slug FROM souqak.public_catalog ORDER BY slug) = ARRAY['bowl','cup','lamp'],
               'publication survives reconnect');
COMMIT;

BEGIN;
UPDATE souqak.memberships SET active = false WHERE user_id = 'user-a' AND merchant_id = 'merchant-a';
UPDATE souqak.products SET published = false WHERE id = 'p2';
COMMIT;
\connect postgres
BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;
SELECT test.check_actor('e6_alice');
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.ok(NOT EXISTS (SELECT id FROM souqak.products)
  AND NOT EXISTS (SELECT id FROM souqak.orders) AND NOT EXISTS (SELECT id FROM souqak.requests)
  AND NOT EXISTS (SELECT id FROM souqak.documents) AND souqak.order_count() IS NULL,
  'revocation survives reconnect and denies every private read');
SELECT test.ok(NOT souqak.publish_product('p2'), 'revoked member cannot publish a fresh draft');
ROLLBACK;
