import assert from "node:assert/strict";
import { freshSchema, isolatedPostgres, testFile } from "../e6/fixture.mjs";
import { catalogEntries, publicCatalogSql, merchantSql, merchantResult } from "../../lib/database-contract.ts";
import { execute } from "../../lib/merchant.ts";
import { revision, storefront } from "./storefront.mjs";

const { entries, stores, categories, publicCatalog, queryCatalog, filterProducts } = await storefront();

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
const scoped = [
  ["supplier", [order.action, "supplier.document.read"], order, { id: "o1", status: "pending" }],
  ["factory", [request.action, "factory.attachment.read"], request, { id: "r1", status: "open" }],
  ["investor", [metric.action], metric, { orderCount: 1 }],
];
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
const guest = `SET LOCAL SESSION AUTHORIZATION e6_guest;
SELECT test.check_actor('e6_guest');`;
const asGuest = "BEGIN;\n" + guest;
const catalog = rows(publicCatalogSql) + ";";
// The app principal may see reference IDs only. Verify the two known associations
// as fixture owner, without exposing parent IDs or keys in the member result.
const links = `
SELECT test.ok(EXISTS (SELECT FROM souqak.documents WHERE id='d1' AND order_id='o1')
           AND EXISTS (SELECT FROM souqak.documents WHERE id='f1' AND request_id='r1'), 'known links');
`;
const references = rows("SELECT id FROM souqak.documents ORDER BY id") + ";";
const result = isolatedPostgres([
  freshSchema, loadCatalog, testFile("../e7/duplicates.sql"), guest, catalog, "ROLLBACK;",
  loadCatalog, "UPDATE souqak.products SET price_halalas=149900 WHERE slug='ipad';", guest, catalog, "ROLLBACK;",
  testFile("seed.sql"), links, "RESET ROLE;",
  "BEGIN; UPDATE souqak.products SET price_halalas=9007199254740991, original_halalas=9007199254740991, rating=4.7000 WHERE id='p1';",
  "UPDATE souqak.products SET rating=4.70000000000000001 WHERE id='p3';",
  "SET LOCAL SESSION AUTHORIZATION e6_guest;", catalog, "ROLLBACK;",
  asGuest, catalog, "ROLLBACK;",
  ...scoped.map(([user]) => `BEGIN;
    SET LOCAL SESSION AUTHORIZATION e6_${user};
    SET LOCAL souqak.merchant_id = 'merchant-a';
    SELECT test.check_actor('e6_${user}');
    ${commands(operations)}
    ROLLBACK;`),
  asAlice, references, commands([...foreign, ...operations, read, publish]), "COMMIT;",
  "\\connect postgres", asGuest, catalog, "ROLLBACK;",
  "UPDATE souqak.memberships SET active=false WHERE user_id='user-a' AND merchant_id='merchant-a';",
  "UPDATE souqak.products SET published=false WHERE id='p2';",
  "\\connect postgres", asAlice, references, commands(operations), "ROLLBACK;",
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
// The view has no merchandising rank. Supply the trusted public display order separately.
const expected = entries;
const displayOrder = entries.filter(item => item.published && item.activeStore).map(item => item.slug);
const actual = catalogEntries(projected, displayOrder);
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
const slugs = response => response.items.map(item => item.slug);
const electronics = { category: "electronics" };
for (const [rating, count] of [["4.9", 2], ["4.8", 6], ["4.7", 10], ["4.6", 14], ["4.5", 16]]) {
  assert.equal(compare({ rating }).count, count, rating);
}
assert.deepEqual(slugs(compare({ ...electronics, rating: "4.9" })), ["iphone"]);
assert.deepEqual(slugs(compare({ ...electronics, min: "١٤٥٫٠٠", max: "٧٢٩٫٠٠",
  rating: "4.7", sort: "price-asc" })), ["charger", "airpods"]);
assert.deepEqual(slugs(compare({ ...electronics, rating: "4.8", sort: "rating" })),
  ["iphone", "airpods", "watch", "ipad"]);
for (const rating of ["bad", "4.7x", "4.75", "5", "٤٫٨"]) {
  assert.equal(compare({ rating }).count, 0, rating);
}
assert.deepEqual(slugs(compare({ min: "١٤٫٩٥", max: "۱۴٫۹۵" })), ["goodlands"]);
assert.equal(compare({ min: "١٤٫٩٦", max: "١٤٫٩٦" }).count, 0);
for (const params of [{ min: "١٤٫٩٥١" }, { min: "٢٠", max: "١٩" }, { product: "watch", max: "-١" }]) {
  for (const source of [expected, actual]) {
    assert.throws(() => queryCatalog(source, new URLSearchParams(params)), RangeError);
  }
}
// Free text matches both Studio and "studying" in the tablet description.
assert.deepEqual(slugs(compare({ q: "sTuD", ...electronics })), ["cases", "ipad"]);
assert.deepEqual(slugs(compare({ q: "TuDiO", ...electronics })), ["cases"]);
assert.equal(compare({ brand: "Stud" }).count, 0);
assert.deepEqual(slugs(compare({ brand: " studio ", ...electronics })), ["cases"]);
for (const hidden of ["Sony", "restricted-fixture-marker"]) {
  assert.equal(compare({ q: hidden }).count, 0);
  assert.equal(compare({ brand: hidden }).count, 0);
}
for (const hidden of ["electronics", "draft-demo", "inactive-demo"]) {
  assert.deepEqual(compare({ product: hidden, rating: "4.5" }), { items: [], count: 0 });
}
// These are the projected rows feeding each facet, not browser widget tests.
for (const [exclude, brand, wanted] of [
  ["brand", "Studio", ["charger", "airpods"]],
  ["price", "Apple", ["charger", "airpods", "watch", "ipad", "iphone"]],
  ["rating", "Studio", ["cases"]],
]) {
  const facetQuery = new URLSearchParams({ ...electronics, brand, max: "٧٢٩", rating: "4.5", sort: "price-asc" });
  const facet = filterProducts(publicCatalog(actual), facetQuery, exclude);
  assert.deepEqual(facet, filterProducts(publicCatalog(expected), facetQuery, exclude));
  assert.deepEqual(facet.map(p => p.slug), wanted);
  assert.notDeepEqual(facet, queryCatalog(actual, facetQuery).items);
}
const brandFacet = filterProducts(publicCatalog(actual), new URLSearchParams(electronics), "brand");
assert.deepEqual(brandFacet.map(p => p.brand), ["Apple", "Apple", "Apple", "Studio", "Apple", "Apple"]);
// Duplicate view rows simulate a repeated join outside the unique SQL table.
const watch = projected.find(row => row.slug === "watch");
const repeated = catalogEntries([...projected, { ...watch, brand: "Other" }], displayOrder);
assert.equal(repeated.length, 18);
for (const params of [{ product: "watch" }, { brand: "Other" }, { q: "watch" }]) {
  assert.deepEqual(queryCatalog(repeated, new URLSearchParams(params)), { count: 0, items: [] });
}
const visibleWatch = actual.find(item => item.slug === "watch");
for (const flags of [{ published: false }, { activeStore: false }]) {
  const mixed = [...actual, { ...visibleWatch, ...flags, brand: "Hidden" }];
  assert.deepEqual(queryCatalog(mixed, new URLSearchParams({ product: "watch" })),
    queryCatalog(expected, new URLSearchParams({ product: "watch" })));
  assert.equal(queryCatalog(mixed, new URLSearchParams({ q: "Hidden" })).count, 0);
}

// Price ties are absent from the pinned fixtures. Exercise a controlled SQL variant.
const ties = catalogEntries(take(), displayOrder);
for (const sort of ["price-asc", "price-desc", "rating"]) {
  const params = new URLSearchParams({ min: "١٤٩٩", max: "١٤٩٩٫٠٠", rating: "4.8", sort });
  assert.deepEqual(slugs(queryCatalog(ties, params)), ["watch", "ipad"]);
}
for (const [sort, wanted] of [
  ["price-asc", ["charger", "airpods", "watch", "ipad", "iphone"]],
  ["price-desc", ["iphone", "watch", "ipad", "airpods", "charger"]],
]) {
  const params = new URLSearchParams({ ...electronics, rating: "4.7", sort });
  assert.deepEqual(slugs(queryCatalog(ties, params)), wanted);
}
console.log(`Storefront ${revision.slice(0, 7)}: 19 of 22 visible, ${compared} query comparisons passed`);

const boundary = take();
assert.equal(boundary[1].rating, "4.70000000000000001");
const precise = catalogEntries(boundary);
assert.equal(precise.length, 1);
assert.equal(precise[0].rating, 4.7);
assert.equal(precise[0].priceHalalas, Number.MAX_SAFE_INTEGER);
assert.equal(precise[0].originalHalalas, Number.MAX_SAFE_INTEGER);
const before = catalogEntries(take());
assert.deepEqual(before.map(p => p.slug), ["cup", "lamp"]);
const actor = { userId: "user-a", merchantId: "merchant-a" };
const data = {
  memberships: [{ ...actor, active: true, permissions: [
    ...operations.map(op => op.action), "supplier.document.read", "factory.attachment.read",
  ] }],
  products: [
    { ...before[0], id: "p2", merchantId: "merchant-a", slug: "bowl", image: "/design/bowl.webp", published: false },
    { ...before[1], id: "p4", merchantId: "merchant-b", slug: "bag", image: "/design/bag.webp", published: false },
  ],
  orders: [{ id: "o1", merchantId: "merchant-a", status: "pending" }, { id: "o2", merchantId: "merchant-b", status: "ready" }],
  requests: [{ id: "r1", merchantId: "merchant-a", status: "open" }, { id: "r2", merchantId: "merchant-b", status: "closed" }],
  files: [
    { id: "d1", parentId: "o1", merchantId: "merchant-a", kind: "supplier-document", key: "merchant-a/supplier-document/o1/d1" },
    { id: "f1", parentId: "r1", merchantId: "merchant-a", kind: "factory-attachment", key: "merchant-a/factory-attachment/r1/f1" },
  ],
};
function compareReferences(expectedReferences) {
  const ids = [
    execute(data, actor, { action: "supplier.document.read", id: "d1" }),
    execute(data, actor, { action: "factory.attachment.read", id: "f1" }),
  ].filter(Boolean);
  assert.deepEqual(ids, expectedReferences);
  assert.deepEqual(take(), expectedReferences);
}
function compareAction(command, expectedResult, session = actor) {
  assert.deepEqual(execute(data, session, command), expectedResult);
  const batch = take();
  // A failed mapping must never hide a leaked row, a private column or a false refusal.
  if (command.action === "vendor.catalog.publish") {
    assert.deepEqual(batch, [{ published: expectedResult !== null }]);
  } else if (command.action === "investor.metrics.read") {
    assert.deepEqual(batch, [{ order_count: expectedResult === null ? null : String(expectedResult.orderCount) }]);
  } else {
    assert.deepEqual(batch, expectedResult === null ? [] : [expectedResult]);
  }
  assert.deepEqual(merchantResult(command, batch), expectedResult);
}
for (const [userId, permissions, allowed, value] of scoped) {
  const session = { userId, merchantId: "merchant-a" };
  data.memberships.push({ ...session, active: true, permissions });
  for (const command of operations) compareAction(command, command === allowed ? value : null, session);
}
compareReferences([{ id: "d1" }, { id: "f1" }]);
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
compareReferences([]);
for (const command of operations) compareAction(command, null);
assert.equal(batches.length, 0);
console.log("Merchant policy and SQL agree across all four areas, publication, isolation and revocation");
