import assert from "node:assert/strict";
import test from "node:test";
import type { Product } from "../lib/catalog.ts";
import { hasOnlyDiscountChange } from "../lib/filters.ts";
import type { FilterFacts } from "../lib/option-choice.ts";
import { queryCatalog } from "../lib/public-catalog.ts";
import { filterBySpecs, filterLink, selectedSpecs } from "../lib/spec-filters.ts";
import { publicSelection } from "../lib/server/spec-search.ts";

const product = (slug: string, brand: string): Product => ({
  slug, brand, name: { ar: "كوب", en: "Cup" }, description: { ar: "وصف", en: "Text" }, category: "home",
  priceHalalas: 100, originalHalalas: 100, image: `/design/${slug}.webp`, rating: 4, store: "shop",
});
const products = [product("mixed", "One"), product("blue-medium", "One"), product("white-small", "Two"), product("plain", "Two")];
const entries = [
  ...products.map(p => ({ ...p, published: true, activeStore: true })),
  { ...product("draft", "One"), published: false, activeStore: true },
  { ...product("closed", "One"), published: true, activeStore: false },
];
const snapshot = { query: (params: URLSearchParams) => queryCatalog(entries, params) };

const known = (slug: string, valueSlug: string, position: number) => ({ slug, valueSlug, position,
  nameAr: slug, nameEn: slug, valueAr: valueSlug, valueEn: valueSlug, colour: null });
const choice = (...pairs: string[]) => ({ soldOut: false, pairs });
const facts: FilterFacts = {
  attributes: [known("color", "blue", 1), known("color", "white", 2), known("color", "red", 3), known("color", "gold", 4),
    known("size", "s", 1), known("size", "m", 2)],
  products: [
    // Blue only in S and red only in M: together they do not make a blue M.
    { slug: "mixed", choices: [choice("color:blue", "size:s"), choice("color:red", "size:m")] },
    { slug: "blue-medium", choices: [choice("color:blue", "size:m")] },
    { slug: "white-small", choices: [choice("color:white", "size:s")] },
    { slug: "plain", choices: [choice()] },
    { slug: "draft", choices: [choice("color:gold", "size:m")] },
    { slug: "closed", choices: [choice("color:gold", "size:m")] },
  ],
};
const select = (query: string, read: () => Promise<FilterFacts | null> = async () => facts) =>
  publicSelection(snapshot, new URLSearchParams(query), read);
const slugs = (found: { items: Product[] }) => found.items.map(({ slug }) => slug);

test("values of one attribute widen the results, and one choice must meet every attribute", async () => {
  assert.deepEqual(slugs(await select("spec=color:blue")), ["mixed", "blue-medium"]);
  assert.deepEqual(slugs(await select("spec=color:blue&spec=color:white")), ["mixed", "blue-medium", "white-small"]);
  assert.deepEqual(slugs(await select("spec=color:blue&spec=size:m")), ["blue-medium"]);
  assert.deepEqual(slugs(await select("spec=color:blue&spec=color:white&spec=size:s")), ["mixed", "white-small"]);
  const both = await select("spec=color:blue&spec=color:white&brand=One");
  assert.deepEqual([slugs(both), both.count], [["mixed", "blue-medium"], 2]);
});

test("facts never bring back or name what is not public", async () => {
  const gold = await select("spec=color:gold");
  assert.deepEqual([slugs(gold), gold.specs?.matching], [[], []]);
  assert.ok(!JSON.stringify(gold.specs?.groups).includes("gold"));
  const all = await select("shop=1");
  assert.deepEqual(slugs(all), products.map(({ slug }) => slug));
  assert.equal(all.specs?.matching, null);
});

test("each number is what choosing that value would show beside the other filters", async () => {
  const counts = async (query: string) => (await select(query)).specs!.groups
    .map(group => [group.slug, group.values.map(v => [v.value, v.count, v.chosen])]);
  assert.deepEqual(await counts("spec=color:blue&spec=size:m"), [
    ["color", [["blue", 1, true], ["red", 1, false]]], ["size", [["s", 1, false], ["m", 1, true]]]]);
  assert.deepEqual(await counts("brand=Two"), [["color", [["white", 1, false]]], ["size", [["s", 1, false]]]]);
});

test("a specification that cannot be checked never shows unfiltered results", async () => {
  const down = async () => { throw new Error("down"); };
  await assert.rejects(select("spec=color:blue", down));
  assert.deepEqual(slugs(await select("spec=color:blue", async () => null)), []);
  const without = await select("brand=One", async () => null);
  assert.deepEqual([slugs(without), without.specs], [["mixed", "blue-medium"], undefined]);
});

test("without a chosen one a failed read leaves only the specifications out", async t => {
  t.mock.method(console, "error", () => {});
  const found = await select("brand=One", async () => { throw new Error("down"); });
  assert.deepEqual([slugs(found), found.specs], [["mixed", "blue-medium"], undefined]);
});

test("one product and the whole catalog do not read the facts", async () => {
  const never = async () => assert.fail("read");
  assert.deepEqual(slugs(await select("product=plain&spec=color:blue", never)), ["plain"]);
  assert.equal((await select("", never)).count, products.length);
});

test("an address keeps each readable choice once", () => {
  assert.deepEqual(selectedSpecs(new URLSearchParams("spec=color:blue&spec=&spec=color&spec=Color:Blue&spec=color:blue&spec=size:m")),
    ["color:blue", "size:m"]);
  assert.equal(filterBySpecs(products, products, facts, new URLSearchParams("spec=color")).count, products.length);
});

test("a sent form keeps every specification and starts at the first page", () => {
  const url = filterLink([["q", "cup"], ["brand", ""], ["sort", "rating"], ["spec", "color:blue"], ["spec", "color:white"],
    ["spec", "size:m"]]);
  const query = new URLSearchParams(url);
  assert.deepEqual(query.getAll("spec"), ["color:blue", "color:white", "size:m"]);
  assert.deepEqual([query.get("q"), query.get("sort"), query.has("brand"), query.has("page")], ["cup", "rating", false, false]);
  assert.equal(filterLink([["q", ""]]), "?shop=1");
});

test("a changed specification is not a discount change", () => {
  const at = (query: string) => new URL("http://localhost/?" + query);
  assert.equal(hasOnlyDiscountChange(at("spec=color:blue&spec=size:m"), at("spec=color:blue&spec=size:m&discount=any")), true);
  assert.equal(hasOnlyDiscountChange(at("spec=color:blue&spec=size:m"), at("spec=color:blue&discount=any")), false);
});
