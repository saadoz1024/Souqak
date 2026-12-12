import assert from "node:assert/strict";
import test from "node:test";
import { searchProducts, type Entry } from "../lib/catalog.ts";
import { createDashboardFixture, dashboardAction, dashboardProducts } from "../lib/dashboard-policy.ts";

const draft: Entry = {
  slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
  category: "home", brand: "Example", store: "market", image: "/design/cup.webp",
  priceHalalas: 1299, originalHalalas: 1400, rating: 4.7, published: false, activeStore: true,
};

test("publishing affects only this server fixture and makes the same draft searchable", () => {
  const a = createDashboardFixture(draft);
  const b = createDashboardFixture(draft);
  const read = { action: "vendor.catalog.read", id: "p1" };
  const publish = { action: "vendor.catalog.publish", id: "p1" };
  assert.deepEqual(dashboardAction(a, read), { id: "p1", slug: "cup", published: false });
  assert.deepEqual(dashboardProducts(a), []);
  assert.deepEqual(dashboardAction(a, publish), { id: "p1", published: true });
  assert.equal(dashboardAction(a, publish), null);
  assert.deepEqual(dashboardAction(a, read), { id: "p1", slug: "cup", published: true });
  for (const q of ["كوب", "cup"]) {
    const found = searchProducts(dashboardProducts(a), { q });
    assert.deepEqual(found.map(item => item.slug), ["cup"]);
    assert.equal(Object.hasOwn(found[0], "merchantId"), false);
  }
  assert.deepEqual(dashboardProducts(b), []);
  assert.deepEqual(dashboardAction(b, read), { id: "p1", slug: "cup", published: false });
  assert.equal(draft.published, false);
});

test("known synthetic records expose only their authorized shapes", () => {
  const state = createDashboardFixture(draft);
  assert.deepEqual(dashboardAction(state, { action: "supplier.order.read", id: "o1" }),
    { id: "o1", status: "pending" });
  assert.deepEqual(dashboardAction(state, { action: "supplier.document.read", id: "d1", parentId: "o1" }),
    { id: "d1" });
  assert.deepEqual(dashboardAction(state, { action: "investor.metrics.read" }), { orderCount: 2 });
  assert.deepEqual(dashboardAction(state, { action: "factory.request.read", id: "r1" }),
    { id: "r1", status: "open" });
  assert.deepEqual(dashboardAction(state, { action: "factory.attachment.read", id: "f1", parentId: "r1" }),
    { id: "f1" });
  assert.equal(dashboardAction(state, { action: "supplier.order.read", id: "o3" }), null);
});

test("missing server fixture never authorizes a private action", () => {
  assert.equal(dashboardAction(null, { action: "investor.metrics.read" }), null);
  assert.equal(dashboardAction(null, { action: "vendor.catalog.publish", id: "p1" }), null);
  assert.deepEqual(dashboardProducts(null), []);
});
