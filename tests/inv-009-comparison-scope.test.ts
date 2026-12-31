import assert from "node:assert/strict";
import { test } from "node:test";
import { investorWatchlist } from "../lib/demo-investor.ts";
import { openComparison } from "./fixtures/investor-comparison-watchlist.ts";

test("INV-009 comparison uses only the six eligible entries of the eight-store fixture", async t => {
  const comparison = await openComparison(t);
  assert.equal(investorWatchlist.listings.length, 8);
  const eligible = ["store-paper", "store-planters", "store-linen", "store-lamps", "store-stamps", "store-travel"];
  for (const period of ["7d", "30d", "90d", "all"] as const) {
    const data = await comparison.read(period);
    assert.deepEqual(data.items.map(store => store.id), eligible);
  }
  for (const query of [
    "period=30d&storeId=store-paper",
    "period=30d&storeIds=store-paper&storeIds=store-shelving",
    "period=30d&period=7d",
  ]) {
    const response = comparison.request(query);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }
  await comparison.checkGrants("30d");
});
