BEGIN;
SELECT test.ok(current_user = 'e6_owner' AND NOT
  (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user),
  'migration and fixture owner is unprivileged');
INSERT INTO souqak.stores (id, active) VALUES
  ('merchant-a', true), ('merchant-b', true), ('merchant-c', false);
INSERT INTO souqak.identities (user_id, principal) VALUES
  ('user-a','e6_alice'), ('user-b','e6_bob'), ('investor','e6_investor'),
  ('files','e6_files'), ('revoked','e6_revoked'), ('publisher','e6_publisher'), ('parents','e6_parents'),
  ('supplier','e6_supplier'), ('factory','e6_factory'), ('mismatch','e6_mismatch');

WITH grants AS (
  SELECT ARRAY['vendor.catalog.read', 'vendor.catalog.publish', 'supplier.order.read',
     'supplier.document.read', 'investor.metrics.read', 'factory.request.read',
     'factory.attachment.read'] AS permissions
)
INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
SELECT 'user-a','merchant-a',true,permissions FROM grants
UNION ALL SELECT 'user-b','merchant-b',true,permissions FROM grants
UNION ALL SELECT 'revoked','merchant-a',false,permissions FROM grants;

INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions) VALUES
  ('user-a','merchant-b',true,ARRAY['vendor.catalog.read']),
  ('investor','merchant-a',true,ARRAY['investor.metrics.read']),
  ('files','merchant-a',true,ARRAY['supplier.document.read','factory.attachment.read']),
  ('parents','merchant-a',true,ARRAY['supplier.order.read','factory.request.read']),
  ('supplier','merchant-a',true,ARRAY['supplier.order.read','supplier.document.read']),
  ('factory','merchant-a',true,ARRAY['factory.request.read','factory.attachment.read']),
  ('mismatch','merchant-a',true,ARRAY['supplier.order.read','factory.attachment.read']),
  ('publisher','merchant-a',true,ARRAY['vendor.catalog.publish']),
  ('publisher','merchant-c',true,ARRAY['vendor.catalog.read','vendor.catalog.publish']);

INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
  description_ar, description_en, category, brand, price_halalas, original_halalas,
  rating, store_label, cost_halalas)
SELECT id, owner_id, slug, visible, U&'\0643\0648\0628', slug, U&'\0623\0632\0631\0642', 'Blue',
  'home','Sample',1200,1300,4.5,'Sample store',500
FROM (VALUES
  ('p1','merchant-a','cup',true), ('p2','merchant-a','bowl',false),
  ('p3','merchant-b','lamp',true), ('p4','merchant-b','bag',false),
  ('p5','merchant-c','desk',true), ('p6','merchant-c','rug',false)
) AS fixture(id,owner_id,slug,visible);
INSERT INTO souqak.orders (id, merchant_id, status, notes) VALUES
  ('o1','merchant-a','pending','internal'), ('o2','merchant-b','ready','internal');
INSERT INTO souqak.requests (id, merchant_id, status, notes) VALUES
  ('r1','merchant-a','open','internal'), ('r2','merchant-b','closed','internal');
INSERT INTO souqak.documents (id, merchant_id, order_id, request_id) VALUES
  ('d1','merchant-a','o1',NULL), ('d2','merchant-b','o2',NULL),
  ('f1','merchant-a',NULL,'r1'), ('f2','merchant-b',NULL,'r2');
COMMIT;
