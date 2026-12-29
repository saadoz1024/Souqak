import assert from "node:assert/strict";
import test from "node:test";
import { paginateResults, pageNumbers, resultPageHref } from "../lib/search-pagination.ts";

test("ordered results appear once across three pages", () => {
  const items = Array.from({ length: 37 }, (_, index) => index);
  const pages = ["1", "2", "3"].map(page => paginateResults(items, page));
  assert.deepEqual(pages.map(({ page, pages, items }) => [page, pages, items.length]),
    [[1, 3, 18], [2, 3, 18], [3, 3, 1]]);
  assert.deepEqual(pages.flatMap(page => page.items), items);
});

test("out-of-range and empty result URLs land on valid pages", () => {
  const items = Array.from({ length: 36 }, (_, index) => index);
  assert.equal(paginateResults(items, "999999").page, 2);
  for (const invalid of ["", "0", "-1", "2.5", "abc"]) {
    assert.equal(paginateResults(items, invalid).page, 1);
  }
  assert.deepEqual(paginateResults([], "2"), { page: 1, pages: 1, items: [] });
  assert.deepEqual(pageNumbers(5, 9), [1, 0, 4, 5, 6, 0, 9]);
});

test("page links keep the query and filters and omit page one", () => {
  const params = new URLSearchParams("q=cup&store=sample&sort=price-asc&page=2");
  assert.equal(resultPageHref(params, 3), "?q=cup&store=sample&sort=price-asc&page=3");
  assert.equal(resultPageHref(params, 1), "?q=cup&store=sample&sort=price-asc");
  assert.equal(params.get("page"), "2");
  assert.equal(resultPageHref(new URLSearchParams("page=2"), 1), "?shop=1");
});

test("pagination links retain all specification values on the next and first pages", () => {
  const params = new URLSearchParams([
    ["q", "cup"], ["spec", "color:blue"], ["spec", "color:white"],
    ["spec", "capacity:large"], ["page", "2"],
  ]);
  const selections = ["color:blue", "color:white", "capacity:large"];
  for (const page of [1, 3]) {
    const query = new URLSearchParams(resultPageHref(params, page));
    assert.deepEqual(query.getAll("spec"), selections);
    assert.equal(query.get("page"), page === 1 ? null : String(page));
  }
});
