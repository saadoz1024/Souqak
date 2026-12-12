import assert from "node:assert/strict";
import { freshSchema, isolatedPostgres, testFile } from "../e6/fixture.mjs";
import { catalogEntries, publicCatalogSql, merchantSql, merchantResult } from "../../lib/database-contract.ts";
import { execute } from "../../lib/merchant.ts";
import { storefront } from "./storefront.mjs";

const { entries, stores, categories, publicCatalog, queryCatalog } = await storefront();

// The pinned catalog has independent inactive and draft variants for the same display store.
// Use distinct fixture store IDs and carry the storefront label key in store_label.
const hex = Buffer.from(JSON.stringify(entries), "utf8").toString("hex");
const loadCatalog = `
BEGIN;
CREATE TEMP TABLE fixture AS
  SELECT item, 'fixture-' || seq AS id
  FROM jsonb_array_elements(convert_from(decode('${hex}', 'hex'), 'UTF8')::jsonb)
    WITH ORDINALITY AS input(item,seq);
INSERT INTO souqak.stores SELECT id, (item->>'activeStore')::boolean FROM fixture;
INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
    description_ar, description_en, category, brand, price_halalas, original_halalas,
    rating, store_label, cost_halalas)
  SELECT id, id, item->>'slug', (item->>'published')::boolean, item#>>'{name,ar}', item#>>'{name,en}',
    item#>>'{description,ar}', item#>>'{description,en}', item->>'category', item->>'brand',
    (item->>'priceHalalas')::bigint, (item->>'originalHalalas')::bigint,
    (item->>'rating')::numeric, item->>'store', 101 FROM fixture;
SET LOCAL SESSION AUTHORIZATION e6_guest;
SELECT test.check_actor('e6_guest');
`;

// Execute the real parameterized statements, including the mutating statement exactly once.
function rows(query) {
  return `SELECT coalesce(jsonb_agg(result), '[]'::jsonb) FROM (${query}) result`;
}
const read = { action: "vendor.catalog.read", id: "p2" };
const publish = { action: "vendor.catalog.publish", id: "p2" };
const order = { action: "supplier.order.read", id: "o1" };
const request = { action: "factory.request.read", id: "r1" };
const metric = { action: "investor.metrics.read" };
const operations = [read, order, request, metric, publish];
const foreign = [{ ...read, id: "p4" }, { ...order, id: "o2" }, { ...request, id: "r2" }, { ...publish, id: "p4" }];
function commands(list) {
  return list.map(({ action, id }) => {
    if (id === undefined) return rows(merchantSql[action]) + ";";
    assert.match(id, /^[a-z][0-9]$/);
    return `PREPARE op(text) AS ${rows(merchantSql[action])}; EXECUTE op('${id}'); DEALLOCATE op;`;
  }).join("\n");
}
const asAlice = `BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_alice;
SET LOCAL souqak.merchant_id = 'merchant-a';
SELECT test.check_actor('e6_alice');`;
const asGuest = `BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_guest;
SELECT test.check_actor('e6_guest');`;
const catalog = rows(publicCatalogSql) + ";";
const result = isolatedPostgres([
  freshSchema, loadCatalog, catalog, "ROLLBACK;",
  testFile("seed.sql"), "RESET ROLE;",
  asGuest, catalog, "ROLLBACK;",
  asAlice, commands([...foreign, ...operations, read, publish]), "COMMIT;",
  "\\connect postgres", asGuest, catalog, "ROLLBACK;",
  "UPDATE souqak.memberships SET active=false WHERE user_id='user-a' AND merchant_id='merchant-a';",
  "UPDATE souqak.products SET published=false WHERE id='p2';",
  "\\connect postgres", asAlice, commands(operations), "ROLLBACK;",
].join("\n"));
const batches = result.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const take = () => {
  const batch = batches.shift();
  assert.ok(Array.isArray(batch), "expected SQL result batch");
  return batch;
};

const projected = take();
assert.equal(entries.length, 22);
assert.equal(projected.length, 19);
const actual = catalogEntries(projected);
// SQL defines slug order. Keep that same input order when comparing sort ties.
const expected = [...entries].sort((a, b) => a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
assert.deepEqual(publicCatalog(actual), publicCatalog(expected));
let compared = 0;
function compare(params) {
  const query = new URLSearchParams(params);
  const response = queryCatalog(actual, query);
  assert.deepEqual(response, queryCatalog(expected, query));
  compared++;
  return response;
}
assert.equal(compare({}).count, 19);
for (const p of entries) {
  const visible = p.activeStore && p.published;
  assert.equal(compare({ product: p.slug }).count, visible ? 1 : 0);
  if (!visible) {
    for (const q of [p.name.ar, p.name.en]) assert.equal(compare({ q }).count, 0);
    continue;
  }
  const item = actual.find(record => record.slug === p.slug);
  for (const locale of ["ar", "en"]) {
    for (const [labels, field] of [[categories, "category"], [stores, "store"]]) {
      const label = labels.find(label => label.slug === item[field]);
      assert.ok(label?.[locale]);
    }
    const price = String(p.priceHalalas / 100);
    const matches = compare({ q: p.name[locale], store: p.store, category: p.category,
      brand: p.brand, min: price, max: price });
    assert.ok(matches.items.some(product => product.slug === p.slug));
    assert.ok(compare({ q: p.description[locale] }).items.some(product => product.slug === p.slug));
  }
}
for (const sort of ["price-asc", "price-desc", "rating"]) compare({ sort, min: "٠" });
for (const params of [{ min: "-1" }, { min: "2", max: "1" }]) {
  assert.throws(() => queryCatalog(actual, new URLSearchParams(params)), RangeError);
}
console.log(`Storefront 0b1af4b: 19 of 22 visible, ${compared} query comparisons passed`);

const before = catalogEntries(take());
assert.deepEqual(before.map(p => p.slug), ["cup", "lamp"]);
const actor = { userId: "user-a", merchantId: "merchant-a" };
const data = {
  memberships: [{ ...actor, active: true, permissions: operations.map(op => op.action) }],
  products: [
    { ...before[0], id: "p2", merchantId: "merchant-a", slug: "bowl", image: "/design/bowl.webp", published: false },
    { ...before[1], id: "p4", merchantId: "merchant-b", slug: "bag", image: "/design/bag.webp", published: false },
  ],
  orders: [{ id: "o1", merchantId: "merchant-a", status: "pending" }, { id: "o2", merchantId: "merchant-b", status: "ready" }],
  requests: [{ id: "r1", merchantId: "merchant-a", status: "open" }, { id: "r2", merchantId: "merchant-b", status: "closed" }],
  files: [],
};
function compareAction(command, expectedResult) {
  assert.deepEqual(execute(data, actor, command), expectedResult);
  assert.deepEqual(merchantResult(command, take()), expectedResult);
}
for (const command of foreign) compareAction(command, null);
compareAction(read, { id: "p2", slug: "bowl", published: false });
compareAction(order, { id: "o1", status: "pending" });
compareAction(request, { id: "r1", status: "open" });
compareAction(metric, { orderCount: 1 });
compareAction(publish, { id: "p2", published: true });
compareAction(read, { id: "p2", slug: "bowl", published: true });
compareAction(publish, null);
const after = catalogEntries(take());
assert.deepEqual(after.map(p => p.slug), ["bowl", "cup", "lamp"]);
assert.equal(queryCatalog(after, new URLSearchParams({ q: "bowl" })).count, 1);
data.memberships[0].active = false;
data.products[0].published = false;
for (const command of operations) compareAction(command, null);
assert.equal(batches.length, 0);
console.log("Merchant policy and SQL agree across all four areas, publication, isolation and revocation");
