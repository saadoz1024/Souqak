import assert from "node:assert/strict";
import { test } from "node:test";
import { openComparison } from "./fixtures/investor-comparison-watchlist.ts";

test("INV-011 reports missing and covered empty periods from the actual 30-day samples", async t => {
  const comparison = await openComparison(t);
  const data = await comparison.read("30d");
  const stamps = data.items.find(store => store.id === "store-stamps");
  assert.ok(stamps);
  assert.deepEqual([stamps.available, stamps.orderCount, stamps.activeDays, stamps.totalHalalas,
    stamps.averageOrderHalalas], [false, null, null, null, null]);
  const travel = data.items.find(store => store.id === "store-travel");
  assert.ok(travel);
  assert.deepEqual([travel.available, travel.orderCount, travel.activeDays, travel.totalHalalas,
    travel.averageOrderHalalas], [true, 0, 0, 0, null]);
  await comparison.checkGrants("30d");
});
