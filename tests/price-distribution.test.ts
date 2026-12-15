import { test } from "node:test";
import assert from "node:assert/strict";
import { priceDistribution } from "../components/price-distribution.ts";

test("price buckets include both endpoints and count duplicate prices once per item", () => {
  const distribution = priceDistribution([219, 100, 110, 109, 110]);
  assert.deepEqual(
    distribution.map((bucket) => bucket.count),
    [2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  );
  assert.deepEqual(distribution[0], { from: 100, to: 109, count: 2 });
  assert.deepEqual(distribution.at(-1), { from: 210, to: 219, count: 1 });
});

test("no prices, identical prices and one-halalah gaps need no invented range", () => {
  assert.deepEqual(priceDistribution([]), []);
  assert.deepEqual(priceDistribution([0, 0]), [{ from: 0, to: 0, count: 2 }]);
  assert.deepEqual(priceDistribution([1496, 1495]), [
    { from: 1495, to: 1495, count: 1 },
    { from: 1496, to: 1496, count: 1 },
  ]);
});
