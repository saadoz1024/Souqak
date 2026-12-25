// The home page (W001), drawn on the server without Next in both languages, and where its links and old links lead.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { oldHomeLink, targetHref, timeLeft, type HomeItem, type HomeSlots } from "../lib/home.ts";
import { component } from "./fixtures/draw.ts";

const { Home } = await component("store/home");
const languages = ["ar", "en"] as const;
const both = (name: string) => ({ ar: `${name} ع`, en: `${name} E` });
const products = Array.from({ length: 12 }, (_, i) => ({
  slug: `p-${i}`, name: both(`Cup ${i}`), description: both("Text"), category: "home", brand: "B", priceHalalas: 18900,
  originalHalalas: i ? 0 : 25200, image: `/design/p-${i}.webp`, rating: i ? 0 : 4.7, store: "shop",
}));
const item = (id: string, more: Partial<HomeItem> = {}): HomeItem => ({
  id, eyebrow: null, title: both(id), text: null, button: null, pictureFileId: null, target: null, products: [], endsAt: null, store: null, ...more,
});
const now = Date.parse("2026-12-25T00:00:00Z");
const draw = (lang: "ar" | "en", slots: HomeSlots, list: object[] = products) => {
  const html = renderToStaticMarkup(createElement(Home, {
    lang, slots, products: list, pictures: { "p-0": "/design/p-0.webp" }, visitor: "out", owner: null, first: null, now,
    categories: [{ slug: "home", ar: "المنزل", en: "Home" }, { slug: "tools", ar: "أدوات", en: "Tools" }],
  })) as string;
  assert.doesNotMatch(html, /MISSING-|undefined|\[object|NaN/);
  assert.equal(html.split("<h1").length, 2);
  return html.slice(html.indexOf("<main"));
};
const cards = (html: string) => html.split('data-testid="product-card"').length - 1;

for (const lang of languages) test(`nothing published, ${lang}: our departments and first products, under plain names`, () => {
  const html = draw(lang, {});
  assert.equal(cards(html), 8);
  assert.ok(html.includes(lang === "ar" ? ">المنتجات</h2>" : ">Products</h2>"));
  assert.match(html, /href="\/search\?category=home"><span>[^<]+<\/span><img src="\/design\/home\.webp"/);
  assert.match(html, /href="\/search\?category=tools"><span>[^<]+<\/span><\/a>/); // no picture of ours: none is shown
  assert.doesNotMatch(html, /thousands|آلاف|2100|3200|\/vendor\/start/);
});

test("what staff published takes the place of our own rows", () => {
  const slots: HomeSlots = {
    hero: [item("Big", { pictureFileId: "f1", button: both("Look"), target: { kind: "product", id: "p-1" } }), item("Plain", { button: both("Nowhere") })],
    categories: [item("Kitchen", { target: { kind: "category", id: "home" } })],
    today: [item("Today", { products: products.slice(0, 2), endsAt: "2026-12-26T01:02:03Z" }), item("Empty")],
    exclusive: [item("Only here", { eyebrow: both("New"), products: products.slice(2, 3) })],
  };
  const html = draw("en", slots);
  assert.equal(cards(html), 3);
  assert.doesNotMatch(html, />Products<|>Tools<|Empty E|Nowhere/);
  assert.match(html, /src="\/api\/files\/f1" alt="" loading="eager"/);
  assert.match(html, /href="\/product\/p-1">Look E<span class="spoken">: Big E/);
  assert.match(html, /The offer ends on 26 December 2026 at 04:02<\/time><span[^>]*>01<\/span><span[^>]*>01<\/span><span[^>]*>02<\/span><span[^>]*>03</);
  assert.match(draw("ar", slots), /ينتهي العرض في ٢٦|ينتهي العرض في 26/);
});

test("a store shows its own numbers, and no rating while it has none", () => {
  const store = { handle: "my-shop", name: both("Shop"), description: null, logoFileId: null, coverFileId: "c1", rating: null, productCount: 1 };
  const html = draw("en", { stores: [item("S", { store })] });
  assert.ok(html.includes('href="/stores/my-shop"') && html.includes("<b>1</b> product<") && html.includes('href="/vendor/start"'));
  assert.doesNotMatch(html, /rating<|Invest|thousands/);
  assert.match(draw("en", { stores: [item("S", { store: { ...store, rating: 4.25, productCount: 3 } })] }), /<b>3<\/b> products<.*<b>4\.[23]<\/b> rating</);
});

test("what a store wrote in one language only is shown on the page of the other one too", () => {
  const store = { handle: "my-shop", name: { ar: "متجر الورد", en: "" }, description: { ar: "ورد كل يوم", en: "" }, logoFileId: null, coverFileId: null, rating: null, productCount: 1 };
  const page = (lang: "ar" | "en", mine: typeof store, name: typeof store.name) => draw(lang, { stores: [item("S", { store: mine })], month: [item("M", { products: [{ ...products[1]!, name }] })] });
  const english = page("en", store, { ar: "كوب", en: "" });
  assert.match(english, /<h3>متجر الورد<\/h3>/);
  assert.match(english, /<p>ورد كل يوم<\/p>/);
  assert.match(english, /aria-label="Browse متجر الورد"/);
  assert.match(english, /<h3><a href="\/product\/p-1">كوب<\/a><\/h3>/);
  const arabic = page("ar", { ...store, name: { ar: "", en: "Rose shop" }, description: { ar: "", en: "" } }, { ar: "", en: "Cup" });
  assert.match(arabic, /<h3>Rose shop<\/h3><p class="facts">/, "no empty line where the store wrote nothing about itself");
  assert.match(arabic, /aria-label="تصفّح Rose shop"/);
  assert.match(arabic, /aria-label="أضف إلى السلة: Cup"/);
});

test("a product that is sold out cannot be added, one with a lower price says how much", () => {
  const html = draw("en", { month: [item("M", { products: [{ ...products[0], soldOut: true }, products[1]] })] });
  assert.ok(html.includes("Sold out") && html.includes("25% off"));
  assert.doesNotMatch(html, /Add to basket: Cup 0/);
  assert.match(html, /Add to basket: Cup 1/);
});

test("no products at all: a plain sentence and the way to open a store", () => {
  const html = draw("en", {}, []);
  assert.match(html, /No products are on sale yet/);
  assert.match(html, /href="\/vendor\/start"/);
  assert.equal(cards(html), 0);
});

test("where the parts lead", () => {
  assert.equal(targetHref(null), null);
  assert.equal(targetHref({ kind: "product", id: "a b" }), "/product/a%20b");
  assert.equal(targetHref({ kind: "store", id: "shop" }), "/stores/shop");
  assert.equal(targetHref({ kind: "category", id: "home" }), "/search?category=home");
});

test("old links of the home page still lead to the same thing", () => {
  const old = (words: string) => oldHomeLink(new URLSearchParams(words));
  assert.equal(old(""), null);
  assert.equal(old("utm_source=mail"), null);
  assert.equal(old("q="), null);
  assert.equal(old("product=cup&q=x"), "/product/cup");
  assert.equal(old("product=../staff"), "/product/..%2Fstaff");
  assert.equal(old("q=cup&brand=a&brand=b"), "/search?q=cup&brand=a&brand=b");
  assert.equal(old("category=home&utm_source=mail"), "/search?category=home&utm_source=mail");
});

test("the time that is left, and nothing once it is over", () => {
  assert.deepEqual(timeLeft("2026-12-25T00:00:01Z", now), ["00", "00", "00", "01"]);
  assert.deepEqual(timeLeft("2027-04-05T00:00:00Z", now), ["101", "00", "00", "00"]);
  assert.equal(timeLeft("2026-12-25T00:00:00Z", now), null);
  assert.equal(timeLeft("no date", now), null);
});
