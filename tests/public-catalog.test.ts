import test from "node:test";
import assert from "node:assert/strict";
import { entries } from "../lib/data.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
const original = entries[0];
const catalog = [
  { ...original, wholesalePrice: 999, internal: "PRIVATE_MARKER" },
  { ...original, slug: "private-a", published: false, brand: "PRIVATE_MARKER" },
  {
    ...original,
    slug: "private-b",
    activeStore: false,
    brand: "PRIVATE_MARKER",
  },
];
test("project before search and counting, including empty queries and sort", () => {
  for (const params of [
    "",
    "q=Apple",
    "sort=rating",
    "store=" + original.store,
    "category=" + original.category,
    "min=٠",
  ]) {
    const response = queryCatalog(catalog, new URLSearchParams(params));
    assert.equal(response.count, 1);
    assert.equal(response.items[0].slug, original.slug);
    assert.doesNotMatch(
      JSON.stringify(response),
      /PRIVATE_MARKER|private-[ab]|wholesalePrice|activeStore|published/,
    );
  }
  for (const params of [
    "q=PRIVATE_MARKER",
    "brand=PRIVATE_MARKER",
    "store=unknown",
    "category=unknown",
  ])
    assert.deepEqual(queryCatalog(catalog, new URLSearchParams(params)), {
      items: [],
      count: 0,
    });
});
test("unknown, inactive and unpublished detail requests return identical results", () => {
  for (const slug of ["", "private-a", "private-b", "missing"])
    assert.deepEqual(
      queryCatalog(catalog, new URLSearchParams({ product: slug })),
      { items: [], count: 0 },
    );
  assert.equal(
    queryCatalog(catalog, new URLSearchParams({ product: original.slug }))
      .count,
    1,
  );
});
test("malformed prices cannot broaden the selection", () => {
  for (const q of ["min=no", "max=-1", "min=3&max=1", "min=1.234"])
    assert.throws(
      () => queryCatalog(catalog, new URLSearchParams(q)),
      RangeError,
    );
});
