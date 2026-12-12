import assert from "node:assert/strict";
import test from "node:test";
import { publicCatalog, searchProducts, type Entry, type Product } from "../lib/catalog.ts";

const cup: Product = {
  slug: "cup",
  name: { ar: "كَأْس   أزرق", en: "Blue Cup" },
  description: { ar: "هدية للفتى", en: "Handmade ceramic" },
  category: "kitchen",
  brand: "Dune",
  priceHalalas: 1200,
  originalHalalas: 1600,
  image: "/design/cup.webp",
  rating: 4.5,
  store: "Sample Store",
};
const lamp: Product = {
  ...cup,
  slug: "lamp",
  image: "/design/lamp.webp",
  name: { ar: "مصباح", en: "Desk Lamp" },
  description: { ar: "إضاءة بيضاء", en: "White light" },
  category: "lighting",
  priceHalalas: 1500,
  rating: 4.2,
};
const bowl: Product = {
  ...cup,
  slug: "bowl",
  image: "/design/bowl.webp",
  name: { ar: "وعاء", en: "Blue Bowl" },
  description: { ar: "زجاج", en: "Glass" },
  brand: "Dunes",
  priceHalalas: 900,
};
const products = [cup, lamp, bowl];

test("only published entries from active stores appear, in source order", () => {
  const listed: Entry = { ...cup, published: true, activeStore: true };
  const entries = [
    listed,
    { ...listed, published: false },
    { ...listed, activeStore: false },
    { ...listed, published: false, activeStore: false },
    { ...listed, ...bowl },
  ];
  const before = structuredClone(entries);
  assert.deepEqual(publicCatalog(entries), [cup, bowl]);
  assert.deepEqual(entries, before);
});

test("public projection excludes internal fields even inside translations", () => {
  const entry = {
    ...cup,
    published: true,
    activeStore: true,
    costHalalas: 400,
    name: { ...cup.name, draft: "internal" },
    description: { ...cup.description, notes: "internal" },
  };
  assert.deepEqual(publicCatalog([entry]), [cup]);
});

test("blank queries preserve input order", () => {
  assert.deepEqual(searchProducts(products, {}), [cup, lamp, bowl]);
  assert.deepEqual(searchProducts(products, { q: "  \t " }), [cup, lamp, bowl]);
});

test("queries match either language in names and descriptions", () => {
  assert.deepEqual(searchProducts(products, { q: "  BLUE\t cup " }), [cup]);
  assert.deepEqual(searchProducts(products, { q: "ceram" }), [cup]);
  assert.deepEqual(searchProducts(products, { q: "كاس ازرق" }), [cup]);
  assert.deepEqual(searchProducts(products, { q: "لِلفتـي" }), [cup]);
  assert.deepEqual(searchProducts(products, { q: "اضاءه" }), [lamp]);
  assert.deepEqual(searchProducts(products, { q: "missing" }), []);
});

test("brand and exact category narrow the query together", () => {
  assert.deepEqual(searchProducts(products, { q: "DUNES" }), [bowl]);
  assert.deepEqual(searchProducts(products, { brand: "dune" }), [cup, lamp]);
  assert.deepEqual(searchProducts(products, { category: "kitch" }), []);
  assert.deepEqual(searchProducts(products, { category: "kitchen" }), [cup, bowl]);
  const filters = { q: "blue", category: "kitchen", brand: "Dune" };
  assert.deepEqual(searchProducts(products, filters), [cup]);
  assert.deepEqual(searchProducts(products, { ...filters, minHalalas: 1300 }), []);
});

test("price bounds include both endpoints and use the current price", () => {
  assert.deepEqual(searchProducts(products, { minHalalas: 1200 }), [cup, lamp]);
  assert.deepEqual(searchProducts(products, { maxHalalas: 1200 }), [cup, bowl]);
  assert.deepEqual(searchProducts(products, { minHalalas: 1200, maxHalalas: 1200 }), [cup]);
  assert.deepEqual(searchProducts(products, { maxHalalas: 0 }), []);
});

test("invalid halala bounds fail even for an empty catalog", () => {
  for (const value of [-1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => searchProducts([], { minHalalas: value }), RangeError);
    assert.throws(() => searchProducts([], { maxHalalas: value }), RangeError);
  }
  assert.throws(() => searchProducts([], { minHalalas: 1, maxHalalas: 0 }), RangeError);
});

test("sorts by price or highest rating first, retaining ties and leaving inputs intact", () => {
  const input = structuredClone(products);
  assert.deepEqual(searchProducts(input, { sort: "price-asc" }), [bowl, cup, lamp]);
  assert.deepEqual(searchProducts(input, { sort: "price-desc" }), [lamp, cup, bowl]);
  assert.deepEqual(searchProducts(input, { sort: "rating" }), [cup, bowl, lamp]);
  assert.deepEqual(input, products);
});
