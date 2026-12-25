// The customers of a store (V013 to V015) without a browser: the address, the calls, the words and what is drawn.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { exportCustomers, listAddress, month, orderWord, readAddress, readCustomer, refusal, refusalWords, setBlock, stateOf, type Refusal } from "../lib/customers.ts";
import type { Customer, CustomerDetail, CustomerList } from "../lib/server/customers.ts";
import { component } from "./fixtures/draw.ts";

const arabic = /[\u0600-\u06ff]/;
const id = "0c0de000-0000-4000-8000-000000000001", other = "0c0de000-0000-4000-8000-000000000002";
const one: Customer = { id, name: "سارة", city: "الرياض", since: "2026-08-31T22:00:00.000Z", lastOrderAt: "2026-12-20T09:00:00.000Z", orders: 24, spentMinor: 123_450, state: "active", blocked: false };
const detail: CustomerDetail = { ...one, currency: "SAR", blockReason: null, revision: "7", phone: "hidden", email: "hidden", picture: "hidden", orderTotal: 24, page: 1, size: 10,
  orderList: [{ id: "o-1", number: "#ORD-261220-0000001A", status: "completed", placedAt: "2026-12-20T09:00:00.000Z", totalMinor: 9_900 }, { id: "o-2", number: "#ORD-261201-00000019", status: "accepted", placedAt: "2026-12-01T09:00:00.000Z", totalMinor: 5_000 }] };
const list: CustomerList = { page: 1, size: 10, currency: "SAR", total: 2, counts: { all: 2, active: 1, inactive: 0, blocked: 1 }, figures: { all: 9, active: 8, newThisMonth: 3, ordersPerCustomer: 2.44 },
  cities: ["الرياض", "جدة"], items: [one, { ...one, id: other, name: "Omar", state: "inactive", blocked: true }] };
const address = readAddress(new URLSearchParams());

/** A server that gives one answer and remembers what it was asked. */
function server(body: unknown, status = 200) {
  const asked: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  return { asked, send: async (url: string, init: RequestInit) => {
    asked.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : null });
    return typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status });
  } };
}
const broken = async () => { throw new TypeError("no network"); };

test("the address keeps what is chosen, and drops what is not one of ours", () => {
  const read = readAddress(new URLSearchParams("search=%20Sara%00%20&city=الرياض&state=blocked&page=3&size=20"), id);
  assert.deepEqual(read, { search: "Sara", city: "الرياض", state: "blocked", page: "3", size: "20", customer: id });
  assert.deepEqual(readAddress(new URLSearchParams("state=gone&page=0&size=7"), "../x"), { search: "", city: "", state: "", page: "1", size: "10", customer: "" });
  assert.equal(listAddress("s", read, { page: "3" }), `/vendor/customers/${id}?` + new URLSearchParams({ store: "s", search: "Sara", city: "الرياض", state: "blocked", page: "3", size: "20" }));
  assert.equal(listAddress("s", read, { customer: "", search: "", city: "", state: "active", size: "10" }), "/vendor/customers?store=s&state=active");
});
test("a customer is read, blocked and unblocked in the name of the account", async () => {
  const read = server({ result: detail }), block = server({ result: { id, blocked: true, revision: "8" } }), free = server({ result: { id, blocked: false, revision: "9" } });
  assert.deepEqual(await readCustomer("me", "s", id, 2, "50", read.send), detail);
  assert.deepEqual(await setBlock("me", "s", id, { action: "block", reason: "Fraud", revision: "7" }, block.send), { id, blocked: true, revision: "8" });
  assert.deepEqual(await setBlock("me", "s", id, { action: "unblock", revision: "8" }, free.send), { id, blocked: false, revision: "9" });
  assert.equal(read.asked[0]!.url, `/api/vendor/customers/s/${id}?page=2&size=50`);
  assert.deepEqual([read, block, free].map(({ asked }) => asked[0]!.method), ["GET", "POST", "POST"]);
  assert.deepEqual([block, free].map(({ asked }) => asked[0]!.body), [{ action: "block", reason: "Fraud", revision: "7" }, { action: "unblock", revision: "8" }]);
  for (const { asked } of [read, block, free]) assert.ok(Object.values(asked[0]!.headers).includes("me"));
});
test("the file is asked for with what the list shows", async () => {
  const file = { filename: "customers.csv", csv: "a", rows: 1, limited: false }, { asked, send } = server({ result: file });
  assert.deepEqual(await exportCustomers("me", "s", "ar", { search: "Sara", city: "", state: "active" }, send), file);
  assert.deepEqual([asked[0]!.url, asked[0]!.body], ["/api/vendor/customers/s/export", { language: "ar", search: "Sara", state: "active" }]);
});
test("a lost answer to a block is not called a failure, and only a fitting answer counts", async () => {
  const block = (send: Parameters<typeof setBlock>[4]) => setBlock("me", "s", id, { action: "block", reason: "x", revision: "7" }, send);
  assert.equal(await block(broken), "unconfirmed");
  assert.equal(await block(server("<html>", 502).send), "unconfirmed");
  assert.equal(await block(server({ result: { id: other, blocked: true, revision: "8" } }).send), "unconfirmed");
  assert.equal(await block(server({ error: "stale" }, 409).send), "stale");
  assert.equal(await readCustomer("me", "s", id, 1, "10", broken), "failed");
  assert.equal(refusal("customers_closed"), "closed");
  assert.equal(refusal("something new"), "failed");
});
test("every refusal is said in both languages", () => {
  const all: Refusal[] = ["denied", "missing", "stale", "invalid", "unconfirmed", "signed_out", "other_account", "closed", "failed"];
  for (const code of all) { assert.match(refusalWords(code, "ar"), arabic); assert.doesNotMatch(refusalWords(code, "en"), arabic); }
  assert.equal(new Set(all.map(code => refusalWords(code, "en"))).size, all.length);
});
test("months are those of Riyadh, blocked goes before active, and an unknown order state is not guessed", () => {
  assert.deepEqual([month(one.since, "ar"), month(one.since, "en")], ["سبتمبر 2026", "September 2026"]);
  assert.deepEqual([stateOf(one), stateOf({ state: "active", blocked: true })], ["active", "blocked"]);
  assert.deepEqual([orderWord("accepted", "ar"), orderWord("odd", "en")], ["قيد التنفيذ", "Unknown status"]);
});

const { Customers, CustomersNotice } = await component("store/customers");
const { CustomerDrawer } = await component("store/customer");
const draw = (lang: string, more = {}) => renderToStaticMarkup(createElement(Customers, { lang, owner: "me", store: "s", storeName: { ar: "متجر الورد", en: "Rose store" }, address, list, customer: null, problem: null,
  rights: { block: true, export: true }, ...more }));
const open = (lang: string, more = {}, block = true) => renderToStaticMarkup(createElement(CustomerDrawer, { lang, owner: "me", store: "s", first: { ...detail, ...more }, block, here: "/vendor/customers?store=s", close() {}, took() {}, other() {} }));

test("the list shows the drawn words and only the figures of the server", () => {
  const ar = draw("ar"), en = draw("en");
  for (const page of [ar, en]) assert.doesNotMatch(page, /MISSING-|undefined|NaN/);
  for (const words of ["العملاء", "إدارة ومتابعة عملائك", "متوسط عدد الطلبات", "عملاء جدد (هذا الشهر)", "عملاء نشطين", "إجمالي العملاء", "تصدير", "آخر طلب", "محظور"]) assert.ok(ar.includes(words), words);
  for (const words of ["Manage and follow your customers", "Average orders", "<bdi>2.4</bdi>", "Total spent", "1,234.50 SAR", "20 December 2026", "(2)", "Blocked", `id="open-${id}"`]) assert.ok(en.includes(words), words);
  assert.ok(!draw("en", { rights: { block: true, export: false } }).includes("Export"));
});
test("without a customer there is no average, and an empty list says why", () => {
  const none = { ...list, total: 0, items: [], counts: { all: 0, active: 0, inactive: 0, blocked: 0 }, figures: { all: 0, active: 0, newThisMonth: 0, ordersPerCustomer: null } };
  assert.match(draw("en", { list: none }), /—<\/span><span class="spoken">No customers yet<.*No customers yet\. A customer appears here/s);
  assert.match(draw("en", { list: none, address: { ...address, city: "Abha" } }), /<option value="Abha" selected="">Abha<\/option>.*No customer matches.*Show all customers/s);
});
test("every tab has an address of its own, and the chosen one is marked", () => {
  const page = draw("en", { address: { ...address, state: "blocked", search: "Sara" } });
  assert.match(page, /<a href="\/vendor\/customers\?store=s&amp;search=Sara&amp;state=blocked" aria-current="true">/);
  assert.equal(page.match(/aria-current="true"/g)?.length, 1);
});
test("a customer who is not there is named as such, and a closed list has a way on", () => {
  assert.ok(draw("ar", { problem: "missing" }).includes("لم نجد هذا العميل في متجرك."));
  const closed = renderToStaticMarkup(createElement(CustomersNotice, { lang: "en", words: refusalWords("closed", "en") }));
  assert.match(closed, /not available here yet.*href="\/"/s);
});
test("the drawer shows the customer, the newest orders and a way to all of them", () => {
  const ar = open("ar"), en = open("en");
  for (const page of [ar, en]) assert.doesNotMatch(page, /MISSING-|undefined|NaN|hidden<|1042<\/a>/);
  for (const words of ["تفاصيل العميل", "عميل نشط", "منذ سبتمبر 2026", "عدد الطلبات", "إجمالي الإنفاق", "عرض كل الطلبات", "مكتمل", "قيد التنفيذ", "حظر العميل"]) assert.ok(ar.includes(words), words);
  for (const words of ["Orders (<bdi>24</bdi>)", "<bdi>#ORD-261220-0000001A</bdi>", "99 SAR", "View all orders", "Block customer"]) assert.ok(en.includes(words), words);
  assert.ok(!open("en", { orderTotal: 2 }).includes("View all orders"));
});
test("a blocked customer shows the reason and the way back, and without the right there is no button", () => {
  const blocked = open("en", { blocked: true, blockReason: "Fraud" });
  assert.match(blocked, /Blocked customer.*Reason for blocking.*Fraud.*Unblock customer/s);
  const reader = open("en", {}, false);
  assert.ok(!reader.slice(0, reader.indexOf("block-title")).includes("Block customer"));
});
test("the question before a block says what follows, wants a reason and has a safe way out", () => {
  const page = open("en");
  assert.match(page, /Block this customer\?.*no longer be able to place new orders.*<label for="block-why">Reason<\/label><textarea[^>]*maxLength="500".*data-safe="true">Cancel</s);
});
