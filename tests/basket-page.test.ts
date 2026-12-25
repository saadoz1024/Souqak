// The basket page without a browser: how it is drawn, its sums and its words.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Basket as Stored, BasketItem } from "../lib/server/shopper-basket.ts";
import { changeStored, countItems, deviceLines, payable, pieces, readListings, readStored, refusedWords, shortWords, storedLines, sums } from "../lib/shop-basket.ts";
import { component } from "./fixtures/draw.ts";

const { Basket } = await component("store/basket-page");
const item = (slug: string, more: Partial<BasketItem> = {}): BasketItem => ({
  slug, productId: slug, merchantId: "m1", nameAr: "كوب " + slug, nameEn: "Cup " + slug, storeName: "cup", storeAr: "Cup shop", storeEn: "Cup shop", image: null,
  priceMinor: 10000, originalPriceMinor: 12500, quantity: 1, saved: false, availability: "sufficient", storeVerified: false, storeLogo: null, ...more,
});
const gone = { nameAr: null, nameEn: null, storeName: null, storeAr: null, storeEn: null, priceMinor: null, originalPriceMinor: null, availability: "unavailable" } as const;
const stored = (items: BasketItem[]): Stored => {
  const { count, total, saving } = sums(storedLines({ items } as Stored, "en"));
  return { revision: "3", currency: "SAR", items, count, itemsMinor: total, savingsMinor: saving };
};
const draw = (lang: "ar" | "en", first: Stored | null, more = {}) => renderToStaticMarkup(createElement(Basket, {
  lang, products: [], pictures: {}, categories: [], visitor: "in", owner: "me", first, address: "", ...more })) as string;

test("the stored basket shows its stores, prices, notes about stock and sums", () => {
  const html = draw("en", stored([item("a", { quantity: 2 }), item("b", { storeAr: "Tea shop", storeEn: "Tea shop", availability: "insufficient" }),
    item("c", { storeAr: "Tea shop", storeEn: "Tea shop", availability: "out-of-stock" }), item("d", gone), item("e", { quantity: null, saved: true })]));
  for (const words of ["Your basket (5 items)", "Cup shop", "Tea shop", "No longer for sale", "There are fewer in stock", "Out of stock now",
    "Subtotal (2 items)", "250.00 SAR", "-50.00 SAR", "200.00 SAR", "Without shipping", "No saved address yet"]) assert.ok(html.includes(words), words);
  // Neither of the Tea shop's lines can be ordered, so its three boxes are off. The fourth is the gift.
  assert.equal(html.match(/<input type="checkbox"[^>]*disabled=""/g)?.length, 4);
  assert.equal(html.match(/<input type="checkbox"[^>]*checked=""/g)?.length, 2);
  assert.equal(html.split('data-testid="basket-line"').length - 1, 4, "a favourite is not in the basket");
  // Two lines cannot be ordered, so theirs is off. Fewer and removing stay possible.
  assert.equal(html.match(/<button[^>]*aria-label="Increase quantity"[^>]*aria-disabled="true"/g)?.length, 2);
  assert.doesNotMatch(html, /<button[^>]*aria-label="(Decrease quantity|Remove from the basket)"[^>]*disabled/);
  assert.doesNotMatch(html.replaceAll("العربية", ""), /MISSING-|[\u0600-\u06ff]/);
  assert.match(html, /<button type="button" class="confirm">/, "the payment can go on");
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
  const waiting = draw("en", null, { visitor: "out", address: null });
  assert.ok(waiting.includes("Loading the basket"), "a guest waits for this device");
  for (const page of [html, waiting]) assert.ok(!/0\.00 SAR|0 items|class="badge"/.test(page), "no sum and no number is claimed");
});

test("only what the order would accept is chosen and counted", () => {
  const lines = storedLines({ items: (["sufficient", "insufficient", "out-of-stock", "unknown"] as const).map(availability =>
    item(availability, { availability, quantity: 2 })).concat(item("d", gone)) } as Stored, "en");
  assert.deepEqual(lines.map(payable), [true, false, false, false, false]);
  assert.deepEqual(sums(lines), { count: 2, total: 20000, saving: 5000 });
  assert.equal(pieces(lines), 9, "all of them still lie in the basket, also the one that left the shop");
  // Its options came later, and an answer that nobody here knows yet.
  const [options, strange] = storedLines({ items: ["choose", "something-new"].map(word => item(word, { availability: word as "unknown" })) } as Stored, "en");
  assert.deepEqual([options!.short, payable(options!), strange!.short, payable(strange!)], ["options", false, "unknown", false]);
  for (const lang of ["ar", "en"] as const) assert.equal(new Set((["all", "some", "options", "unknown"] as const).map(short => shortWords(short, lang))).size, 4);
});

test("a store has one name, for a guest and for an account", () => {
  const product = { slug: "a", name: { ar: "كوب", en: "Cup" }, description: { ar: "", en: "" }, category: "home", brand: "b", priceHalalas: 900, originalHalalas: 0, image: "", rating: 0, store: "living" };
  for (const [lang, name] of [["ar", "ركن المفروشات"], ["en", "Living Corner"]] as const) {
    assert.equal(storedLines({ items: [item("a", { storeAr: "living", storeEn: "living" })] } as Stored, lang)[0]!.store, name);
    assert.equal(deviceLines({ a: 1 }, [product], {}, lang)[0]!.store, name);
  }
  const named = { storeAr: "متجر الشاي", storeEn: "Tea shop" };
  for (const [lang, name] of [["ar", "متجر الشاي"], ["en", "Tea shop"]] as const) {
    assert.equal(storedLines({ items: [item("a", named)] } as Stored, lang)[0]!.store, name);
    assert.equal(deviceLines({ a: 1 }, [{ ...product, ...named }], {}, lang)[0]!.store, name);
  }
});

test("a guest's sold-out product costs nothing either", () => {
  const product = { slug: "a", name: { ar: "كوب", en: "Cup" }, description: { ar: "", en: "" }, category: "home", brand: "b", priceHalalas: 900, originalHalalas: 0, image: "", rating: 0, store: "s" };
  const lines = deviceLines({ a: 2, b: 1 }, [{ ...product, soldOut: true }, { ...product, slug: "b", soldOut: false }], {}, "en");
  assert.deepEqual([lines.map(({ short }) => short), sums(lines), pieces(lines)], [["all", null], { count: 1, total: 900, saving: 0 }, 3]);
});

test("something that is no longer for sale costs nothing", () => {
  assert.deepEqual(sums(storedLines({ items: [item("a", { quantity: 3 }), item("d", gone)] } as Stored, "en")), { count: 3, total: 30000, saving: 7500 });
  assert.deepEqual(sums([]), { count: 0, total: 0, saving: 0 });
  const product = { slug: "a", name: { ar: "كوب", en: "Cup" }, description: { ar: "", en: "" }, category: "home", brand: "b", priceHalalas: 900, originalHalalas: 0, image: "", rating: 0, store: "s" };
  assert.deepEqual(sums(deviceLines({ a: 2, other: 5 }, [product], {}, "en")), { count: 2, total: 1800, saving: 0 });
});

test("the answers of the server become the right message", async () => {
  const say = (status: number, body: unknown) => async () => Response.json(body, { status });
  assert.deepEqual(await readStored(say(200, { result: { revision: "0", items: [] } })), { value: { revision: "0", items: [] } });
  // A 200 from somebody else, as from the sign-in page of a hotel, is no basket and no yes.
  for (const body of [{}, null, { result: {} }, { result: null }, { result: { revision: "0" } }, { result: { items: [] } }, { result: { revision: "x", items: [] } }]) {
    assert.deepEqual(await readStored(say(200, body)), { refused: "unavailable" });
    assert.deepEqual(await changeStored("1", { type: "clear" }, say(200, body)), { refused: "unconfirmed" });
    assert.deepEqual(await readListings(["a"], say(200, body)), { refused: "unavailable" });
  }
  assert.deepEqual(await changeStored("1", { type: "clear" }, say(409, { error: "stale", revision: "2" })), { refused: "stale" });
  assert.deepEqual(await changeStored("1", { type: "clear" }, say(400, { error: "invalid" })), { refused: "unavailable" });
  assert.deepEqual(await changeStored("1", { type: "clear" }, async () => { throw TypeError("offline"); }), { refused: "unconfirmed" }, "a lost change may be saved");
  assert.deepEqual(await readStored(async () => { throw TypeError("offline"); }), { refused: "unavailable" });
  let asked = "";
  await readListings(["a", "b"], async address => { asked = address; return Response.json({ result: { listings: [] } }); });
  assert.equal(asked, "/api/shopper/basket/listings?slug=a&slug=b");
  // For whom the page was opened, in every read and write.
  const said: (string | null)[] = [];
  const hear = async (_: string, init?: RequestInit) => { said.push(new Headers(init?.headers).get("x-souqak-account")); return Response.json({ error: "other_account" }, { status: 409 }); };
  for (const answer of [await readStored(hear, "me"), await changeStored("1", { type: "clear" }, hear, "me"), await readListings(["a"], hear, "me")]) assert.deepEqual(answer, { refused: "other_account" });
  await readStored(hear);
  assert.deepEqual(said, ["me", "me", "me", null]);
  assert.deepEqual(await changeStored("1", { type: "clear" }, say(409, { error: "choose_option", field: "a" })), { refused: "choose_option", field: "a" }, "which product it was");
  const all = ["stale", "not_for_sale", "conflict", "used", "denied", "signed_out", "other_account", "choose_option", "unconfirmed", "unavailable", "device", "device_unread"] as const;
  for (const lang of ["ar", "en"] as const) assert.equal(new Set(all.map(code => refusedWords(code, lang))).size, all.length);
});

test("the word beside a number fits it", () => {
  assert.deepEqual([0, 1, 2, 3, 11, 100].map(n => countItems(n, "ar")), ["0 عنصر", "عنصر واحد", "عنصران", "3 عناصر", "11 عنصرًا", "100 عنصر"]);
  assert.deepEqual([1, 1200].map(n => countItems(n, "en")), ["1 item", "1,200 items"]);
});

test("the payment is off when nothing can go on, and says why", () => {
  assert.match(draw("en", stored([item("a", { availability: "out-of-stock" })])), /class="confirm" disabled=""[^>]*aria-describedby="why-next".*Choose at least one product/s);
  assert.match(draw("en", null, { visitor: "closed" }), /class="confirm" disabled=""[^>]*aria-describedby="why-next".*not available here yet/s);
});

test("an option that is named in one language only shows that name in both", () => {
  for (const [optionAr, optionEn, ar, en] of [["أحمر", "Red", "أحمر", "Red"], ["أحمر", "", "أحمر", "أحمر"], ["", "Red", "Red", "Red"], ["", "", null, null], [null, null, null, null]] as const)
    assert.deepEqual((["ar", "en"] as const).map(lang => storedLines({ items: [item("a", { optionId: "v-1", optionAr, optionEn })] } as Stored, lang)[0]!.option), [ar, en]);
});
