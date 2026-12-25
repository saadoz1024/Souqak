// Draws the search page on the server without Next, in both languages.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Product } from "../lib/catalog.ts";
import { searchResults } from "../lib/search-results.ts";
import { component } from "./fixtures/draw.ts";

const { Search } = await component("store/search");

const products: Product[] = Array.from({ length: 40 }, (_, i) => ({
  slug: "p-" + i, name: { ar: "كوب " + i, en: "Cup " + i }, description: { ar: "وصف", en: "Text" },
  category: "home", brand: "Brand " + (i % 8), priceHalalas: 18900, originalHalalas: i ? 0 : 25200,
  image: `/design/p-${i}.webp`, rating: 4.7, store: "shop",
}));
const draw = (lang: "ar" | "en", query: string, list = products) => renderToStaticMarkup(createElement(Search, {
  lang, query, products: list, pictures: { "p-0": "/design/p-0.webp" }, visitor: "out", results: searchResults(list, new URLSearchParams(query)),
  categories: [{ slug: "home", ar: "المنزل", en: "Home" }],
})) as string;
const count = (html: string, part: string) => html.split(part).length - 1;

test("the results page shows 18 cards, prices, filters and links to the other pages", () => {
  for (const [lang, words] of [
    ["ar", ["نتائج البحث عن cup", "منتجًا لنتائج", "خصم 25%", "نطاق السعر", "علامة تجارية", "حتى 15%", "عرض الكل 8", "السابق", "التالي", "جميع الفئات"]],
    ["en", ["Search results for cup", "products for", "25% off", "Price range", "Brand", "Up to 15%", "View all 8", "Previous", "Next", "All categories"]],
  ] as const) {
    const html = draw(lang, "q=cup");
    for (const word of words) assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.equal(count(html, 'data-testid="product-card"'), 18);
    assert.ok(html.includes("189.00 SAR") && html.includes("252.00 SAR"));
    assert.ok(html.includes('href="/search?q=cup&amp;page=3"'));
    assert.ok(!html.includes("MISSING-"), html.match(/MISSING-[\w-]+/)?.[0]);
    if (lang === "en") assert.doesNotMatch(html.replaceAll("العربية", ""), /[؀-ۿ]/);
  }
});

test("a product without a picture shows a quiet sign, not a broken picture", () => {
  const html = draw("en", "");
  assert.equal(count(html, 'src="/design/p-'), 1);
  assert.equal(count(html, "no-picture"), 17);
});

test("a product that its store named in one language has its name and its link on both pages", () => {
  const list = [{ ...products[0]!, name: { ar: "", en: "Lamp" } }, { ...products[1]!, name: { ar: "كرسي", en: "" } }, products[2]!];
  for (const [lang, both] of [["ar", "كوب 2"], ["en", "Cup 2"]] as const)
    assert.deepEqual([...draw(lang, "", list).matchAll(/<h3 id="[^"]+"><a href="[^"]+">(.*?)<\/a><\/h3>/g)].map(([, name]) => name), ["Lamp", "كرسي", both], lang);
});

test("the word beside the number fits the number, in both languages", () => {
  const status = (lang: "ar" | "en", query: string) =>
    /data-testid="result-status">(.*?)<\/p>/.exec(draw(lang, query))![1]!.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"').trim();
  assert.equal(status("en", "q=cup+39"), '1 product for "cup 39"');
  assert.equal(status("ar", "q=cup+39"), 'منتج واحد لنتائج "cup 39"');
  assert.equal(status("en", ""), "40 products");
  assert.equal(status("ar", ""), "40 منتجًا");
  assert.equal(status("ar", "brand=Brand+1"), "5 منتجات");
});

test("the closed filter button on phones says how many filters are on", () => {
  const button = (query: string) => /aria-controls="side-body">(.*?)<\/button>/.exec(draw("en", query))![1]!.replace(/<[^>]+>/g, "");
  assert.equal(button("q=cup&sort=rating"), "Filters");
  assert.equal(button("brand=Brand+1&brand=Brand+2&min=5&max=900&stars=4"), "FiltersChosen: 4");
});

test("the price fields stand in the order that the keyboard follows", () => {
  const names = (lang: "ar" | "en") => [...draw(lang, "").matchAll(/<input[^>]*name="(min|max)"/g)].map(([, name]) => name);
  assert.deepEqual([names("ar"), names("en")], [["max", "min"], ["min", "max"]]);
});

test("an order that does not exist shows the default one", () => {
  for (const sort of ["constructor", "__proto__", "x"]) assert.ok(draw("en", "sort=" + sort).includes("Sort by: Default"), sort);
});

test("filters keep the words and go back to page 1", () => {
  const html = draw("en", "q=cup&brand=Brand+1&page=2&sort=rating");
  assert.ok(html.includes('href="/search?q=cup&amp;sort=rating"'), "clear filters");
  assert.match(html, /<input type="checkbox" name="brand" checked=""\/><span[^>]*><bdi>Brand 1/);
});

test("nothing found, filtered out and a wrong price are three different messages", () => {
  const none = draw("en", "q=%3Cb%3Ewireless");
  assert.ok(none.includes("No results for ") && none.includes("&lt;b&gt;wireless") && none.includes("Back to the home page"));
  assert.ok(draw("ar", "q=zzz").includes("لا توجد نتائج لـ "));
  assert.ok(draw("en", "q=cup&max=1").includes("No products match these filters"));
  assert.ok(draw("en", "min=abc").includes("Write the price in digits"));
});

test("choices whose meaning is not decided and claims without data are not shown", () => {
  for (const html of [draw("ar", "q=cup"), draw("en", "q=cup")])
    assert.doesNotMatch(html, /Recommended|Trending|Flash|Available in stores|sold|bought|Delivery speed|الموصى|الاتجاهات|تخفيضات سريعة|متوفر في المتاجر|تم البيع|سرعة التوصيل/);
});
