import assert from "node:assert/strict";
import test from "node:test";
import { publicCatalog, type Entry } from "../lib/catalog.ts";
import { filterProducts } from "../lib/filters.ts";
import { resultPage, resultPageHref } from "../lib/result-pagination.ts";

const items = Array.from({ length: 29 }, (_, index) => index + 1);
const params = (page: string) => new URLSearchParams({ page });

test("a fixed order has no gaps or duplicates across inclusive ranges", () => {
  const first = resultPage(items, new URLSearchParams());
  const second = resultPage(items, params("2"));
  const last = resultPage(items, params("3"));
  assert.deepEqual([first.first, first.last, first.total, first.pageCount], [1, 12, 29, 3]);
  assert.deepEqual([second.first, second.last], [13, 24]);
  assert.deepEqual([last.first, last.last], [25, 29]);
  assert.deepEqual([...first.items, ...second.items, ...last.items], items);
});

test("malformed and duplicate pages use the first page; out-of-range integers use the last", () => {
  for (const raw of ["", "0", "-1", "1.5", "2e0", "02", " 2", "9007199254740992"]) {
    assert.equal(resultPage(items, params(raw)).page, 1, raw);
  }
  assert.equal(resultPage(items, new URLSearchParams("page=2&page=3")).page, 1);
  assert.equal(resultPage(items, params("400")).page, 3);
});

test("empty sets and exact multiples have no phantom page", () => {
  assert.deepEqual(resultPage([], params("2")), {
    page: 1, pageCount: 0, first: 0, last: 0, total: 0, items: [],
  });
  const last = resultPage(items.slice(0, 24), params("3"));
  assert.deepEqual([last.page, last.first, last.last], [2, 13, 24]);
});

test("paging starts after authorization, filters, and global sorting", () => {
  const entries: Entry[] = items.map((index) => ({
    slug: "fixture-" + index,
    name: { ar: "منتج تجريبي", en: "Fixture" },
    description: { ar: "وصف تجريبي", en: "Fixture description" },
    category: "electronics",
    brand: "Fixture",
    store: "Fixture",
    priceHalalas: index * 100,
    originalHalalas: index % 2 ? index * 200 : index * 100,
    rating: 4,
    image: "/design/fixture-" + index + ".webp",
    activeStore: index !== 25,
    published: index !== 27,
  }));
  const search = new URLSearchParams("q=fixture&discount=any&sort=price-desc&page=2");
  const page = resultPage(filterProducts(publicCatalog(entries), search), search);
  assert.deepEqual([page.first, page.last, page.total], [13, 13, 13]);
  assert.deepEqual(page.items.map((product) => product.slug), ["fixture-1"]);
});

test("page links retain applied search and keep the first page on Results", () => {
  const search = new URLSearchParams("q=fixture&discount=any&sort=price-desc&page=4");
  assert.equal(resultPageHref(search, 2), "?q=fixture&discount=any&sort=price-desc&page=2");
  assert.equal(resultPageHref(search, 1), "?q=fixture&discount=any&sort=price-desc");
  assert.equal(resultPageHref(params("2"), 1), "?shop=1");
  assert.equal(search.get("page"), "4");
});
