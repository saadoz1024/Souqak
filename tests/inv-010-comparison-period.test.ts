import assert from "node:assert/strict";
import { test } from "node:test";
import { openComparison } from "./fixtures/investor-comparison-watchlist.ts";

test("INV-010 aggregates orders within inclusive periods independently of saved dates", async t => {
  const comparison = await openComparison(t);
  for (const [period, start, count, days, total, average] of [
    ["7d", "2026-12-07", 3, 2, 5240, 1747],
    ["30d", "2026-11-14", 5, 4, 10490, 2098],
    ["90d", "2026-09-15", 7, 6, 15115, 2159],
    ["all", "2026-08-15", 9, 8, 19715, 2191],
  ] as const) {
    const data = await comparison.read(period);
    assert.deepEqual([data.from, data.asOf], [start, "2026-12-13"]);
    const paper = data.items.find(store => store.id === "store-paper");
    assert.ok(paper?.available);
    assert.deepEqual([paper.orderCount, paper.activeDays, paper.totalHalalas, paper.averageOrderHalalas],
      [count, days, total, average]);
  }
  const short = await comparison.read("7d");
  const planters = short.items.find(store => store.id === "store-planters");
  assert.ok(planters?.available);
  assert.equal(planters.totalHalalas, 15399);
  assert.equal(planters.averageOrderHalalas, 7700);

  // Travel Organisers was saved before the 90-day window but has a November order.
  const longer = await comparison.read("90d");
  const travel = longer.items.find(store => store.id === "store-travel");
  assert.ok(travel?.available);
  assert.deepEqual([travel.orderCount, travel.activeDays, travel.totalHalalas, travel.averageOrderHalalas],
    [1, 1, 7800, 7800]);
  await comparison.checkGrants("7d");
});
