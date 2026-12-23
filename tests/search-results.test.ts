import assert from "node:assert/strict";
import test from "node:test";
import type { Product } from "../lib/catalog.ts";
import { pageNumbers, searchResults } from "../lib/search-results.ts";

const brands = ["Apple", "Dell", "HP"];
// Forty products: prices 100, 200 ... 4000 riyals, brands in turn, ratings 0 to 4.5.
const products: Product[] = Array.from({ length: 40 }, (_, i) => ({
  slug: "p-" + i, name: { ar: "كوب " + i, en: "Cup " + i }, description: { ar: "وصف", en: "Text" },
  category: i < 30 ? "home" : "baby", brand: brands[i % 3]!, priceHalalas: (i + 1) * 10000,
  originalHalalas: i % 4 ? 0 : (i + 1) * 12500, image: `/design/p-${i}.webp`, rating: (i % 10) / 2, store: "shop",
}));
const search = (query: string) => searchResults(products, new URLSearchParams(query));

test("results come 18 at a time and every product is on exactly one page", () => {
  const all = [1, 2, 3].map(page => search("q=cup&page=" + page));
  assert.deepEqual(all.map(r => [r.total, r.page, r.pages, r.items.length]), [[40, 1, 3, 18], [40, 2, 3, 18], [40, 3, 3, 4]]);
  assert.equal(new Set(all.flatMap(r => r.items.map(p => p.slug))).size, 40);
});

test("a page number that does not exist leads to a real page", () => {
  for (const [page, expected] of [["99", 3], ["0", 1], ["-1", 1], ["x", 1], ["1.5", 1], ["", 1]])
    assert.equal(search("page=" + page).page, expected, String(page));
});

test("several brands and several star levels can be chosen at once", () => {
  assert.deepEqual([...new Set(search("brand=Apple&brand=HP").items.map(p => p.brand))].sort(), ["Apple", "HP"]);
  assert.equal(search("brand=Apple&brand=Dell&brand=HP").total, 40);
  assert.equal(search("stars=4&stars=3").total, products.filter(p => p.rating >= 3 && p.rating < 5).length);
  assert.equal(search("brand=Nobody").total, 0);
});

test("each number is what choosing it would give, with the other filters kept", () => {
  const query = "category=home&brand=Dell&stars=2&stars=4&max=2500";
  const counts = search(query);
  for (const { name, count } of counts.brands) {
    const next = new URLSearchParams(query);
    next.set("brand", name);
    assert.equal(searchResults(products, next).total, count, name);
  }
  for (const { level, count } of counts.stars) {
    const next = new URLSearchParams(query);
    next.set("stars", String(level));
    assert.equal(searchResults(products, next).total, count, "stars " + level);
  }
  for (const { limit, count } of counts.discounts) assert.equal(search(query + "&discount=" + limit).total, count, limit);
  assert.deepEqual(search("").priceCounts, [4, 21, 15]);
});

test("a chosen brand stays in the list even when nothing is left of it", () => {
  assert.deepEqual(search("brand=Dell&max=100").brands.find(b => b.name === "Dell"), { name: "Dell", count: 0 });
});

test("a brand that no product has does not enter the list", () => {
  assert.deepEqual(search("brand=Nobody&brand=Dell").brands.map(b => b.name).sort(), ["Apple", "Dell", "HP"]);
});

test("a wrong price is reported and does not hide the products", () => {
  assert.deepEqual([search("min=abc").badPrice, search("min=abc").total], ["format", 40]);
  assert.deepEqual([search("min=5&max=1").badPrice, search("min=5&max=1").total], ["reversed", 40]);
  assert.equal(search("min=1").badPrice, undefined);
});

test("no match for the words is told apart from filters that leave nothing", () => {
  assert.equal(search("q=zzzz").nothing, true);
  assert.deepEqual([search("q=cup&max=1").nothing, search("q=cup&max=1").total], [false, 0]);
  assert.equal(searchResults([], new URLSearchParams()).nothing, true);
});

test("the page numbers show the first, the last and the neighbours", () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(2, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(5, 9), [1, 0, 4, 5, 6, 0, 9]);
});
