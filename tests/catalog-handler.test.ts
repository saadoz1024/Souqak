import assert from "node:assert/strict";
import test from "node:test";
import { handleCatalog, type CatalogEntry } from "../lib/catalog-handler.ts";
import type { Product } from "../lib/catalog.ts";

const cup: Product = {
  slug: "blue-cup",
  name: { ar: "كَأْس أزرق", en: "Blue Cup" },
  description: { ar: "خزف يدوي", en: "Handmade ceramic" },
  category: "kitchen",
  brand: "Dune",
  priceHalalas: 1200,
  originalHalalas: 1600,
  image: "/design/blue-cup.webp",
  rating: 4.5,
  store: "Sample Store",
};
const listed = {
  ...cup,
  published: true,
  activeStore: true,
  merchantId: "merchant-a",
  costHalalas: 100,
  name: { ...cup.name, note: "internal" },
  description: { ...cup.description, draft: "internal" },
};
const catalog = [
  { ...listed, slug: "draft", image: "/design/draft.webp", published: false },
  listed,
  { ...listed, slug: "inactive", image: "/design/inactive.webp", activeStore: false },
] as const;

function get(path: string, entries: readonly CatalogEntry[] = catalog): Response {
  return handleCatalog(new Request("https://catalog.invalid" + path), entries);
}

test("list, search and count expose only public products and public translations", async () => {
  for (const path of ["/catalog", "/catalog?q=blue", "/catalog?q=كاس+ازرق"]) {
    const response = get(path);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { products: [cup], count: 1 });
  }
  assert.deepEqual(await get("/catalog?q=internal").json(), { products: [], count: 0 });
});

test("detail returns the same public projection and hides why a product is unavailable", async () => {
  const found = get("/catalog/blue-cup");
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), { product: cup });
  const missing = get("/catalog/missing");
  assert.equal(missing.status, 404);
  const body = await missing.text();
  for (const slug of ["draft", "inactive"]) {
    const response = get("/catalog/" + slug);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), body);
  }
});

test("search combines normalized text with exact category and inclusive prices", async () => {
  const entries = [
    ...catalog,
    { ...listed, slug: "p1", image: "/design/p1.webp", priceHalalas: 1199 },
    { ...listed, slug: "p2", image: "/design/p2.webp", priceHalalas: 1201 },
    { ...listed, slug: "p3", image: "/design/p3.webp", category: "kitchen-tools" },
    { ...listed, slug: "p4", image: "/design/p4.webp", description: { ar: "زجاج", en: "Glass" } },
  ];
  for (const q of ["hANDMaDE++CERAMIC", "خَزف+يدوي"]) {
    const response = get("/catalog?category=kitchen&minHalalas=1200&maxHalalas=1200&q=" + q, entries);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { products: [cup], count: 1 });
  }
  assert.deepEqual(await get("/catalog?maxHalalas=0").json(), { products: [], count: 0 });
  assert.deepEqual(await get("/catalog?minHalalas=1201").json(), { products: [], count: 0 });
});

test("a literal question mark in search text does not create an empty parameter", async () => {
  const response = get("/catalog?q=cup?&category=kitchen");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { products: [], count: 0 });
});

test("only GET is allowed, even when callers claim write access", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
    for (const path of ["/catalog", "/catalog/draft"]) {
      const request = new Request("https://catalog.invalid" + path, {
        method,
        headers: { "x-permission": "vendor.catalog.publish" },
      });
      const response = handleCatalog(request, catalog);
      assert.equal(response.status, 405);
      assert.equal(response.headers.get("Allow"), "GET");
      assert.doesNotMatch(await response.text(), /draft|internal|blue-cup/);
    }
  }
});

test("rejects unknown, duplicate, malformed and detail parameters", () => {
  for (const query of [
    "published=false", "merchantId=merchant-a", "brand=Dune", "sort=rating", "__proto__=1",
    "q=blue&%71=red", "category=a&category=a", "minHalalas=1&minHalalas=2",
    "maxHalalas=0&maxHalalas=1", "q=", "q=++", "q=%00blue", "q=%FF", "q=%GG", "q=ـَ",
    "category=", "category=a%2Fb", "category=Kitchen", "q=blue&&category=kitchen",
    "minHalalas=2&maxHalalas=1",
  ]) {
    assert.equal(get("/catalog?" + query).status, 400, query);
  }
  assert.equal(get("/catalog/blue-cup?q=blue").status, 400);
});

test("prices must be canonical nonnegative safe integers", () => {
  for (const key of ["minHalalas", "maxHalalas"]) {
    for (const value of ["", "-1", "1.0", "1e2", "0x10", "NaN", "Infinity", "+2", "01", "9007199254740992"]) {
      assert.equal(get("/catalog?" + key + "=" + value, []).status, 400, key + "=" + value);
    }
  }
});

test("only literal catalog paths and lower-case slug segments are routed", () => {
  for (const path of ["/", "/catalog/", "/catalogue", "/catalog/a/b", "/catalog/Blue",
    "/catalog/blue%2Dcup", "/catalog/a%2Fb", "/catalog/%", "/catalog/a--b"]) {
    assert.equal(get(path).status, 404, path);
  }
});

test("malformed records never appear in list, count, search or detail", async () => {
  const invalid = [
    null, [], {}, Object.create(listed),
    { ...listed, get activeStore() { throw new Error("not a data field"); } },
    { ...listed, name: { ar: "نص", get en() { throw new Error("not a translation"); } } },
    ...[
      { published: "true" }, { activeStore: 1 }, { activeStore: undefined },
      { name: null }, { name: { ar: "نص" } }, { description: { en: "text", ar: { note: "internal" } } },
      { slug: "Blue" }, { category: "a/b" }, { brand: " " }, { store: { note: "internal" } },
      { priceHalalas: -1 }, { priceHalalas: 1.5 }, { originalHalalas: Infinity },
      { rating: NaN }, { rating: 6 }, { rating: -1 }, { image: null },
    ].map((patch) => ({ ...listed, ...patch })),
  ] as unknown as CatalogEntry[];
  const valid = { ...listed, slug: "p1", image: "/design/p1.webp" };
  for (const path of ["/catalog", "/catalog?q=blue"]) {
    const response = get(path, [...invalid, valid]);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      products: [{ ...cup, slug: "p1", image: "/design/p1.webp" }], count: 1,
    });
  }
  assert.equal(get("/catalog/blue-cup", invalid).status, 404);
});

test("rejects images outside simple local asset paths", async () => {
  for (const image of [
    "https://example.invalid/cup.png", "//example.invalid/cup.png", "data:image/png,abc",
    "javascript:void(0)", "/\\example.invalid/cup.png", "/../cup.png", "/%2e%2e/cup.png",
    "/cup.png?x=1", "/cup.png#fragment", "/cup.png\n", "/image.html",
  ]) {
    const entries = [{ ...listed, image }];
    const response = get("/catalog", entries);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { products: [], count: 0 }, image);
    assert.equal(get("/catalog/blue-cup", entries).status, 404, image);
  }
});

test("a local path alone cannot expose a private file in a catalog card", async () => {
  for (const image of ["/private/documents/p1.png", "/images/private/id.png", "/receipts/scan.jpg"]) {
    const entries = [{ ...listed, image }];
    assert.deepEqual(await get("/catalog", entries).json(), { products: [], count: 0 });
    assert.equal(get("/catalog/blue-cup", entries).status, 404);
  }
});

test("public slug collisions fail closed before search while hidden duplicates have no effect", async () => {
  const duplicate = { ...listed, merchantId: "merchant-b", brand: "Another" };
  for (const path of ["/catalog", "/catalog?q=Dune"]) {
    assert.deepEqual(await get(path, [listed, duplicate]).json(), { products: [], count: 0 });
    assert.deepEqual(await get(path, [listed, { ...duplicate, published: false }]).json(),
      { products: [cup], count: 1 });
  }
  assert.equal(get("/catalog/blue-cup", [duplicate, listed]).status, 404);
});
