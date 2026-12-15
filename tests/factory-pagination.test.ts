import assert from "node:assert/strict";
import test from "node:test";
import { factoryRequestPage } from "../components/dashboards/factory-pagination.ts";

const rows = Array.from({ length: 9 }, (_, index) => ({ id: `request-${index + 1}` }));

test("factory request pages use only the supplied rows and report the full result range", () => {
  const first = factoryRequestPage(rows, new URLSearchParams());
  assert.deepEqual(first.items, rows.slice(0, 4));
  assert.deepEqual([first.page, first.pageCount, first.first, first.last, first.total], [1, 3, 1, 4, 9]);

  const last = factoryRequestPage(rows, new URLSearchParams("page=3"));
  assert.deepEqual(last.items, rows.slice(8));
  assert.deepEqual([last.first, last.last, last.total], [9, 9, 9]);

  const larger = factoryRequestPage(rows, new URLSearchParams("page=2&pageSize=10"));
  assert.equal(larger.size, 10);
  assert.equal(larger.page, 1);
  assert.deepEqual(larger.items, rows);
});

test("factory request pages clamp stale links and fall back for malformed numbers", () => {
  for (const value of ["0", "-1", "1.5", "2e1", " 2 ", "2x"]) {
    assert.equal(factoryRequestPage(rows, new URLSearchParams({ page: value, pageSize: "1000" })).page, 1);
  }
  const last = factoryRequestPage(rows, new URLSearchParams({ page: "9".repeat(400) }));
  assert.equal(last.page, 3);
  assert.deepEqual(last.items, rows.slice(8));

  const empty = factoryRequestPage([], new URLSearchParams("page=3"));
  assert.deepEqual([empty.page, empty.pageCount, empty.first, empty.last, empty.total], [1, 1, 0, 0, 0]);
  assert.deepEqual(empty.items, []);
});
