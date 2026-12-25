// The shopper's own account without a browser: what it sends, how it reads an answer and its words.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  addressLine, addressName, askedOrders, birthDay, cancelOrder, canCancel, canPay, changeAddress, changeMethod, isExpired, orderTabs, ordersAddress, pageNumbers,
  problemWords, profileChanges, profileDraft, readMethods, rebaseDraft, refused, shownExpiry, type Doing, type Problem,
} from "../lib/my-account.ts";
import type { Order } from "../lib/server/orders.ts";
import type { Profile } from "../lib/server/profile.ts";
import { component } from "./fixtures/draw.ts";

const now = Date.parse("2026-12-25T12:00:00Z");
const profile = { revision: "3", fullName: "Sara", country: "SA", language: "ar", birthDate: "2000-12-31" } as unknown as Profile;
/** A server that gives one answer, and what it was asked. */
function server(status: number, body: unknown) {
  const asked: { path: string; init: RequestInit }[] = [];
  return { asked, send: async (path: string, init: RequestInit = {}) => { asked.push({ path, init }); return Response.json(body, { status }); } };
}

test("the birth date is a real day in the past, and three empty boxes are none", () => {
  assert.equal(birthDay({ year: "٢٠٠٠", month: "2", day: "٢٩" }, now), "2000-02-29");
  assert.equal(birthDay({ year: "", month: "", day: "" }, now), "");
  assert.equal(birthDay({ year: "2001", month: "2", day: "29" }, now), null);
  assert.equal(birthDay({ year: "2030", month: "1", day: "1" }, now), null);
});

test("only what the person changed is sent", () => {
  const draft = profileDraft(profile);
  assert.deepEqual(profileChanges(profile, draft, now), { changes: {} });
  assert.deepEqual(profileChanges(profile, { ...draft, fullName: " Sara A " }, now), { changes: { fullName: "Sara A" } });
  assert.deepEqual(profileChanges(profile, { ...draft, fullName: " " }, now), { errors: { fullName: "required" } });
});

test("after a change elsewhere the typed words stay and the rest is new", () => {
  const typed = { ...profileDraft(profile), fullName: "Sara A" };
  const next = rebaseDraft(profile, typed, { ...profile, fullName: "S.", country: "AE" } as Profile);
  assert.deepEqual([next.fullName, next.country], ["Sara A", "AE"]);
});

test("an unknown state or page opens the first page of all orders", () => {
  assert.deepEqual(askedOrders({ tab: "paid", page: "-1" }), { tab: "all", page: 1 });
  for (const tab of orderTabs) {
    const query = Object.fromEntries(new URL(ordersAddress(tab, 3), "http://x").searchParams);
    assert.deepEqual(askedOrders(query), { tab, page: 3 });
  }
  assert.deepEqual(pageNumbers(5, 9), [1, 0, 4, 5, 6, 0, 9]);
});

test("an order is cancelled before a store confirms, and paid while it is held", () => {
  const order = (status: string) => ({ stores: [{ status }] }) as unknown as Order;
  assert.deepEqual([canCancel(order("new")), canCancel(order("accepted"))], [true, false]);
  const heldUntil = "2026-12-25T12:10:00Z";
  assert.equal(canPay({ status: "awaiting_payment", heldUntil }, now), true);
  assert.equal(canPay({ status: "awaiting_payment", heldUntil }, now + 900_000), false);
  assert.equal(canPay({ status: "new", heldUntil }, now), false);
});

test("every change names the account of the page and the version that was seen", async () => {
  const { asked, send } = server(200, { result: { addresses: [] } });
  assert.deepEqual(await changeAddress("me", { id: "a/1", revision: "7" }, "delete", send), { value: [] });
  assert.equal(asked[0]!.path, "/api/account/addresses/a%2F1");
  assert.equal(new Headers(asked[0]!.init.headers).get("X-Souqak-Account"), "me");
  assert.deepEqual(JSON.parse(String(asked[0]!.init.body)), { action: "delete", revision: "7" });
});

test("a lost answer to a change is never called done, and a refusal says that nothing was saved", async () => {
  const card = { id: "c1", revision: "1" }, lost = async () => { throw new TypeError("offline"); };
  assert.deepEqual(await changeMethod("me", card, "remove", lost), { problem: "unconfirmed" });
  assert.deepEqual(await changeMethod("me", card, "remove", server(200, { result: {} }).send), { problem: "unconfirmed" });
  assert.deepEqual(await changeMethod("me", card, "remove", server(409, { error: "stale" }).send), { problem: "stale" });
  assert.deepEqual(await changeMethod("me", card, "remove", server(400, { error: "odd" }).send), { problem: "failed" });
  assert.deepEqual(await readMethods("me", lost), { problem: "failed" });
  assert.ok(refused(await cancelOrder("me", "o", server(200, { result: { order: null } }).send)));
});

test("no payment company stays null, and a card works until the end of its month in Riyadh", async () => {
  assert.deepEqual(await readMethods("me", server(200, { result: { company: null, methods: [] } }).send), { value: { company: null, methods: [] } });
  assert.equal(shownExpiry("2028-05"), "05/28");
  assert.equal(isExpired("2026-12", Date.parse("2026-12-31T20:59:00Z")), false);
  assert.equal(isExpired("2026-12", Date.parse("2026-12-31T21:00:00Z")), true);
});

test("an address goes by the name the person gave it, and is one line", () => {
  const address = { firstName: "Sara", lastName: "Ali", fullAddress: "Street 1\nGate 2", district: null, city: "Riyadh", postalCode: "12345" };
  assert.deepEqual([addressName({ ...address, label: "Office" }), addressName(address)], ["Office", "Sara Ali"]);
  assert.equal(addressLine(address, "en"), "Street 1, Gate 2, Riyadh 12345");
});

test("every refusal has words in both languages, and an unread state is not called the saved one", () => {
  const problems: Problem[] = ["stale", "missing", "conflict", "used", "full", "invalid", "too_many", "too_late", "state", "signed_out", "other_account", "denied", "unavailable", "unconfirmed", "failed"];
  const doings: Doing[] = ["profile", "phone", "photo", "order", "method", "address", "return", "decision"];
  for (const problem of problems) for (const doing of doings) for (const read of [true, false]) {
    assert.match(problemWords({ problem }, doing, "ar", read), /[\u0600-\u06ff]/);
    assert.match(problemWords({ problem }, doing, "en", read), /^[^\u0600-\u06ff]+\.$/);
  }
  assert.match(problemWords({ problem: "unconfirmed" }, "address", "en"), /what is saved now/);
  assert.match(problemWords({ problem: "unconfirmed" }, "address", "en", false), /do not know/);
  assert.match(problemWords({ problem: "too_late" }, "return", "en"), /time to give this back/);
});

test("an order names its stores and its product in the page's language, or in the one they have", async () => {
  const { MyOrders } = await component("store/my-orders");
  const store = (merchantId: string, nameAr: string, nameEn: string) => ({ merchantId, nameAr, nameEn, status: "accepted", expectedOn: "2026-12-27", lines: [{ slug: "chair", nameAr: "كرسي", nameEn: "" }] });
  const order = {
    id: "ord-1", number: "ORD-1", status: "accepted", placedAt: "2026-12-20T09:00:00Z", totalMinor: 10000, payment: { provider: "simulated", method: "card", status: "succeeded" },
    shipTo: { name: "Sara", phone: "", city: "Riyadh" }, stores: [store("oak", "البلوط", ""), store("fir", "", "Fir"), store("elm", "الدردار", "Elm")],
  };
  const draw = (lang: "ar" | "en") => renderToStaticMarkup(createElement(MyOrders, {
    lang, categories: [], visitor: "in", owner: "me", count: 0, orders: 1, tab: "all", pictures: {}, list: { orders: [order], total: 1, page: 1, size: 5 },
  }));
  assert.match(draw("en"), />البلوط, Fir, Elm</);
  assert.match(draw("en"), />كرسي and 2 others</);
  assert.match(draw("ar"), />البلوط، Fir، الدردار</);
});

/** The page of the addresses with its window open: what stands in for the session, the book and the form. The form says which rule it was given. */
const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
registerHooks({ resolve(specifier, context, next) {
  const from = context.parentURL ?? "";
  if (from.endsWith("/my-addresses.tsx")) {
    if (specifier === "react") return stand('export const useState = () => ["new", () => {}]');
    if (specifier === "./account-frame") return stand("export const AccountFrame = ({ children }) => children");
    if (specifier === "./address-form") return stand('export const AddressDialog = ({ shortAddress }) => "short address: " + shortAddress');
  }
  if (!from.includes("/app/") || !specifier.startsWith(".")) return next(specifier, context);
  if (specifier.endsWith("/account-page")) return stand('export const pageLanguage = async () => "en"; export const openAccount = async () => ({ page: { lang: "en", owner: "a1" }, person: {} })');
  if (specifier.endsWith("/server/addresses")) return stand('export const listAddresses = async () => ({ ok: true, value: { addresses: [] } }); export const shortAddressRequired = () => process.env.SOUQAK_NATIONAL_ADDRESS_REQUIRED === "1"');
  return next(specifier + ".tsx", context);
} });

test("the form of an address asks for the short National Address, and only the server's setting makes it a must", async () => {
  const { default: Page } = await import(new URL("../app/(store)/account/addresses/page.tsx", import.meta.url).href), name = "SOUQAK_NATIONAL_ADDRESS_REQUIRED", before = process.env[name];
  try {
    for (const [set, rule] of [["", "optional"], ["1", "required"]]) {
      process.env[name] = set;
      assert.match(renderToStaticMarkup(await Page()), new RegExp("short address: " + rule), `with "${set}"`);
    }
  } finally { if (before === undefined) delete process.env[name]; else process.env[name] = before; }
});
