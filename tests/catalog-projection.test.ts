import assert from "node:assert/strict";
import test from "node:test";
import { publicCatalog, searchProducts, type Entry, type Product } from "../lib/catalog.ts";

const cup: Product = {
  slug: "blue-cup",
  name: { ar: "كَأْس أزرق", en: "Blue Cup" },
  description: { ar: "خزف يدوي", en: "Handmade ceramic" },
  category: "kitchen",
  brand: "Dune",
  priceHalalas: 1200,
  originalHalalas: 1500,
  image: "/design/blue-cup.webp",
  rating: 4.5,
  store: "Sample Store",
};
const bowl: Product = {
  ...cup,
  slug: "green-bowl",
  name: { ar: "وعاء أخضر", en: "Green Bowl" },
  image: "/design/green-bowl.webp",
};
const visible: Entry = { ...cup, published: true, activeStore: true };
const other: Entry = { ...bowl, published: true, activeStore: true };

test("matching design images survive projection and bilingual catalog filters", () => {
  const products = publicCatalog([visible, other]);
  assert.deepEqual(products, [cup, bowl]);
  const filters = { category: "kitchen", minHalalas: 1200, maxHalalas: 1200 };
  for (const q of ["كاس ازرق", " BLUE   cup "]) {
    assert.deepEqual(searchProducts(products, { ...filters, q }), [cup]);
  }
  assert.deepEqual(searchProducts(products, { category: "kitch" }), []);
  assert.deepEqual(searchProducts(products, { maxHalalas: 1199 }), []);
});

test("draft and inactive copies cannot hide a visible product with the same slug", () => {
  const draft = { ...visible, published: false, store: "Draft Store" };
  const inactive = { ...visible, activeStore: false, store: "Inactive Store" };
  assert.deepEqual(publicCatalog([draft, visible, inactive]), [cup]);
});

test("a duplicate visible slug excludes both versions but leaves other products", () => {
  const duplicate = { ...visible, store: "Second Store" };
  assert.deepEqual(publicCatalog([visible, other, duplicate]), [bowl]);
});

test("private, unrelated and other products' image paths are denied individually", () => {
  const paths = ["/private/blue-cup.webp", "/images/blue-cup.webp", "/design/green-bowl.webp"];
  const accepted = paths.filter((image) => publicCatalog([{ ...visible, image }]).length > 0);
  assert.deepEqual(accepted, []);
});

test("unknown metadata is removed from the product and both translation objects", () => {
  const record = {
    ...visible,
    internal: { costHalalas: 300 },
    name: { ...cup.name, draft: "working title" },
    description: { ...cup.description, notes: { review: "pending" } },
  };
  assert.deepEqual(publicCatalog([record]), [cup]);
});

test("malformed fields exclude the record even when both flags are true", () => {
  const invalid = [
    { priceHalalas: -1 }, { originalHalalas: 1.5 }, { rating: NaN },
    { store: { internal: true } }, { name: { en: "Blue Cup" } },
    { description: { ar: "خزف", en: { internal: true } } },
  ];
  const accepted = invalid.filter((patch) => {
    const entry = { ...visible, ...patch } as unknown as Entry;
    return publicCatalog([entry]).length > 0;
  });
  assert.deepEqual(accepted, []);
});

test("neither visibility flag can be inherited", () => {
  const inheritedPublished = Object.assign(Object.create({ published: true }), cup, { activeStore: true });
  const inheritedActive = Object.assign(Object.create({ activeStore: true }), cup, { published: true });
  assert.deepEqual([publicCatalog([inheritedPublished]), publicCatalog([inheritedActive])], [[], []]);
});

test("malformed rows cannot interrupt the catalog or provide inherited or computed values", () => {
  const invalid = [
    null, [], {}, { ...visible, name: null }, { ...visible, name: Object.create(cup.name) },
    { ...visible, get published() { throw new Error("computed flag"); } },
    { ...visible, description: { ar: "خزف", get en() { throw new Error("computed text"); } } },
    { ...visible, slug: "../private", image: "/design/../private.webp" },
    { ...visible, slug: "a/b", image: "/design/a/b.webp" },
    { ...visible, image: "/design/blue-cup.webp?key=invalid" },
    { ...visible, brand: " " }, { ...visible, rating: 5.1 }, { ...visible, priceHalalas: 1.1 },
  ] as unknown as Entry[];
  assert.deepEqual(publicCatalog([...invalid, other]), [bowl]);
});
