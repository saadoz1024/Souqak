import test from "node:test";
import assert from "node:assert/strict";
import { priceRange } from "../lib/filters.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
import { entries } from "../lib/data.ts";
import { filterProducts } from "../lib/filters.ts";
import * as prices from "../components/price-distribution.ts";

const catalogue = queryCatalog(entries, new URLSearchParams()).items;
const electronics = new URLSearchParams("category=electronics");
const scope = filterProducts(catalogue, electronics, "price").map(
  (p) => p.priceHalalas,
);

test("repairing an invalid range retains the category's price choices without broadening results", () => {
  const q = new URLSearchParams("category=electronics&min=730&max=729");
  assert.throws(() => queryCatalog(entries, q), RangeError);
  assert.deepEqual(
    filterProducts(catalogue, q, "price").map((p) => p.priceHalalas),
    scope,
  );
  assert.throws(() => filterProducts(catalogue, q, "brand"), RangeError);
  q.set("min", "500");
  assert.equal(priceRange(q).invalid, false);
  assert.deepEqual(
    queryCatalog(entries, q).items.map((item) => item.slug),
    ["airpods"],
  );
});

test("draft values narrow the chart immediately, including equal and zero bounds", () => {
  const applied = electronics.toString();
  const model = (query: string) =>
    prices.priceSelection(scope, priceRange(new URLSearchParams(query)));
  for (const max of ["729", "٧٢٩"]) {
    const s = model("max=" + max)!;
    assert.deepEqual(
      [s.start, s.end, s.low, s.high],
      [9900, 389900, 9900, 72900],
    );
    assert.deepEqual(
      s.selected.sort((a, b) => a - b),
      [9900, 14500, 72900],
    );
  }
  assert.deepEqual(model("min=729&max=729")!.selected, [72900]);
  const empty = model("max=0")!;
  assert.deepEqual(
    [empty.start, empty.low, empty.high, empty.end],
    [0, 0, 0, 389900],
  );
  assert.deepEqual(empty.selected, []);
  assert.equal(model("min=730&max=729"), null);
  assert.equal(model("min=500&max=729")!.selected.length, 1);
  assert.equal(electronics.toString(), applied);
  assert.equal(model("")!.selected.length, 6);
});

test("inactive and unpublished electronics cannot add matches to the price preview", () => {
  const airpods = entries.find((entry) => entry.slug === "airpods")!;
  const restricted = [
    {
      ...airpods,
      slug: "inactive-price-match",
      image: "/design/inactive-price-match.webp",
      activeStore: false,
    },
    {
      ...airpods,
      slug: "draft-price-match",
      image: "/design/draft-price-match.webp",
      published: false,
    },
  ];
  const equalBounds = new URLSearchParams("category=electronics&min=729&max=729");
  const eligible = restricted.map((entry) => ({ ...entry, published: true, activeStore: true }));
  assert.equal(queryCatalog(eligible, equalBounds).count, 2, "both fixtures can match when public");

  const visible = queryCatalog([...entries, ...restricted], new URLSearchParams()).items;
  const available = filterProducts(visible, electronics, "price").map((product) => product.priceHalalas);

  for (const [draft, expected] of [
    ["max=729", [9900, 14500, 72900]],
    ["min=729&max=729", [72900]],
  ] as const) {
    const selected = prices.priceSelection(
      available,
      priceRange(new URLSearchParams(draft)),
    )!.selected;
    assert.deepEqual(selected.sort((a, b) => a - b), expected, draft);
  }
});

test("the closest thumb takes taps and either side can reopen a collapsed range", () => {
  const s = prices.priceSelection(scope, {})!;
  for (const width of [160, 246, 346, 660]) {
    assert.equal(prices.priceAt(s, width / 2, width), 199900);
    assert.equal(prices.priceAt(s, -1, width), 9900);
    assert.equal(prices.priceAt(s, width + 1, width), 389900);
  }
  assert.equal(prices.nearestBoundary(s, 199900), "min");
  assert.equal(prices.nearestBoundary(s, 350000), "max");
  const same = { ...s, low: 72900, high: 72900 };
  assert.equal(prices.nearestBoundary(same, 72899), "min");
  assert.equal(prices.nearestBoundary(same, 72901), "max");
  assert.equal(prices.nearestBoundary(same, 72900, "max"), "max");
});

test("typed prices outside the catalog keep the exact bounds in the preview", () => {
  for (const [bounds, expected] of [
    ["max=98.99", { start: 9899, low: 9899, high: 9899, end: 389900 }],
    ["min=3900.01", { start: 9900, low: 390001, high: 390001, end: 390001 }],
  ] as const) {
    const range = priceRange(new URLSearchParams(bounds));
    assert.deepEqual(prices.priceSelection(scope, range), {
      ...expected,
      selected: [],
    });
  }
});

test("keyboard steps preserve halalas and never cross the other thumb", () => {
  const s = prices.priceSelection(scope, { min: 50025, max: 72900 })!;
  assert.equal(prices.keyPrice(s, "min", "ArrowUp"), 50125);
  assert.equal(prices.keyPrice(s, "min", "ArrowRight", true), 51025);
  assert.equal(prices.keyPrice(s, "min", "PageUp"), 51025);
  assert.equal(prices.keyPrice(s, "max", "PageDown"), 71900);
  assert.equal(prices.keyPrice(s, "min", "End"), 72900);
  assert.equal(prices.keyPrice(s, "max", "Home"), 50025);
  assert.equal(prices.keyPrice(s, "max", "End"), 389900);
  assert.equal(prices.keyPrice(s, "min", "Home"), 9900);
  assert.equal(
    prices.keyPrice({ ...s, high: 50028 }, "min", "ArrowRight"),
    50028,
  );
  assert.equal(prices.keyPrice(s, "min", "Tab"), undefined);
});
