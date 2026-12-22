// Draws the search page on the server without Next, in both languages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { Product } from "../lib/catalog.ts";
import { searchResults } from "../lib/search-results.ts";

const stand = (code: string) => "data:text/javascript," + encodeURIComponent(code);
const react = import.meta.resolve("react");
// `import css from "x.module.css"` gives the class name back. A name the file does not have becomes "MISSING".
const styles = (url: string) => {
  const names = [...new Set([...readFileSync(fileURLToPath(url), "utf8").matchAll(/\.(-?[a-z_][\w-]*)/gi)].map(m => m[1]))];
  return `const names = new Set(${JSON.stringify(names)}); export default new Proxy({}, { get: (_, n) => names.has(n) ? n : "MISSING-" + String(n) })`;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/link") return { shortCircuit: true, url: stand(
      `import { createElement } from ${JSON.stringify(react)}; export default ({ scroll, ...props }) => createElement("a", props)`) };
    if (specifier === "next/navigation") return { shortCircuit: true, url: stand("export const useRouter = () => ({ push() {}, refresh() {} })") };
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && context.parentURL?.includes("/components/")) {
      for (const end of [".tsx", ".ts"]) try { return next(specifier + end, context); } catch { /* the other ending */ }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".module.css")) return { format: "module", shortCircuit: true, source: styles(url) };
    if (url.endsWith(".tsx")) return { format: "module", shortCircuit: true, source: ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText };
    return next(url, context);
  },
});
const { Search } = await import(new URL("../components/store/search.tsx", import.meta.url).href);

const products: Product[] = Array.from({ length: 40 }, (_, i) => ({
  slug: "p-" + i, name: { ar: "كوب " + i, en: "Cup " + i }, description: { ar: "وصف", en: "Text" },
  category: "home", brand: "Brand " + (i % 8), priceHalalas: 18900, originalHalalas: i ? 0 : 25200,
  image: `/design/p-${i}.webp`, rating: 4.7, store: "shop",
}));
const draw = (lang: "ar" | "en", query: string) => renderToStaticMarkup(createElement(Search, {
  lang, query, products, results: searchResults(products, new URLSearchParams(query)),
  categories: [{ slug: "home", ar: "المنزل", en: "Home" }],
})) as string;
const count = (html: string, part: string) => html.split(part).length - 1;

test("the results page shows 18 cards, prices, filters and links to the other pages", () => {
  for (const [lang, words] of [
    ["ar", ["نتائج البحث عن cup", "منتجات لنتائج", "خصم 25%", "نطاق السعر", "علامة تجارية", "حتى 15%", "عرض الكل 8", "السابق", "التالي", "جميع الفئات"]],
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
