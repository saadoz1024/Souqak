// The vendor's product list (V056) without a browser: how it is drawn, its address and its calls.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { countProducts } from "../lib/count.ts";
import { can, changeOne, listAddress, readAddress, refusalWords, shownStatus, type Refusal } from "../lib/vendor-products.ts";
import { component } from "./fixtures/draw.ts";

const { Products, Notice, StoreChoice } = await component("store/products");
const { Dashboard } = await component("store/dashboard");
const draw = (part: unknown, props: object, ...children: unknown[]) => renderToStaticMarkup(createElement(part as never, props, ...children as never[]));
const arabic = /[\u0600-\u06ff]/;
const none = readAddress(new URLSearchParams());

const product = (id: string, more = {}) => ({ id, number: 100001, slug: id, status: "published", refusal: null, nameAr: "كوب " + id, nameEn: "Cup " + id,
  category: "home", priceMinor: 22000, originalPriceMinor: 22000, currency: "SAR", revision: "3", stock: 5, ...more });
const items = [product("a"), product("b", { status: "draft", priceMinor: 1050 }), product("c", { stock: 0 }), product("d", { stock: null, category: "uncategorized" })];
const list = (more = {}) => ({ items, total: 24, page: 2, size: 10, categories: ["home", "uncategorized"],
  counts: { all: 24, published: 20, waiting: 0, draft: 4, archived: 0, outOfStock: 1 }, ...more });
const page = (lang: "ar" | "en", more = {}) => draw(Products, { lang, store: "test-one", storeName: { ar: "متجر الورد", en: "Rose store" }, open: true, address: { ...none, page: "2" }, list: list(),
  pictures: { a: "/design/a.webp" }, rights: { write: true, publish: true, delete: true }, ...more });

test("both languages show the approved words and only stored values", () => {
  for (const [lang, words] of [
    ["ar", ["المنتجات", "إدارة منتجات متجرك بسهولة", "إضافة منتج", "نفد من المخزون", "غير منشور", "إجمالي المنتجات", "تصفية متقدمة", "اختر الكل", "0 محدد", "حذف", "نشر", "إخفاء", "الإجراءات", "ر.س", "عرض 11 إلى 14 من 24 نتيجة", "السابق", "التالي", "بدون فئة", "الرعاية المنزلية"]],
    ["en", ["Products", "Manage your store&#x27;s products easily", "Add product", "Out of stock", "Not published", "All products", "Advanced filter", "Select all", "0 selected", "Delete", "Publish", "Hide", "Actions", "SAR", "Showing 11 to 14 of 24 results", "Previous", "Next", "No category", "Home care"]],
  ] as const) {
    const html = page(lang);
    for (const word of words) assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.ok(html.includes("<bdi>220</bdi>") && html.includes("<bdi>10.50</bdi>") && html.includes("#100001"));
    assert.doesNotMatch(html, /MISSING-|undefined|SKU|preview|معاينة/);
    assert.equal(html.match(/<img /g)?.length, 1, "no broken picture where there is none");
    if (lang === "en") assert.doesNotMatch(html, arabic);
  }
});

test("without a right its controls and numbers are gone", () => {
  const seen = page("en", { rights: { publish: false, delete: false }, list: list({
    items: items.map(item => ({ ...item, stock: null })), counts: { ...list().counts, outOfStock: null } }) });
  assert.doesNotMatch(seen, /Select|>Delete<\/span>|>Hide<|>Publish<|Out of stock|>Stock<|In stock only/);
  assert.equal(seen.match(/role="switch"[^>]*disabled=""/g)?.length, 4);
  const closed = page("en", { open: false });
  assert.match(closed, /Your store is closed/);
  assert.equal(closed.match(/role="switch"[^>]*disabled=""/g)?.length, 1, "a closed store can still hide");
  assert.match(closed, /<button type="button" aria-describedby="closed-note"[^>]*>(?:(?!<\/button>).)*>Hide</);
  assert.match(closed, /<button type="button" disabled="" aria-describedby="closed-note"[^>]*>(?:(?!<\/button>).)*>Delete</);
  assert.match(closed, /Rose store/);
  assert.match(closed, /ask the Souqak team/);
});

test("empty, nothing found, no access, failed and closed each say so", () => {
  const empty = { list: list({ items: [], total: 0, page: 1 }) };
  assert.match(page("en", { ...empty, address: none }), /Your store has no products yet/);
  assert.match(page("en", { ...empty, address: { ...none, search: "x" } }), /Nothing matches/);
  const said = ["denied", "failed", "closed"].map(kind => draw(Notice, { lang: "en", kind }));
  assert.equal(new Set(said).size, 3);
  assert.match(draw(StoreChoice, { lang: "en", stores: [{ id: "s-1", name: { ar: "أ", en: "One" } }, { id: "s-2", name: { ar: "ب", en: "Two" } }] }), /href="\/vendor\/products\?store=s-2"><bdi>Two</);
});

test("the frame marks the page, links only to real pages and offers to log out", () => {
  const frame = (visitor: string) => draw(Dashboard, { lang: "en", current: "products", header: { products: [], categories: [], visitor, here: "/vendor/products" } }, "content");
  assert.match(frame("in"), /href="\/vendor\/products" aria-current="page"/);
  assert.match(frame("in"), /Log out/);
  assert.doesNotMatch(frame("closed"), /Log out|MISSING-/);
});

test("the address keeps what is known and drops the rest", () => {
  const read = readAddress(new URLSearchParams("search= cup &category=home&status=out&stock=in&page=0&size=11&x=1"));
  assert.deepEqual(read, { search: "cup", category: "home", status: "", stock: "in", page: "1", size: "10" });
  assert.equal(listAddress("s", read, { page: "3" }), "/vendor/products?store=s&search=cup&category=home&stock=in&page=3");
  assert.equal(listAddress("s", { ...read, page: "3" }, { stock: "", size: "20" }), "/vendor/products?store=s&search=cup&category=home&size=20", "a new choice starts at page 1");
  assert.equal(readAddress(new URLSearchParams({ search: "a\u0000b" })).search, "ab");
  assert.equal(readAddress(new URLSearchParams({ search: "a".repeat(199) + "🎁" })).search, "a".repeat(199), "no half emoji");
});

test("status, count words and what may be asked", () => {
  assert.equal(shownStatus({ status: "published", stock: 0 }), "out");
  assert.equal(shownStatus({ status: "archived", stock: 0 }), "archived");
  assert.equal(shownStatus({ status: "draft", stock: null }), "draft");
  assert.deepEqual([1, 2, 3, 11, 100, 103].map(n => countProducts(n, "ar")), ["منتج واحد", "منتجان", "3 منتجات", "11 منتجًا", "100 منتج", "103 منتجات"]);
  assert.equal(countProducts(1, "en"), "1 product");
  assert.equal(can("delete", { status: "published" }), false);
  assert.equal(can("unpublish", { status: "waiting" }), true);
});

test("a change sends the version and every refusal has its own words", async () => {
  let asked: [string, RequestInit] | undefined;
  const one = { id: "a", revision: "7" };
  assert.equal(await changeOne("me", "s", one, "publish", async (...given) => { asked = given; return Response.json({ result: { id: "a", status: "waiting" } }); }), null);
  assert.equal(asked![0], "/api/vendor/products/s/a");
  assert.equal(new Headers(asked![1].headers).get("x-souqak-account"), "me", "it says for whom the page was opened");
  assert.deepEqual(JSON.parse(asked![1].body as string), { action: "publish", revision: "7" });
  const said = (status: number, body: unknown) => changeOne("me", "s", one, "delete", async () => Response.json(body, { status }));
  assert.equal(await said(409, { error: "stale" }), "stale");
  assert.equal(await said(409, { error: "published" }), "stale");
  assert.equal(await said(409, { error: "bought" }), "bought");
  assert.equal(await said(403, { error: "denied" }), "denied");
  assert.equal(await said(401, { error: "signed_out" }), "signed_out");
  assert.equal(await said(409, { error: "other_account" }), "other_account", "not the words for an old list");
  assert.equal(await said(503, { error: "unconfirmed" }), "unconfirmed");
  assert.equal(await said(503, { error: "unavailable" }), "failed");
  assert.equal(await changeOne("me", "s", one, "delete", async () => new Response("<html>", { status: 502 })), "unconfirmed");
  assert.equal(await changeOne("me", "s", one, "delete", async () => { throw TypeError("offline"); }), "unconfirmed");
  assert.equal(await said(502, null), "unconfirmed");
  const all: Refusal[] = ["denied", "missing", "stale", "bought", "unconfirmed", "signed_out", "other_account", "failed"];
  for (const lang of ["ar", "en"] as const) {
    assert.equal(new Set(all.map(refusal => refusalWords(refusal, lang))).size, all.length);
    for (const refusal of all) assert.equal(arabic.test(refusalWords(refusal, lang)), lang === "ar");
  }
});

test("the new status is told only when the server names one that the list knows", async () => {
  const told = async (body: unknown, refusal: Refusal | null = null) => {
    const heard: string[] = [];
    assert.equal(await changeOne("me", "s", { id: "a", revision: "7" }, "unpublish", async () => Response.json(body), status => heard.push(status)), refusal);
    return heard;
  };
  for (const status of ["draft", "waiting", "published", "archived"]) assert.deepEqual(await told({ result: { id: "a", status } }), [status]);
  for (const body of [{ result: { id: "a", status: "sold" } }, { result: { id: "b", status: "draft" } }, { result: { status: "draft" } }, { result: {} }, { result: null }]) assert.deepEqual(await told(body, "unconfirmed"), []);
  // Not our server's answer, as from a sign-in page of a hotel: nobody has said that it is saved.
  for (const answer of [Response.json({}), Response.json(null), new Response("<html>")])
    assert.equal(await changeOne("me", "s", { id: "a", revision: "7" }, "unpublish", async () => answer, () => assert.fail("no status")), "unconfirmed");
});

test("a supplier's list has its own figures, minimum order, SKU and addresses", () => {
  const mine = [product("a", { sku: "AB-1", minimum: 20, low: true }), product("b", { minimum: 1, low: false }), product("c", { stock: 0, minimum: 2, low: false })];
  const counts = { ...list().counts, low: 1, totalStock: 1250 };
  const html = page("en", { base: "/supplier/products", list: list({ items: mine, counts }) });
  for (const word of ["Total stock", "1,250", "Low stock", "Wholesale price", "Minimum order", "20 pieces", "No minimum", "SKU: AB-1", "#100001",
    "Search by name or SKU", 'href="/supplier/products/new?store=test-one"', 'href="/supplier/products/a?store=test-one"', "/supplier/products?store=test-one&amp;page=3"])
    assert.ok(html.includes(word), word);
  assert.match(html, /<span[^>]*>Low<\/span>/);
  assert.doesNotMatch(html, /\/vendor\/products/);
  const blind = page("en", { list: list({ items: mine.map(item => ({ ...item, stock: null, low: null })), counts: { ...counts, outOfStock: null, low: null, totalStock: null } }) });
  assert.doesNotMatch(blind, /Low stock|Total stock|Out of stock|>Low</);
  assert.ok(blind.includes("Wholesale price") && blind.includes("20 pieces"));
  assert.doesNotMatch(page("en"), /Low|Wholesale|Minimum order|SKU/);
  assert.equal(shownStatus({ status: "waiting", stock: 3, low: true }), "waiting");
  assert.equal(readAddress(new URLSearchParams("stock=low")).stock, "", "a vendor's list does not know it");
  assert.equal(readAddress(new URLSearchParams("stock=low"), /^(in|out|low)$/).stock, "low");
});
