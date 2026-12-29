import assert from "node:assert/strict";
import { test } from "node:test";
import { publicCatalog, type Entry, type Product } from "../lib/catalog.ts";
import { filterProducts, hasOnlyDiscountChange } from "../lib/filters.ts";
import { queryCatalog } from "../lib/public-catalog.ts";

function entry(
  slug: string,
  price: number,
  original: number,
  fields: Partial<Entry> = {},
): Entry {
  return {
    slug,
    name: { ar: slug, en: slug },
    description: { ar: "Sample", en: "Sample" },
    brand: "Example",
    category: "goods",
    store: "example-shop",
    rating: 4.8,
    image: `/design/${slug}.webp`,
    priceHalalas: price,
    originalHalalas: original,
    published: true,
    activeStore: true,
    ...fields,
  };
}

test("any discount includes free offers and excludes regular and hidden products", () => {
  const entries = [
    entry("small-saving", 999, 1000),
    entry("free", 0, 1000),
    entry("same-price", 1000, 1000),
    entry("above-original", 1001, 1000),
    entry("zero-original", 0, 0),
    entry("draft", 0, 1000, { published: false }),
    entry("inactive-store", 0, 1000, { activeStore: false }),
  ];
  const params = new URLSearchParams("discount=any");
  const { items, count } = queryCatalog(entries, params);
  assert.deepEqual(
    items.map(({ slug }) => slug),
    ["small-saving", "free"],
  );
  assert.equal(count, 2);
  assert.deepEqual(items, filterProducts(publicCatalog(entries), params));
  assert.equal(queryCatalog(entries, new URLSearchParams()).count, 5);
});

test("the 15% band excludes a 15.1% offer that displays a rounded 15% badge", () => {
  const entries = [
    entry("almost-free", 1, 1000),
    entry("exact", 850, 1000),
    entry("rounds-down", 849, 1000),
    entry("full-price", 1000, 1000),
    entry("free", 0, 1000),
  ];
  const slugs = (query: string) =>
    queryCatalog(entries, new URLSearchParams(query)).items.map(
      ({ slug }) => slug,
    );
  assert.deepEqual(slugs("sort=price-asc"), [
    "free",
    "almost-free",
    "rounds-down",
    "exact",
    "full-price",
  ]);
  assert.deepEqual(slugs("sort=price-asc&discount=any"), [
    "free",
    "almost-free",
    "rounds-down",
    "exact",
  ]);
  assert.deepEqual(slugs("sort=price-asc&discount=15"), ["exact"]);
});

test("missing originals and noninteger prices cannot qualify in a storefront projection", () => {
  const { originalHalalas: _original, ...missing } = entry("missing", 0, 100);
  const products = [
    missing as unknown as Product,
    entry("fraction", 10.5, 100),
    entry("negative", -1, 100),
  ];
  assert.deepEqual(
    filterProducts(products, new URLSearchParams("discount=any")),
    [],
  );
});

for (const [limit, exactPrice] of [
  [15, 850],
  [25, 750],
  [50, 500],
  [65, 350],
  [75, 250],
]) {
  test(`up to ${limit}% includes the exact limit and excludes one halala beyond it`, () => {
    const products = [
      entry("below", exactPrice + 1, 1000),
      entry("exact", exactPrice, 1000),
      entry("above", exactPrice - 1, 1000),
      entry("free", 0, 1000),
      entry("full-price", 1000, 1000),
    ];
    const { items, count } = queryCatalog(
      products,
      new URLSearchParams(`discount=${limit}`),
    );
    assert.deepEqual(
      items.map(({ slug }) => slug),
      ["below", "exact"],
    );
    assert.equal(count, 2);
  });
}

test("percentage comparisons stay exact near the safe-integer price limit", () => {
  const products = [
    entry("exact", 7_650_000_000_000_000, 9_000_000_000_000_000),
    entry("above", 7_649_999_999_999_999, 9_000_000_000_000_000),
  ];
  const { items } = queryCatalog(products, new URLSearchParams("discount=15"));
  assert.deepEqual(
    items.map(({ slug }) => slug),
    ["exact"],
  );
});

test("discount intersects other facets and facet alternatives omit only their own filter", () => {
  const entries = [
    entry("example-match", 950, 1000),
    entry("example-other-band", 800, 1000),
    entry("example-regular", 900, 900),
    entry("example-other-brand", 940, 1000, { brand: "Other" }),
    entry("example-other-category", 960, 1000, { category: "other" }),
    entry("example-other-store", 970, 1000, { store: "other-shop" }),
    entry("example-other-rating", 980, 1000, { rating: 4.5 }),
    entry("example-too-expensive", 1050, 1100),
  ];
  const params = new URLSearchParams(
    "q=example&category=goods&store=example-shop&brand=Example&rating=4.8&max=10&discount=15&sort=price-desc",
  );
  const products = publicCatalog(entries);
  const slugs = (items: Product[]) => items.map(({ slug }) => slug);
  assert.deepEqual(slugs(queryCatalog(entries, params).items), [
    "example-match",
  ]);
  assert.deepEqual(slugs(filterProducts(products, params, "brand")), [
    "example-match",
    "example-other-brand",
  ]);
  assert.deepEqual(slugs(filterProducts(products, params, "price")), [
    "example-too-expensive",
    "example-match",
  ]);
  assert.deepEqual(slugs(filterProducts(products, params, "discount")), [
    "example-match",
    "example-regular",
    "example-other-band",
  ]);
});

test("unknown discount values yield no results without affecting direct product reads", () => {
  const entries = [entry("sale", 900, 1000)];
  assert.equal(
    queryCatalog(entries, new URLSearchParams("discount=015")).count,
    0,
  );
  assert.equal(
    queryCatalog(entries, new URLSearchParams("product=sale&discount=015"))
      .count,
    1,
  );
});

test("only discount changes within the same results page can reuse its document", () => {
  const url = (path: string) => new URL(path, "http://127.0.0.1:3142");
  const current = url("/?q=Apple&discount=15&sort=price-asc");
  assert.equal(
    hasOnlyDiscountChange(current, url("/?sort=price-asc&q=Apple")),
    true,
  );
  assert.equal(
    hasOnlyDiscountChange(url("/?discount=any"), url("/?shop=1")),
    true,
  );
  assert.equal(
    hasOnlyDiscountChange(url("/?q=Apple&discount=15&page=2"), url("/?q=Apple")),
    true,
  );
  assert.equal(
    hasOnlyDiscountChange(url("/?q=Apple&discount=15&page=2"), url("/?q=Apple&page=3")),
    false,
  );
  for (const destination of [
    "/?q=AirPods&discount=25&sort=price-asc",
    "/?q=Apple&discount=25&sort=price-desc",
    "/?q=Apple&discount=25&product=airpods&sort=price-asc",
    "/search?q=Apple&discount=25&sort=price-asc",
    "/?q=Apple&discount=15&sort=price-asc",
    "http://127.0.0.1:3143/?q=Apple&discount=25&sort=price-asc",
  ]) {
    assert.equal(
      hasOnlyDiscountChange(current, url(destination)),
      false,
      destination,
    );
  }
  assert.equal(
    hasOnlyDiscountChange(
      url("/?product=airpods&discount=15"),
      url("/?product=airpods&discount=25"),
    ),
    false,
  );
});
