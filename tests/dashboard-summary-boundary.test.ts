import assert from "node:assert/strict";
import test from "node:test";
import { createDashboardFixture, dashboardSummary } from "../lib/dashboard-policy.ts";

function fixture() {
  return createDashboardFixture({
    slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
    category: "kitchen", brand: "Sample", store: "Example", rating: 4,
    priceHalalas: 1200, originalHalalas: 1500, image: "/design/cup.webp",
    published: false, activeStore: true,
  });
}

test("every dashboard summary requires a session", () => {
  for (const area of ["vendor", "supplier", "investor", "factory"]) {
    assert.equal(dashboardSummary(null, area), null, area);
  }
});

test("each area exposes only its approved record or aggregate", () => {
  const state = fixture();
  assert.deepEqual(dashboardSummary(state, "vendor"), { id: "p1", slug: "cup", published: false });
  assert.deepEqual(dashboardSummary(state, "supplier"), { id: "o1", status: "pending" });
  assert.deepEqual(dashboardSummary(state, "investor"), { orderCount: 2 });
  assert.deepEqual(dashboardSummary(state, "factory"), { id: "r1", status: "open" });
});

test("area names must match exactly and cannot select directories, files or actions", () => {
  const state = fixture();
  for (const area of [
    "", "Vendor", " supplier", "investor ", "factory\n", "suppliers", "supplier.directory",
    "supplier.document.read", "factory.attachment.read", "vendor.catalog.publish", "constructor", "__proto__",
  ]) {
    assert.equal(dashboardSummary(state, area), null, area);
  }
});

test("non-string selectors cannot supply scope or coerce to a valid area", () => {
  const state = fixture();
  for (const area of [
    null, undefined, 1, true, ["vendor"], { area: "supplier", merchantId: "merchant-b" },
    { toString: () => "investor" }, { action: "factory.request.read", id: "r1" },
  ]) {
    assert.equal(dashboardSummary(state, area), null);
  }
});
