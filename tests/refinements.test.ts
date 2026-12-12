import { test } from "node:test";
import assert from "node:assert/strict";
import { entries } from "../lib/data.ts";
import { queryCatalog } from "../lib/public-catalog.ts";

test("minimum rating applies after public projection with Arabic prices and sorting", () => {
  const result = queryCatalog(
    entries,
    new URLSearchParams(
      "category=electronics&max=٧٢٩٫٠٠&rating=4.5&sort=price-asc",
    ),
  );
  assert.deepEqual(
    result.items.map((p) => p.slug),
    ["charger", "airpods"],
  );
  assert.equal(result.count, 2);
});
test("rating is inclusive, never broadens malformed queries or reveals restricted items", () => {
  const base = entries[0];
  const rows = [
    { ...base, rating: 4.5 },
    {
      ...base,
      slug: "draft-item",
      image: "/design/draft-item.webp",
      rating: 5,
      published: false,
    },
    {
      ...base,
      slug: "closed-item",
      image: "/design/closed-item.webp",
      rating: 5,
      activeStore: false,
    },
  ];
  for (const [rating, count] of [
    ["4.5", 1],
    ["4.6", 0],
    ["bad", 0],
    ["4.5x", 0],
    ["-1", 0],
    ["5.5", 0],
  ] as const)
    assert.equal(
      queryCatalog(rows, new URLSearchParams({ rating })).count,
      count,
    );
});
