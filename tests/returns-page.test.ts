// Giving things back, without a browser: the store's page and the shopper's window.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { arrived, askedReturns, askReturn, lineWords, reasons, reasonWords, returnsAddress, returnStates, returnWords, stepReturn, wanted, withdrawReturn } from "../lib/returns.ts";
import { component } from "./fixtures/draw.ts";

const back = { id: "ret-1", revision: "2", lines: [] };
function server(status: number, body: unknown) {
  const asked: { path: string; body: unknown }[] = [];
  return { asked, send: async (path: string, init: RequestInit = {}) => { asked.push({ path, body: JSON.parse(String(init.body ?? "null")) }); return Response.json(body, { status }); } };
}

test("the address of the page keeps the store, the state, the page and one open return", () => {
  const query = (address: string) => askedReturns(Object.fromEntries(new URL(address, "http://x").searchParams));
  assert.deepEqual(query(returnsAddress("oak", { status: "asked", page: 2, open: "ret-1" })), { store: "oak", status: "asked", page: 2, open: "ret-1" });
  assert.deepEqual(askedReturns({ store: ["a", "b"], status: "lost", page: "0" }), { store: "", status: null, page: 1, open: "" });
});

test("what arrived may be less than what was asked back, never more", () => {
  const lines = [{ line: 1, quantity: 2 }];
  assert.deepEqual(arrived(lines, { 1: { good: "١", damaged: "0" } }), [{ line: 1, good: 1, damaged: 0 }]);
  assert.equal(arrived(lines, { 1: { good: "2", damaged: "1" } }), null);
  assert.equal(arrived(lines, { 1: { good: "", damaged: "1" } }), null);
  assert.equal(arrived(lines, {}), null);
});

test("a shopper asks for at least one piece and no more than what is left", () => {
  const lines = [{ line: 1, left: 2 }, { line: 2, left: 1 }];
  assert.deepEqual(wanted(lines, { 1: "2" }), [{ line: 1, quantity: 2 }]);
  assert.equal(wanted(lines, { 1: "3" }), null);
  assert.equal(wanted(lines, { 1: "1", 2: "x" }), null);
  assert.equal(wanted(lines, {}), null);
});

test("each step names the version that was seen, and a lost answer is not called done", async () => {
  const { asked, send } = server(200, { result: back });
  assert.deepEqual(await stepReturn("me", "oak", back, { action: "refuse", reason: "Worn" }, send), { value: back });
  assert.deepEqual(asked[0], { path: "/api/vendor/returns/oak/ret-1", body: { action: "refuse", reason: "Worn", revision: "2" } });
  await askReturn("me", "ord-1", { key: "k", merchantId: "oak", lines: [{ line: 1, quantity: 1 }], reason: "other", words: "  " }, send);
  assert.deepEqual(asked[1]!.body, { key: "k", merchantId: "oak", lines: [{ line: 1, quantity: 1 }], reason: "other", words: null });
  await withdrawReturn("me", back, send);
  assert.deepEqual(asked[2], { path: "/api/shopper/returns/ret-1", body: { revision: "2" } });
  assert.deepEqual(await withdrawReturn("me", back, async () => { throw new TypeError("offline"); }), { problem: "unconfirmed" });
  assert.deepEqual(await withdrawReturn("me", back, server(409, { error: "state" }).send), { problem: "state" });
});

test("every state and reason has words in both languages", () => {
  for (const [ar, en] of [...returnStates.map(name => returnWords[name].words), ...reasons.map(name => reasonWords[name])]) {
    assert.match(ar, /^[\u0600-\u06ff\s]+$/);
    assert.match(en, /^[A-Za-z ]+$/);
  }
});

const goods = { line: 1, quantity: 2, bought: 2, good: null, damaged: null, nameAr: "كرسي", nameEn: "Chair", optionAr: "أسود", optionEn: "Black" };
/** One language is enough for a name. The one that nobody wrote comes as "". */
const arabicOnly = { ...goods, nameEn: "", optionEn: "" }, englishOnly = { ...goods, nameAr: "", optionAr: "" };

test("a product and an option are shown in the page's language, or in the one they have", () => {
  assert.equal(lineWords(goods, "ar"), "كرسي، أسود × 2");
  assert.equal(lineWords(goods, "en"), "Chair, Black × 2");
  assert.equal(lineWords(arabicOnly, "en"), "كرسي, أسود × 2");
  assert.equal(lineWords(englishOnly, "ar"), "Chair، Black × 2");
  // Each of the two by itself.
  assert.equal(lineWords({ ...goods, nameEn: "" }, "en"), "كرسي, Black × 2");
  assert.equal(lineWords({ ...goods, optionEn: "" }, "en"), "Chair, أسود × 2");
  assert.equal(lineWords({ ...goods, optionAr: null, optionEn: null }, "en"), "Chair × 2");
});

test("the shopper's form names every line and its store, and tells two colours of one product apart", async () => {
  // The form opens after a press, so the list behind it gets a stand-in that has it open.
  registerHooks({ resolve: (specifier, context, next) => specifier === "./own-list" && context.parentURL?.endsWith("/my-return.tsx")
    ? { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent("export const useOwnList = () => globalThis.ownList;") } : next(specifier, context) });
  const { MyReturns } = await component("store/my-return");
  const draw = (lang: "ar" | "en", line: typeof goods, store: { nameAr: string; nameEn: string }) => {
    const lines = [line, { ...line, line: 2, optionAr: line.optionAr && "أبيض", optionEn: line.optionEn && "White" }];
    const part = { merchantId: "oak", returnUntil: null, canReturn: true, lines: lines.map(({ line, bought }) => ({ line, bought, left: bought })), returns: [] };
    Object.assign(globalThis, { ownList: { list: [part], asked: { kind: "ask", part }, note: null, busy: null, gone: null } });
    const stores = [{ merchantId: "oak", status: "completed", lines, ...store }, { merchantId: "fir", status: "new", lines: [], nameAr: "التنوب", nameEn: "Fir" }];
    const html = renderToStaticMarkup(createElement(MyReturns, { lang, owner: "me", order: { id: "ord-1", stores }, lost() {} }));
    return { store: html.match(/<h3><bdi>([^<]*)</)?.[1], lines: [...html.matchAll(/<label[^>]*><span><bdi>([^<]*)</g)].map(([, name]) => name) };
  };
  assert.deepEqual(draw("en", arabicOnly, { nameAr: "البلوط", nameEn: "" }), { store: "البلوط", lines: ["كرسي, أسود", "كرسي, أبيض"] });
  assert.deepEqual(draw("ar", englishOnly, { nameAr: "", nameEn: "Oak" }), { store: "Oak", lines: ["Chair، Black", "Chair، White"] });
  assert.deepEqual(draw("ar", goods, { nameAr: "البلوط", nameEn: "Oak" }), { store: "البلوط", lines: ["كرسي، أسود", "كرسي، أبيض"] });
});

test("/vendor/returns opens with its tab, the name of the store and what was asked back, and shows what the door says instead", async () => {
  const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
  registerHooks({ resolve(specifier, context, next) {
    if (!context.parentURL?.includes("/app/")) return next(specifier, context);
    if (specifier === "../open-page") return stand("export const locale = async () => globalThis.lang, openVendorPage = async () => globalThis.door;");
    if (specifier.endsWith("/lib/server/returns")) return stand("export const listStoreReturns = async () => globalThis.listed, readStoreReturn = listStoreReturns;");
    for (const end of [".tsx", ".ts"]) try { return next(specifier + end, context); } catch { /* the other ending */ }
    return next(specifier, context);
  } });
  const { default: ReturnsPage, generateMetadata } = await import(new URL("../app/(store)/vendor/returns/page.tsx", import.meta.url).href);
  const asked = { ...back, orderId: "ord-1", number: "ORD-1", status: "asked", reason: "damaged", words: null, refusalReason: null, askedAt: "2026-12-20T09:00:00Z",
    decidedAt: null, receivedAt: null, refundMinor: null, lines: [arabicOnly], pictures: [] };
  const open = async (lang: "ar" | "en", name: { ar: string; en: string }) => {
    Object.assign(globalThis, { lang, listed: { ok: true, value: { page: 1, size: 20, total: 1, counts: { asked: 1 }, returns: [asked] } },
      door: { lang, member: { accountId: "me" }, business: { id: "oak", name, active: true, permissions: [] }, frame: (content: unknown) => content } });
    const html = renderToStaticMarkup(await ReturnsPage({ searchParams: Promise.resolve({ store: "oak" }) }));
    return [(await generateMetadata()).title, html.match(/<h1[^>]*>([^<]*)</)?.[1], html.match(/<\/h1><p[^>]*><bdi>([^<]*)</)?.[1], html.includes("كرسي")];
  };
  assert.deepEqual(await open("en", { ar: "البلوط", en: "Oak" }), ["Souqak | Returns", "Returns", "Oak", true]);
  assert.deepEqual(await open("ar", { ar: "البلوط", en: "Oak" }), ["سوقك | المرتجعات", "المرتجعات", "البلوط", true]);
  assert.deepEqual(await open("en", { ar: "البلوط", en: "" }), ["Souqak | Returns", "Returns", "البلوط", true]);
  Object.assign(globalThis, { door: { page: "Choose a store" } });
  assert.equal(await ReturnsPage({ searchParams: Promise.resolve({}) }), "Choose a store");
});
