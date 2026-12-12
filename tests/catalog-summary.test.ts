import assert from "node:assert/strict";
import test from "node:test";
import type { Entry } from "../lib/catalog.ts";
import { catalogSummary } from "../lib/catalog-summary.ts";
import { createDashboardFixture, dashboardAction, dashboardProducts, dashboardSummary } from "../lib/dashboard-policy.ts";

function product(slug: string, brand: string, price: number, rating: number): Entry {
  return {
    slug, brand, name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
    image: `/design/${slug}.webp`, category: "kitchen", store: "market",
    priceHalalas: price, originalHalalas: price, rating, activeStore: true, published: true,
  };
}

const basic = product("basic", "Clay", 990, 4.5);
const premium = product("premium", "Clay", 2500, 4.8);
const small = product("small", "Dune", 990, 4.9);
const draft = { ...product("draft", "Hidden", 10, 5), published: false };
const closed = { ...product("closed", "Hidden", 99999, 5), activeStore: false };

test("only eligible products contribute to price, brand and cumulative rating counts", () => {
  const entries = [draft, basic, premium, small, closed, { ...basic, slug: "unsafe", image: "/private/x.png" }];
  const before = structuredClone(entries);
  const params = new URLSearchParams("q=كوب&brand=Clay&rating=4.5&min=٩٫٩٠&max=٩٫٩٠");
  assert.deepEqual(catalogSummary(entries, params), {
    count: 1,
    price: { minHalalas: 990, maxHalalas: 2500, count: 2 },
    brands: [{ name: "Clay", count: 1 }, { name: "Dune", count: 1 }],
    ratings: [{ minimum: 4.9, count: 0 }, { minimum: 4.8, count: 0 }, { minimum: 4.7, count: 0 },
      { minimum: 4.6, count: 0 }, { minimum: 4.5, count: 1 }],
  });
  assert.deepEqual(entries, before);
  assert.equal(params.get("min"), "٩٫٩٠");
});

test("empty, duplicate and hidden-only matches reveal no minimum, maximum or groups", () => {
  const empty = { count: 0, price: null, brands: [],
    ratings: [4.9, 4.8, 4.7, 4.6, 4.5].map(minimum => ({ minimum, count: 0 })) };
  assert.deepEqual(catalogSummary([], new URLSearchParams()), empty);
  assert.deepEqual(catalogSummary([basic, { ...basic, brand: "Duplicate" }, draft, closed], new URLSearchParams()), empty);
  assert.deepEqual(catalogSummary([basic, closed, draft], new URLSearchParams("q=hidden")), empty);
});

test("the price facet retains the chosen brand and rating and counts both inclusive bounds", () => {
  const params = new URLSearchParams("q=CUP&min=9.90&max=25&brand=clay&rating=4.8");
  assert.deepEqual(catalogSummary([basic, premium, small], params), {
    count: 1,
    price: { minHalalas: 2500, maxHalalas: 2500, count: 1 },
    brands: [{ name: "Clay", count: 1 }, { name: "Dune", count: 1 }],
    ratings: [{ minimum: 4.9, count: 0 }, { minimum: 4.8, count: 1 }, { minimum: 4.7, count: 1 },
      { minimum: 4.6, count: 1 }, { minimum: 4.5, count: 2 }],
  });
});

test("invalid filters, private selectors and repeated filters never broaden counts", () => {
  for (const query of ["merchantId=other", "product=basic", "role=vendor", "min=5&max=2", "max=0.005",
    "q=cup&q=x", "brand=Clay&brand=Dune", "rating=5", "rating=bad", "sort=private", "published=false"]) {
    assert.equal(catalogSummary([basic], new URLSearchParams(query)), null, query);
  }
});

test("the storefront default sort and a zero-match range retain the available price range", () => {
  const filters = new URLSearchParams("sort=&category=kitchen&store=market&brand=Clay&min=٢٥٫٠١");
  const result = catalogSummary([basic, premium, small, draft], filters);
  assert.equal(result?.count, 0);
  assert.deepEqual(result?.price, { minHalalas: 990, maxHalalas: 2500, count: 2 });
  assert.deepEqual(result?.brands, []);
});

test("unavailable and hidden-only filter selections are indistinguishable", () => {
  for (const query of ["brand=Hidden", "brand=Unknown", "category=secret", "store=secret"]) {
    assert.equal(catalogSummary([basic, { ...draft, category: "secret", store: "secret" }],
      new URLSearchParams(query)), null);
  }
});

test("dashboard reads cannot publish, alter counts, enumerate suppliers or cross fixture boundaries", () => {
  const first = createDashboardFixture(draft);
  const second = createDashboardFixture(draft);
  const before = { id: "p1", slug: "draft", published: false };
  assert.deepEqual(dashboardSummary(first, "vendor"), before);
  assert.equal(dashboardSummary(first, "vendor.suppliers"), null);
  assert.equal(dashboardSummary(first, "supplier.orders"), null);
  assert.deepEqual(dashboardProducts(first), []);
  assert.deepEqual(dashboardSummary(first, "investor"), { orderCount: 2 });
  dashboardAction(first, { action: "vendor.catalog.publish", id: "p1" });
  assert.deepEqual(dashboardSummary(first, "vendor"), { ...before, published: true });
  assert.deepEqual(dashboardSummary(second, "vendor"), before);
  assert.deepEqual(dashboardProducts(second), []);
  assert.deepEqual(dashboardSummary(first, "investor"), { orderCount: 2 });
});
