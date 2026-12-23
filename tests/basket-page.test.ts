// The basket page without a browser: how it is drawn, its sums and its words.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Basket as Stored, BasketItem } from "../lib/server/shopper-basket.ts";
import { changeStored, countItems, deviceLines, readListings, readStored, refusedWords, storedLines, sums } from "../lib/shop-basket.ts";
import { component } from "./fixtures/draw.ts";

const { Basket } = await component("store/basket-page");
const item = (slug: string, more: Partial<BasketItem> = {}): BasketItem => ({
  slug, productId: slug, merchantId: "m1", nameAr: "كوب " + slug, nameEn: "Cup " + slug, storeName: "Cup shop", image: null,
  priceMinor: 10000, originalPriceMinor: 12500, quantity: 1, saved: false, availability: "sufficient", ...more,
});
const gone = { nameAr: null, nameEn: null, storeName: null, priceMinor: null, originalPriceMinor: null, availability: "unavailable" } as const;
const stored = (items: BasketItem[]): Stored => {
  const { count, total, saving } = sums(storedLines({ items } as Stored));
  return { revision: "3", currency: "SAR", items, count, itemsMinor: total, savingsMinor: saving };
};
const draw = (lang: "ar" | "en", first: Stored | null, more = {}) => renderToStaticMarkup(createElement(Basket, {
  lang, products: [], pictures: {}, categories: [], visitor: "in", first, address: "", ...more })) as string;

test("the stored basket shows its stores, prices, notes about stock and sums", () => {
  const html = draw("en", stored([item("a", { quantity: 2 }), item("b", { storeName: "Tea shop", availability: "insufficient" }),
    item("c", { storeName: "Tea shop", availability: "out-of-stock" }), item("d", gone), item("e", { quantity: null, saved: true })]));
  for (const words of ["Your basket (4 items)", "Cup shop", "Tea shop", "No longer for sale", "There are fewer in stock", "Out of stock now",
    "Subtotal (4 items)", "500.00 SAR", "-100.00 SAR", "400.00 SAR", "No saved address yet", "Payment is not available yet"]) assert.ok(html.includes(words), words);
  assert.equal(html.split('data-testid="basket-line"').length - 1, 4, "a favourite is not in the basket");
  assert.doesNotMatch(html.replaceAll("العربية", ""), /MISSING-|[\u0600-\u06ff]/);
  assert.match(html, /<button type="button" class="confirm" disabled=""/);
});

test("Arabic has its own words, and an empty basket leads to the products", () => {
  const html = draw("ar", stored([item("a")]));
  for (const words of ["عرباتك (عنصر واحد)", "ملخص الطلب", "الإجمالي المقدر", "إزالة من السلة", "مسح الكل"]) assert.ok(html.includes(words), words);
  const nothing = draw("en", stored([item("e", { quantity: null, saved: true })]));
  assert.ok(nothing.includes("No products yet") && nothing.includes('href="/search"') && !nothing.includes("Clear all"));
});

test("a basket that could not be read never looks empty", () => {
  const html = draw("en", null);
  assert.ok(html.includes("cannot be reached") && html.includes("Try again") && !html.includes("No products yet"));
  assert.ok(draw("en", null, { visitor: "out", address: null }).includes("Loading the basket"), "a guest waits for this device");
});

test("something that is no longer for sale costs nothing", () => {
  assert.deepEqual(sums(storedLines({ items: [item("a", { quantity: 3 }), item("d", gone)] } as Stored)), { count: 3, total: 30000, saving: 7500 });
  assert.deepEqual(sums([]), { count: 0, total: 0, saving: 0 });
  const product = { slug: "a", name: { ar: "كوب", en: "Cup" }, description: { ar: "", en: "" }, category: "home", brand: "b", priceHalalas: 900, originalHalalas: 0, image: "", rating: 0, store: "s" };
  assert.deepEqual(sums(deviceLines({ a: 2, other: 5 }, [product], {}, () => "Shop")), { count: 2, total: 1800, saving: 0 });
});

test("the answers of the server become the right message", async () => {
  const say = (status: number, body: unknown) => async () => Response.json(body, { status });
  assert.deepEqual(await readStored(say(200, { result: { revision: "0" } })), { value: { revision: "0" } });
  assert.deepEqual(await changeStored("1", { type: "clear" }, say(409, { error: "stale", revision: "2" })), { refused: "stale" });
  assert.deepEqual(await changeStored("1", { type: "clear" }, say(400, { error: "invalid" })), { refused: "unavailable" });
  assert.deepEqual(await changeStored("1", { type: "clear" }, async () => { throw TypeError("offline"); }), { refused: "unconfirmed" }, "a lost change may be saved");
  assert.deepEqual(await readStored(async () => { throw TypeError("offline"); }), { refused: "unavailable" });
  let asked = "";
  await readListings(["a", "b"], async address => { asked = address; return Response.json({ result: { listings: [] } }); });
  assert.equal(asked, "/api/shopper/basket/listings?slug=a&slug=b");
  const all = ["stale", "not_for_sale", "conflict", "used", "denied", "signed_out", "unconfirmed", "unavailable", "device"] as const;
  for (const lang of ["ar", "en"] as const) assert.equal(new Set(all.map(code => refusedWords(code, lang))).size, all.length);
});

test("the word beside a number fits it", () => {
  assert.deepEqual([0, 1, 2, 3, 11, 100].map(n => countItems(n, "ar")), ["0 عنصر", "عنصر واحد", "عنصران", "3 عناصر", "11 عنصرًا", "100 عنصر"]);
  assert.deepEqual([1, 1200].map(n => countItems(n, "en")), ["1 item", "1,200 items"]);
});
