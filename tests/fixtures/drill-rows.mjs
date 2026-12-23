// Invented rows for the database drills. Each block goes in just before the migration that names it, so
// that this migration and every later one meets rows. All names, ids and digests are made up.

const vendor = "'drill-vendor'", supplier = "'drill-supplier'";
const account = "'00000000-0000-4000-8000-0000000000a1'";
const hex = letter => `repeat('${letter}', 64)`;
const layout = `'{"theme":"light","heading":"Drill","sections":[],"products":[]}'`;
const profile = (id, extra) => `'{"id":"${id}","name":{"ar":"تجربة","en":"Drill"},"city":{"ar":"الرياض","en":"Riyadh"},`
  + `"products":[{"ar":"كوب","en":"Cup"}],${extra}}'`;
const address = `'{"city":"Riyadh"}'`;

export const rowsBefore = {
  "2026-12-13-directory-consent.sql": `
    INSERT INTO souqak.stores (id, active) VALUES (${vendor}, true), (${supplier}, true), ('drill-factory', true);
    INSERT INTO souqak.identities (user_id, principal) VALUES
      ('drill-vendor-owner', 'drill_vendor_owner'), ('drill-supplier-owner', 'drill_supplier_owner'),
      ('drill-buyer', 'drill_buyer'), ('drill-second-buyer', 'drill_second_buyer');
    INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions) VALUES
      ('drill-vendor-owner', ${vendor}, true, ARRAY['vendor.catalog.read', 'vendor.catalog.publish']),
      ('drill-supplier-owner', ${supplier}, true, ARRAY['supplier.order.read', 'supplier.document.read']);
    INSERT INTO souqak.orders (id, merchant_id, status, notes) VALUES
      ('drill-order-1', ${supplier}, 'processing', 'invented'), ('drill-order-2', ${supplier}, 'processing', NULL);
    INSERT INTO souqak.requests (id, merchant_id, status) VALUES ('drill-request-1', 'drill-factory', 'new');
    INSERT INTO souqak.documents (id, merchant_id, order_id) VALUES ('drill-doc-1', ${supplier}, 'drill-order-1');
    INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
        description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      SELECT 'drill-' || n, ${vendor}, 'drill-' || n, true, 'كوب', 'Cup ' || n, 'وصف', 'Invented', 'cups',
        'Drill', 1000, 1200, 4, 'Drill shop', 500 FROM unnest(ARRAY['cup', 'lamp', 'mat']) n`,
  // A listed supplier, and a factory whose page id is also a store id: the ambiguous old pair.
  "2026-12-13-directory-reconsent.sql": `
    INSERT INTO directory.profiles (merchant_id, kind, profile, active, listed) VALUES
      (${supplier}, 'supplier', ${profile("drill-supplier-page", `"category":{"ar":"أكواب","en":"Cups"},"rating":4,"minimumHalalas":1000`)}, true, true),
      ('drill-factory', 'factory', ${profile("drill-vendor", `"capabilities":[{"ar":"قص","en":"Cutting"}],"leadDays":5,"minimumUnits":10`)}, true, true)`,
  "2026-12-13-document-spent.sql": `
    INSERT INTO document_private.metadata (document_id, merchant_id, order_id, media_type, bytes, expires_at,
        retain_until) VALUES
      ('drill-doc-1', ${supplier}, 'drill-order-1', 'application/pdf', 1000, '2027-03-01', '2027-06-01')`,
  "2026-12-14-directory-legacy.sql": `
    UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = ${supplier}`,
  "2026-12-15-stock-reservation.sql": `
    INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES
      ('drill-cup', ${vendor}, 20, 3), ('drill-lamp', ${vendor}, 5, 1);
    INSERT INTO souqak.shopper_baskets (account_id, revision) VALUES ('drill-buyer', 2);
    INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ('drill-buyer', 'drill-cup', 2, true, 'drill-cup', ${vendor}, false),
             ('drill-buyer', 'drill-lamp', NULL, true, 'drill-lamp', ${vendor}, true)`,
  "2026-12-21-appearance-drafts.sql": `
    INSERT INTO inventory.basket_stock_entitlements VALUES ('drill-buyer', ${vendor}, 'shopper.stock.reserve');
    INSERT INTO inventory.basket_stock_holds (account_id, request_key, product_id, merchant_id, slug,
        basket_revision, quantity) VALUES
      ('drill-buyer', '00000000-0000-4000-8000-000000000001', 'drill-cup', ${vendor}, 'drill-cup', 2, 2);
    UPDATE inventory.stock SET held = 2, hold_count = 1 WHERE product_id = 'drill-cup'`,
  "2026-12-21-synthetic-order-returns.sql": `
    INSERT INTO appearance_private.drafts (merchant_id, revision, layout) VALUES (${vendor}, 2, ${layout});
    INSERT INTO appearance_private.published_versions (merchant_id, revision, layout) VALUES (${vendor}, 1, ${layout});
    INSERT INTO inventory.checkout_orders VALUES ('drill-buyer', ${vendor},
      '00000000-0000-4000-8000-000000000002', 2, '[{"slug":"drill-cup","quantity":2}]');
    INSERT INTO aftercare_private.orders (tenant_id, buyer_id, order_ref, revision, status)
      VALUES ('drill-tenant', 'drill-buyer', 'ord_drill001', 4, 'received')`,
  "2026-12-24-07-sign-in-codes.sql": `
    INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p, confirm_digest, confirm_expires)
      VALUES (${account}, ${hex("a")}, decode(repeat('11', 16), 'hex'), decode(repeat('22', 64), 'hex'),
        32768, 8, 1, NULL, NULL),
      ('00000000-0000-4000-8000-0000000000a2', ${hex("b")}, decode(repeat('11', 16), 'hex'),
        decode(repeat('22', 64), 'hex'), 32768, 8, 1, ${hex("c")}, 4000000000)`,
  "2026-12-24-09-account-security.sql": `
    INSERT INTO auth_private.sessions (key, account_id, version, expires_at)
      VALUES (${hex("d")}, ${account}, 0, 4000000000)`,
  "2026-12-24-13-applications.sql": `
    UPDATE souqak.stores SET kind = 'supplier', label = 'Drill supplier' WHERE id = ${supplier};
    UPDATE souqak.stores SET kind = 'factory' WHERE id = 'drill-factory';
    INSERT INTO souqak.staff VALUES ('drill-second-buyer', true, '{}')`,
  "2026-12-25-money.sql": `
    INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status,
        held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor,
        tax_minor, total_minor, paid_at)
      SELECT 'ord-261201-' || code, 'drill-buyer', key::uuid, 'invented', 1, status, now() + interval '1 day',
        (SELECT min(name) FROM souqak.delivery_services), ${address}, ${address}, 2000, 0, 0, 100, 0, 2100,
        CASE WHEN status = 'paid' THEN now() END
      FROM (VALUES ('aaaaaaaa', '00000000-0000-4000-8000-000000000011', 'paid'),
                   ('bbbbbbbb', '00000000-0000-4000-8000-000000000012', 'paid'),
                   ('cccccccc', '00000000-0000-4000-8000-000000000013', 'paid'),
                   ('dddddddd', '00000000-0000-4000-8000-000000000014', 'awaiting_payment')) o(code, key, status);
    INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status,
        items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on,
        received_at, placed_at)
      SELECT 'ord-261201-' || code, ${vendor}, 'متجر', 'Drill shop', status, 2000, 0, 0, 100, 0, 2100,
        current_date + 3, CASE WHEN status = 'completed' THEN now() END, now()
      FROM (VALUES ('aaaaaaaa', 'new'), ('bbbbbbbb', 'completed'), ('cccccccc', 'cancelled'),
                   ('dddddddd', 'unpaid')) o(code, status);
    INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en,
        quantity, unit_price_minor, original_price_minor, discount_minor)
      SELECT order_id, merchant_id, 1, 'drill-cup', 'drill-cup', 'كوب', 'Cup', 2, 1000, 1200, 0
      FROM souqak.shopper_order_stores;
    INSERT INTO sourcing.quotes (id, vendor_id, supplier_id, started_by, state, version, closed_at, closed_by,
        order_id) VALUES ('q-2026-00001', ${vendor}, ${supplier}, 'vendor', 'accepted', 1, now(), 'vendor',
        'drill-order-2');
    INSERT INTO sourcing.versions (quote_id, version, notes, valid_until, delivery_days_min, delivery_days_max,
        subtotal_halalas, discount_halalas, shipping_halalas, total_halalas)
      VALUES ('q-2026-00001', 1, '', current_date + 7, 1, 5, 50000, 0, 1000, 51000);
    INSERT INTO sourcing.lines (quote_id, version, "position", product_id, name_ar, name_en, quantity,
        unit_price_halalas, total_halalas) VALUES ('q-2026-00001', 1, 1, 'drill-cup', 'كوب', 'Cup', 100, 500, 50000);
    UPDATE sourcing.versions SET sent_at = now() WHERE quote_id = 'q-2026-00001';
    UPDATE souqak.orders SET status = 'completed' WHERE id = 'drill-order-2'`,
  "2026-12-29-keep-draft.sql": `
    INSERT INTO appearance_private.site_drafts (merchant_id, page, revision, data, saved_by)
      VALUES (${vendor}, 'home', 3, '{"heading":"Drill"}', 'drill-vendor-owner')`,
  // One application that waits without a document and one that was approved: both stay as they are.
  "2026-12-31-required-documents.sql": `
    INSERT INTO service_private.applications (id, person, kind, status, steps, sent_steps, sent_at, store_id)
      SELECT 'a-drill-' || status, person, 'vendor', status, steps::jsonb, steps::jsonb, now(), store
      FROM (VALUES ('drill-buyer', 'submitted', '{"store":{"link":"drill-new-shop","name":"Drill new"}}', NULL),
                   ('drill-vendor-owner', 'approved', '{"store":{"link":"drill-vendor","name":"Drill"}}',
                     ${vendor})) a(person, status, steps, store);
    INSERT INTO service_private.history (about, about_id, actor, action, revision)
      VALUES ('application', 'a-drill-submitted', 'drill-buyer', 'send', 1)`,
  // Listed on the curator's yes alone. The owner has never agreed to it.
  "2027-01-01-business-profile.sql": `
    UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id = ${supplier}`,
  // A team from before: the owner may invite, the second member may not.
  "2027-01-02-team-people.sql": `
    INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions)
      VALUES ('drill-buyer', ${vendor}, true, '{vendor.catalog.read}');
    INSERT INTO team_private.state (merchant_id, payload) SELECT ${vendor}, jsonb_build_object('pending', '[]'::jsonb,
      'events', '[]'::jsonb, 'members', jsonb_agg(jsonb_build_array(m.user_id, jsonb_build_object('membershipVersion', 'v1',
        'owner', m.user_id = 'drill-vendor-owner', 'manage', m.user_id = 'drill-vendor-owner', 'permissions',
        to_jsonb(m.permissions || CASE m.user_id WHEN 'drill-vendor-owner' THEN '{vendor.team.invite}' ELSE '{}' END::text[])))))
      FROM souqak.memberships m WHERE m.merchant_id = ${vendor} AND m.active`,
};

// What the migrations themselves change in rows that were there before: "migration table". Anything else
// that loses or changes an old row is a fault.
export const rowChanges = [
  "2026-12-13-directory-reconsent.sql directory.profiles",
  "2026-12-14-directory-legacy.sql directory.profiles",
  // Rules of the lists that the migrations fill themselves.
  "2026-12-24-13-applications.sql souqak.file_purposes",
  "2026-12-24-19-quotes.sql souqak.file_purposes",
  "2026-12-24-20-manufacturing.sql souqak.file_purposes",
  "2026-12-24-21-messages.sql souqak.file_purposes",
  "2026-12-24-22-store-settings.sql souqak.file_purposes",
  "2026-12-26-investors.sql souqak.notification_kinds",
  "2027-01-01-business-profile.sql directory.profiles",
  "2027-01-02-team-people.sql souqak.memberships",
  "2027-01-03-owner-team-rights.sql souqak.memberships",
  "2027-01-03-owner-team-rights.sql team_private.people",
  "2027-01-03-owner-team-rights.sql team_private.state",
];

// What the newer migrations must have made out of the old rows: [what, query, expected].
export const backfills = [
  ["ambiguous old profiles got a new id and are unlisted",
    "SELECT count(*) FROM directory.profiles WHERE item->>'id' = 'drill-vendor' OR listed", 0],
  ["old documents are marked spent", "SELECT count(*) FROM document_private.spent", 1],
  ["old products are in the basket history",
    "SELECT count(*) FROM souqak.basket_product_identities WHERE product_id LIKE 'drill-%'", 3],
  ["old identities have a shopper profile",
    "SELECT count(*) FROM souqak.shopper_profiles WHERE account_id LIKE 'drill-%'", 4],
  ["old saved items have a time", "SELECT count(*) FROM souqak.shopper_items WHERE saved AND saved_at IS NOT NULL", 2],
  ["old shop sales are in the ledger",
    "SELECT count(*) FROM money.events WHERE kind = 'sale' AND source = 'shop'", 3],
  ["the old cancelled part is refunded", "SELECT count(*) FROM money.events WHERE kind = 'refund'", 1],
  ["the old accepted quote is in the ledger",
    "SELECT count(*) FROM money.events WHERE kind = 'sale' AND source = 'wholesale'", 1],
  ["the old received supplier order is noted", "SELECT count(*) FROM money.wholesale_received", 1],
  ["old buyers are store customers", "SELECT count(*) FROM souqak.store_customers", 1],
  ["stores from before stay open to shoppers", "SELECT count(*) FROM souqak.stores WHERE NOT is_open", 0],
  ["old supplier profiles have a draft", "SELECT count(*) FROM directory.profiles p WHERE p.kind IN ('supplier', 'factory')"
    + " AND NOT EXISTS (SELECT FROM directory.drafts d WHERE d.merchant_id = p.merchant_id)", 0],
  ["the old team is in the list of people", "SELECT count(*) FROM team_private.people WHERE state = 'active' AND merchant_id = 'drill-vendor'", 2],
  ["with one owner", "SELECT count(*) FROM team_private.people WHERE role = 'owner' AND account_id = 'drill-vendor-owner'", 1],
  ["only who could invite can invite",
    "SELECT count(*) FROM souqak.memberships WHERE 'vendor.team.invite' = ANY(permissions) AND user_id <> 'drill-vendor-owner'", 0],
  ["and still can",
    "SELECT count(*) FROM souqak.memberships WHERE 'vendor.team.invite' = ANY(permissions) AND user_id = 'drill-vendor-owner'", 1],
  // The two fictional stores of the pilot have an owner in their record too.
  ["only recorded owners may see and manage a team", `SELECT count(*) FROM souqak.memberships m
    WHERE m.permissions && '{vendor.team.read,vendor.team.manage}' AND NOT EXISTS (SELECT FROM team_private.store_owners o
      WHERE o.merchant_id = m.merchant_id AND o.account_id = m.user_id AND m.permissions @> '{vendor.team.read,vendor.team.manage}')`, 0],
  ["and the old owner is one of them", `SELECT count(*) FROM souqak.memberships
    WHERE merchant_id = 'drill-vendor' AND user_id = 'drill-vendor-owner' AND permissions @> '{vendor.team.read,vendor.team.manage}'`, 1],
  ["no constraint is left unchecked", "SELECT count(*) FROM pg_constraint WHERE NOT convalidated", 0],
  ["the ledger balances", "SELECT coalesce(sum(amount_minor), 0) FROM money.entries", 0],
];
