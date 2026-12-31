import assert from "node:assert/strict";
import test from "node:test";
import { execute } from "../lib/merchant.ts";
import { publicCatalog } from "../lib/catalog.ts";
import { demoData } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";
import { handleCatalog } from "../lib/catalog-handler.ts";

const session = { userId: "user-a", merchantId: "merchant-a" };
const other = { ...session, merchantId: "merchant-b" };
const read = "vendor.catalog.read";
const publish = "vendor.catalog.publish";
const order = "supplier.order.read";
const document = "supplier.document.read";
const metrics = "investor.metrics.read";
const request = "factory.request.read";
const attachment = "factory.attachment.read";

function fixtures(...permissions: string[]) {
  const product = {
    id: "p1", merchantId: "merchant-a", published: false, activeStore: true,
    slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
    category: "kitchen", brand: "Sample", priceHalalas: 1299, originalHalalas: 1400,
    image: "/design/cup.webp", rating: 4, store: "Example", costHalalas: 500,
  };
  return {
    memberships: [
      { ...session, active: true, permissions },
      { ...other, active: true, permissions: [read, publish, order, document, metrics, request, attachment] },
    ],
    products: [product, { ...product, id: "p2", merchantId: "merchant-b", slug: "bowl", image: "/design/bowl.webp" }],
    orders: [
      { id: "o1", merchantId: "merchant-a", status: "pending", notes: "internal" },
      { id: "o2", merchantId: "merchant-b", status: "ready" },
      { id: "o3", merchantId: "merchant-b", status: "ready" },
    ],
    requests: [
      { id: "r1", merchantId: "merchant-a", status: "open", notes: "internal" },
      { id: "r2", merchantId: "merchant-b", status: "open" },
    ],
    files: [
      { id: "d1", merchantId: "merchant-a", kind: "supplier-document", parentId: "o1", key: "merchant-a/supplier-document/o1/d1" },
      { id: "d2", merchantId: "merchant-b", kind: "supplier-document", parentId: "o2", key: "merchant-b/supplier-document/o2/d2" },
      { id: "f1", merchantId: "merchant-a", kind: "factory-attachment", parentId: "r1", key: "merchant-a/factory-attachment/r1/f1" },
      { id: "f2", merchantId: "merchant-b", kind: "factory-attachment", parentId: "r2", key: "merchant-b/factory-attachment/r2/f2" },
    ],
  };
}

test("only a separately authorized publisher can expose an owned active-store draft", () => {
  const data = fixtures(read);
  const command = { action: publish, id: "p1" };
  assert.deepEqual(execute(data, session, { action: read, id: "p1" }), { id: "p1", slug: "cup", published: false });
  assert.equal(execute(data, session, command), null);
  data.memberships[0].permissions.push(publish);
  data.products[0].activeStore = false;
  assert.equal(execute(data, session, command), null);
  assert.equal(data.products[0].published, false);
  data.products[0].activeStore = true;
  assert.deepEqual(publicCatalog(data.products), []);
  assert.deepEqual(execute(data, session, command), { id: "p1", published: true });
  assert.deepEqual(publicCatalog(data.products).map(p => p.slug), ["cup"]);
  assert.equal(execute(data, session, command), null);
});

test("the selected merchant owns every read and write even for a multi-merchant user", () => {
  const data = fixtures(read, publish, order, document, metrics, request, attachment);
  const before = structuredClone(data);
  for (const [action, id] of [[read, "p2"], [publish, "p2"], [order, "o2"], [document, "d2"],
    [request, "r2"], [attachment, "f2"]]) {
    assert.equal(execute(data, session, { action, id }), null, action);
  }
  assert.deepEqual(data, before);
  assert.deepEqual(execute(data, other, { action: order, id: "o2" }), { id: "o2", status: "ready" });
});

test("investor sees only an aggregate for the session merchant and cannot write", () => {
  const data = fixtures(metrics);
  const before = structuredClone(data);
  assert.deepEqual(execute(data, session, { action: metrics }), { orderCount: 1 });
  assert.deepEqual(execute(data, other, { action: metrics }), { orderCount: 2 });
  for (const command of [{ action: order, id: "o1" }, { action: publish, id: "p1" },
    { action: "investor.metrics.write", id: "o1" }, { action: metrics, id: "o2" }]) {
    assert.equal(execute(data, session, command), null);
  }
  assert.deepEqual(data, before);
});

test("comparison access and another merchant's metrics grant cannot open the selected merchant's count", () => {
  const data = fixtures(read);
  const demo = [{ ...session, active: true, permissions: ["demo.investor.compare.read", "demo.investor.stores.list"] }];
  const comparison = readDemo(session, demo, demoData, { action: "investor.compare.read" }, false);
  assert.ok(comparison && "source" in comparison);
  assert.equal(comparison.source, "synthetic-order-samples");

  const scopedCount = { action: metrics };
  assert.equal(execute(data, session, scopedCount), null);
  assert.deepEqual(execute(data, other, scopedCount), { orderCount: 2 });

  data.memberships[0].permissions.push(metrics);
  data.orders.push(
    { id: "cancelled-order", merchantId: session.merchantId, status: "cancelled" },
    { id: "ready-order", merchantId: session.merchantId, status: "ready" },
  );
  assert.deepEqual(execute(data, session, scopedCount), { orderCount: 3 });
});

for (const [parent, file, id, fileId, status] of [
  [order, document, "o1", "d1", "pending"],
  [request, attachment, "r1", "f1", "open"],
]) {
  test(file + " needs both private grants and a verified matching parent", () => {
    const command = { action: file, id: fileId };
    assert.equal(execute(fixtures(parent), session, command), null);
    assert.equal(execute(fixtures(file), session, command), null);
    const data = fixtures(parent, file);
    assert.deepEqual(execute(data, session, { action: parent, id }), { id, status });
    assert.deepEqual(execute(data, session, command), { id: fileId });
    const stored = data.files.find(row => row.id === fileId)!;
    stored.key = "../other";
    assert.equal(execute(data, session, command), null);
    stored.parentId = parent === order ? "o2" : "r2";
    stored.key = [stored.merchantId, stored.kind, stored.parentId, stored.id].join("/");
    assert.equal(execute(data, session, command), null);
  });
}

test("guests, inactive members and unknown users get no private operations", () => {
  const data = fixtures(read, publish, order, document, metrics, request, attachment);
  data.memberships[0].active = false;
  for (const actor of [null, session, { ...session, userId: "unknown" }]) {
    for (const [action, id] of [[read, "p1"], [publish, "p1"], [order, "o1"], [document, "d1"],
      [request, "r1"], [attachment, "f1"]]) {
      assert.equal(execute(data, actor, { action, id }), null);
    }
    assert.equal(execute(data, actor, { action: metrics }), null);
  }
  assert.equal(data.products[0].published, false);
});

test("untrusted commands cannot smuggle scope, grants, state or a different action", () => {
  const data = fixtures(read, publish, metrics, order, document, request, attachment);
  const before = structuredClone(data);
  const valid = { action: publish, id: "p1" };
  for (const input of [null, 1, [valid], {}, Object.create(valid), { ...valid, merchantId: "merchant-a" },
    { ...valid, permissions: [publish] }, { ...valid, published: true }, { ...valid, id: ["p1"] },
    { ...valid, action: ["vendor.catalog.publish"] }, { ...valid, action: "constructor" },
    { action: document, id: "f1" }, { action: attachment, id: "d1" }, { ...valid, id: "missing" },
    JSON.parse('{"action":"vendor.catalog.publish","id":"p1","__proto__":{}}')]) {
    assert.equal(execute(data, session, input), null);
  }
  assert.deepEqual(data, before);
});

test("ambiguous product IDs do not let array order determine ownership", () => {
  const data = fixtures(publish);
  data.products[1].id = "p1";
  assert.equal(execute(data, session, { action: publish, id: "p1" }), null);
  assert.deepEqual(data.products.map(row => row.published), [false, false]);
});

test("publication cannot displace another merchant's detail link", () => {
  const data = fixtures(publish);
  data.products[1].slug = "cup";
  data.products[1].published = true;
  assert.equal(execute(data, session, { action: publish, id: "p1" }), null);
  assert.equal(data.products[0].published, false);
});

test("publication changes guest search and detail together without exposing the source record", async () => {
  const data = fixtures(publish);
  const command = { action: publish, id: "p1" };
  const get = (path: string) => handleCatalog(new Request("https://example.invalid/catalog" + path), data.products);
  const search = async () => get("?q=cup").json();
  assert.equal(execute(data, null, command), null);
  assert.equal(execute(data, other, command), null);
  assert.deepEqual(await search(), { count: 0, products: [] });
  assert.equal(get("/cup").status, 404);
  assert.deepEqual(execute(data, session, command), { id: "p1", published: true });
  const { count, products } = await search();
  assert.equal(count, 1);
  assert.equal(products.length, 1);
  assert.equal(products[0].slug, "cup");
  for (const key of ["id", "merchantId", "costHalalas", "published", "activeStore"]) {
    assert.equal(Object.hasOwn(products[0], key), false, key);
  }
  assert.deepEqual(await get("/cup").json(), { product: products[0] });
  data.products[0].activeStore = false;
  assert.deepEqual(await search(), { count: 0, products: [] });
  assert.equal(get("/cup").status, 404);
});
