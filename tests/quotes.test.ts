// What the server checks before it asks the database. tests/quotes.mjs covers the rest.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changeQuote, createQuotes, listProducts, listQuotes, listTraders, readQuote } from "../lib/server/quotes.ts";
import type { Member } from "../lib/server/request.ts";
import * as supplierOne from "../app/api/supplier/quotes/[store]/[quote]/route.ts";
import * as supplierMinimum from "../app/api/supplier/quotes/[store]/minimums/[product]/route.ts";
import * as supplierProducts from "../app/api/supplier/quotes/[store]/products/route.ts";
import * as supplierAll from "../app/api/supplier/quotes/[store]/route.ts";
import * as supplierTraders from "../app/api/supplier/quotes/[store]/traders/route.ts";
import * as vendorOne from "../app/api/vendor/quotes/[store]/[quote]/route.ts";
import * as vendorProducts from "../app/api/vendor/quotes/[store]/products/[supplier]/route.ts";
import * as vendorAll from "../app/api/vendor/quotes/[store]/route.ts";

const origin = "http://127.0.0.1:3000";
const key = "00000000-0000-4000-8000-000000000001";
const all = ["read", "request", "accept", "decline"].map(name => "vendor.quote." + name)
  .concat(["read", "write", "send", "decline"].map(name => "supplier.quote." + name));
const request = { lines: [{ productId: "cup", quantity: 2 }] };
const offer = {
  lines: [{ productId: "cup", quantity: 2, unitPriceMinor: 150 }], currency: "SAR", shippingMinor: 0,
  validUntil: "2026-12-31", deliveryDaysMin: 5, deliveryDaysMax: 7,
};

function member(permissions = all, answer: unknown = { outcome: "ok", quote: null }) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const who: Member = {
    accountId: "ann", merchantId: "shop-a",
    memberships: [{ userId: "ann", merchantId: "shop-a", active: true, permissions }],
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      if (answer instanceof Error) throw answer;
      return { rows: [{ answer }], rowCount: 1 };
    },
    transaction: () => { throw Error("not used"); },
  };
  return { who, calls };
}
type Answer = { ok: boolean; code?: string; errors?: Record<string, string>; value?: Record<string, unknown> };
const ask = async (side: "vendor" | "supplier", input: object, id: string | null = null) =>
  await changeQuote(member().who, side, id, { key, ...(id && { revision: "1" }), ...input }) as Answer;
/** The content as the database receives it. */
async function stored(side: "vendor" | "supplier", input: object) {
  const { who, calls } = member();
  const answer = await changeQuote(who, side, null, { key, ...input }) as Answer;
  assert.ok(answer.ok, JSON.stringify(answer));
  return JSON.parse(calls[0].values[6] as string);
}

test("each wrong field of a request has its own answer", async () => {
  const wrong = await ask("vendor", {
    action: "send", supplierId: "Mill 1", colour: "red",
    request: {
      wantedBy: "2026-02-30", deliveryAddress: "x".repeat(501), notes: "bell\u0007", discountMinor: 5,
      lines: [
        { productId: "cup", quantity: 0 }, { productId: "cup", quantity: 1 }, { quantity: 1.5 }, "cup",
        { productId: "plate", quantity: 1_000_001, unitPriceMinor: 4 }, { productId: "fork", quantity: 1, optionId: "Red" },
      ],
    },
  });
  assert.deepEqual([wrong.ok, wrong.code], [false, "invalid"]);
  assert.deepEqual(wrong.errors, {
    colour: "not_supported", supplierId: "invalid", discountMinor: "not_supported",
    "lines.0.quantity": "invalid", "lines.1.productId": "duplicate", "lines.2.productId": "required",
    "lines.2.quantity": "invalid", "lines.3": "invalid", "lines.4.unitPriceMinor": "not_supported",
    "lines.4.quantity": "too_large", "lines.5.optionId": "invalid",
    wantedBy: "invalid", deliveryAddress: "too_long", notes: "invalid",
  });
  for (const lines of [undefined, null, []])
    assert.deepEqual((await ask("vendor", { action: "draft", supplierId: "mill", request: { lines } })).errors,
      { lines: "required" });
  const many = Array.from({ length: 101 }, (_, index) => ({ productId: "p" + index, quantity: 1 }));
  assert.deepEqual((await ask("vendor", { action: "send", supplierId: "mill", request: { lines: many } })).errors,
    { lines: "too_many" });
  const sneaky = await changeQuote(member().who, "vendor", null, JSON.parse('{"__proto__":1}')) as Answer;
  assert.ok(Object.hasOwn(sneaky.errors!, "__proto__"));
});

test("sending an offer needs every price and term, a draft may wait with them", async () => {
  const lines = [{ productId: "cup", quantity: 2, unitPriceMinor: 150 }, { productId: "plate", quantity: 1, unitPriceMinor: "" }];
  const missing = await ask("supplier", { action: "send", traderId: "shop-b", offer: { lines } });
  assert.deepEqual(missing.errors, {
    "lines.1.unitPriceMinor": "required", currency: "required", shippingMinor: "required",
    validUntil: "required", deliveryDaysMin: "required", deliveryDaysMax: "required",
  });
  const draft = await stored("supplier", { action: "draft", traderId: "shop-b", offer: { lines, currency: "SAR" } });
  assert.deepEqual(draft.lines.map((line: { totalMinor: number | null }) => line.totalMinor), [300, null]);
  assert.deepEqual([draft.subtotalMinor, draft.totalMinor], [null, null], "a missing price is never counted as zero");

  const wrong = await ask("supplier", { action: "draft", traderId: "shop-b", offer: {
    ...offer, currency: "USD", discountMinor: 301, shippingMinor: -1, deliveryDaysMin: 8, attachmentIds: ["a"],
  } });
  assert.deepEqual(wrong.errors, {
    attachmentIds: "invalid", currency: "invalid", shippingMinor: "invalid",
    deliveryDaysMax: "below_minimum", discountMinor: "above_subtotal",
  });
});

test("totals come from the one calculation and stay whole", async () => {
  const sent = await stored("supplier", { action: "send", traderId: "shop-b", offer: {
    ...offer, discountMinor: 50, shippingMinor: 1000,
    lines: [...offer.lines, { productId: "gift", quantity: 1, unitPriceMinor: 0 }],
  } });
  assert.deepEqual(sent.lines.map((line: { totalMinor: number }) => line.totalMinor), [300, 0]);
  assert.deepEqual([sent.subtotalMinor, sent.discountMinor, sent.shippingMinor, sent.totalMinor], [300, 50, 1000, 1250]);
  const huge = { productId: "cup", quantity: 2, unitPriceMinor: Number.MAX_SAFE_INTEGER };
  assert.deepEqual((await ask("supplier", { action: "send", traderId: "shop-b", offer: { ...offer, lines: [huge] } })).errors,
    { lines: "too_large" });
  assert.deepEqual((await ask("supplier", { action: "send", traderId: "shop-b",
    offer: { ...offer, lines: [{ ...huge, quantity: 1 }], shippingMinor: 1 } })).errors, { shippingMinor: "too_large" });
});

test("a request shows guide totals without storing any", async () => {
  const line = { productId: "cup", quantity: 3, unitPriceMinor: 200, totalMinor: null };
  const quote = { request: { version: 0, lines: [line], totalMinor: null }, offers: [], draft: null };
  const { who, calls } = member(all, { outcome: "ok", quote });
  const answer = await changeQuote(who, "vendor", null, { key, action: "send", supplierId: "mill", request }) as Answer;
  assert.deepEqual(JSON.parse(calls[0].values[6] as string), {
    lines: [{ productId: "cup", quantity: 2, unitPriceMinor: null }], wantedBy: null, deliveryAddress: "", notes: "",
  });
  const shown = (answer.value!.quote as typeof quote).request;
  assert.deepEqual([shown.totalMinor, shown.lines[0].totalMinor], [600, 600]);
  const unpriced = { ...quote, request: { ...quote.request, lines: [line, { ...line, unitPriceMinor: null }] } };
  const partly = await readQuote(member(all, { outcome: "ok", quote: unpriced }).who, "vendor", "q-2026-00001") as Answer;
  assert.equal((partly.value!.quote as typeof quote).request.totalMinor, null);
});

test("each step has its own permission, asked before the database", async () => {
  const steps = [
    ["vendor", "draft", ["vendor.quote.request"], { request }], ["vendor", "send", ["vendor.quote.request"], { request }],
    ["vendor", "delete", ["vendor.quote.request"], {}], ["vendor", "accept", ["vendor.quote.accept"], {}],
    ["vendor", "decline", ["vendor.quote.decline"], {}], ["supplier", "draft", ["supplier.quote.write"], { offer }],
    ["supplier", "send", ["supplier.quote.write", "supplier.quote.send"], { offer }],
    ["supplier", "delete", ["supplier.quote.write"], {}], ["supplier", "decline", ["supplier.quote.decline"], {}],
  ] as const;
  for (const [side, action, needed, content] of steps) {
    const input = { key, revision: "1", action, ...content };
    for (const missing of needed) {
      const { who, calls } = member(all.filter(name => name !== missing));
      assert.equal((await changeQuote(who, side, "q-2026-00001", input) as Answer).code, "denied", `${side} ${action}`);
      assert.equal(calls.length, 0);
    }
    const { who, calls } = member([...needed]);
    assert.equal((await changeQuote(who, side, "q-2026-00001", input)).ok, true, `${side} ${action}`);
    assert.deepEqual(calls[0].values.slice(0, 5), [side, action, "q-2026-00001", "1", key]);
  }
  const nobody = member([]);
  const none = new URLSearchParams();
  const reads = [
    readQuote(nobody.who, "vendor", "q-2026-00001"), readQuote(nobody.who, "supplier", "q-2026-00001"),
    listQuotes(nobody.who, "vendor", none), listQuotes(nobody.who, "supplier", none),
    listProducts(nobody.who, "vendor", "mill", none), listProducts(nobody.who, "supplier", null, none),
    listTraders(nobody.who, none),
  ];
  for (const answer of await Promise.all(reads)) assert.equal((answer as Answer).code, "denied");
  assert.equal(nobody.calls.length, 0);
});

test("a supplier's member who may not read quotes saves without seeing one", async () => {
  const writes = ["supplier.quote.write"], id = "q-2026-00001";
  const line = { productId: "cup", quantity: 2, unitPriceMinor: 150, totalMinor: 300 };
  const quote = { id, status: "requested", revision: "4", request: null, offers: [], draft: { version: 1, lines: [line] } };
  const save = { key, action: "draft", revision: "3", offer };
  // The database answers a repeated click with the quote as well.
  for (const outcome of [{ outcome: "ok", quote }, { outcome: "ok", quote, repeated: true }]) {
    const { who, calls } = member(writes, outcome);
    assert.deepEqual(await changeQuote(who, "supplier", id, save), { ok: true, value: { quote: null } });
    assert.equal(calls.length, 1, "it is saved");
  }
  const started = { key, action: "draft", traderId: "shop-b", offer };
  assert.deepEqual(await changeQuote(member(writes, { outcome: "ok", quote }).who, "supplier", null, started), { ok: true, value: { quote: null } });
  const stale = { outcome: "stale", revision: "4" };
  assert.deepEqual(await changeQuote(member(writes, stale).who, "supplier", id, save), { ok: false, code: "stale" });
  const fields = { "lines.0.productId": "not_found" };
  assert.deepEqual(await changeQuote(member(writes, { outcome: "invalid", fields }).who, "supplier", id, save),
    { ok: false, code: "invalid", errors: fields }, "what they wrote wrong is still named");

  const routes = createQuotes(async () => member(writes, { outcome: "ok", quote }).who, origin);
  const answer = await routes.quote(new Request(`${origin}/x`, { method: "POST", body: JSON.stringify(save),
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" } }), "supplier", "shop-a", id);
  assert.deepEqual([answer.status, await answer.json()], [200, { result: { quote: null } }]);

  const both = [...writes, "supplier.quote.read"];
  assert.deepEqual(await changeQuote(member(both, { outcome: "ok", quote }).who, "supplier", id, save), { ok: true, value: { quote } });
  assert.deepEqual(await changeQuote(member(both, stale).who, "supplier", id, save), { ok: false, code: "stale", revision: "4" });
});

test("a step that a side does not have, a wrong key and stray content are refused", async () => {
  const id = "q-2026-00001";
  for (const [side, action] of [["supplier", "accept"], ["vendor", "constructor"], ["vendor", undefined]] as const)
    assert.equal((await ask(side, { action }, id)).errors?.action, action ? "invalid" : "required");
  assert.equal((await ask("vendor", { action: "accept", supplierId: "mill" })).errors?.action, "invalid", "a new quote");
  assert.deepEqual((await ask("vendor", { action: "accept", key: "1", revision: "0", request }, id)).errors,
    { key: "invalid", revision: "invalid", request: "not_supported" });
  assert.deepEqual((await ask("vendor", { action: "send", supplierId: "mill", offer })).errors,
    { offer: "not_supported", request: "required" });
  assert.equal((await ask("vendor", { action: "accept" }, "Q 1")).code, "missing");
});

test("the answer of the database becomes a clear answer, without its detail", async () => {
  const outcomes = {
    denied: "denied", missing: "missing", stale: "stale", sent: "sent", draft: "draft", closed: "closed",
    no_offer: "no_offer", expired: "expired", partner_inactive: "partner_inactive", key_used: "key_used",
    constructor: "unavailable", surprise: "unavailable",
  };
  const accept = { key, revision: "3", action: "accept" };
  for (const [outcome, code] of Object.entries(outcomes))
    assert.equal((await changeQuote(member(all, { outcome }).who, "vendor", "q-2026-00001", accept) as Answer).code, code);
  const stale = await changeQuote(member(all, { outcome: "stale", revision: "4" }).who, "vendor", "q-2026-00001", accept);
  assert.deepEqual(stale, { ok: false, code: "stale", revision: "4" });
  const refused = { outcome: "invalid", fields: { "lines.0.quantity": "below_minimum" } };
  assert.deepEqual(await changeQuote(member(all, refused).who, "vendor", null, { key, action: "send", supplierId: "mill", request }),
    { ok: false, code: "invalid", errors: refused.fields });
  const secret = Error("Failing row contains (secret)");
  assert.deepEqual(await changeQuote(member(all, secret).who, "vendor", "q-2026-00001", accept), { ok: false, code: "unavailable" });
  const lost = Object.assign(Error("lost"), { code: "COMMIT_UNKNOWN" });
  assert.deepEqual(await changeQuote(member(all, lost).who, "vendor", "q-2026-00001", accept), { ok: false, code: "unconfirmed" });
});

test("list filters are checked and passed on", async () => {
  const { who, calls } = member(all, { outcome: "ok", quotes: [], total: 0, counts: {} });
  const ok = await listQuotes(who, "supplier",
    new URLSearchParams("status=offered,expired&month=2026-12&search= Mill &page=2&size=20")) as Answer;
  assert.deepEqual(ok.value, { quotes: [], total: 0, counts: {}, page: 2, size: 20 });
  assert.deepEqual([calls[0].values[0], JSON.parse(calls[0].values[1] as string)], ["supplier",
    { page: 2, size: 20, status: ["offered", "expired"], month: "2026-12", search: "Mill" }]);
  const wrong = await listQuotes(who, "vendor",
    new URLSearchParams("status=offered,new&month=2026-13&page=0&size=51&sort=id")) as Answer;
  assert.deepEqual(wrong.errors, { sort: "not_supported", status: "invalid", month: "invalid", page: "invalid", size: "invalid" });
  assert.deepEqual((await listTraders(who, new URLSearchParams("category=home")) as Answer).errors, { category: "not_supported" });
  assert.equal(calls.length, 1);
});

test("the routes check origin, person, store and body, in that order", async () => {
  const { who, calls } = member();
  let asked = 0;
  let current: Member | null = who;
  const routes = createQuotes(async () => { asked++; return current; }, origin);
  const call = (method: string, body?: unknown, extra: Record<string, string> = {}, path = "") =>
    new Request(`${origin}/api/vendor/quotes/shop-a${path}`, {
      method, headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
      ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  const input = { key, action: "send", supplierId: "mill", request };
  const status = async (sent: Request, store = "shop-a") => (await routes.quotes(sent, "vendor", store)).status;

  assert.equal(await status(call("DELETE")), 405);
  assert.equal((await routes.traders(call("POST", {}), "shop-a")).headers.get("allow"), "GET");
  assert.equal(await status(call("POST", input, { origin: "http://evil.invalid" })), 403);
  assert.equal(await status(call("GET", undefined, { host: "evil.invalid" })), 403);
  assert.equal(asked, 0);
  assert.equal(await status(call("POST", input), "shop-b"), 403);
  assert.equal(await status(call("POST", input, { "content-type": "text/plain" })), 415);
  for (const body of ["{", "[]", "1"]) assert.equal(await status(call("POST", body)), 400);
  assert.equal(await status(call("POST", "x".repeat(70_000))), 413);
  assert.equal(await status(call("POST", input, {}, "?x=1")), 400);
  assert.equal(calls.length, 0);

  const created = await routes.quotes(call("POST", input), "vendor", "shop-a");
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  assert.deepEqual(await created.json(), { result: { quote: null } });
  assert.equal((await routes.quote(call("POST", { key, action: "accept", revision: "1" }), "vendor", "shop-a", "q-2026-00001")).status, 200);
  const wrong = await routes.quotes(call("POST", { ...input, request: {} }), "vendor", "shop-a");
  assert.equal(wrong.status, 400);
  assert.deepEqual(await wrong.json(), { error: "invalid", fields: { lines: "required" } });
  const stale = createQuotes(async () => member(all, { outcome: "stale", revision: "4" }).who, origin);
  const conflict = await stale.quote(call("POST", { key, action: "accept", revision: "1" }), "vendor", "shop-a", "q-2026-00001");
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: "stale", revision: "4" });

  current = null;
  const signedOut = await routes.quotes(call("GET"), "vendor", "shop-a");
  assert.deepEqual([signedOut.status, await signedOut.json()], [401, { error: "signed_out" }]);
  const broken = createQuotes(async () => { throw Error("secret"); }, origin);
  assert.equal((await broken.quotes(call("GET"), "vendor", "shop-a")).status, 503);
});

test("a sign-out or a lost permission during the upload stops the change", async () => {
  const input = JSON.stringify({ key, action: "send", supplierId: "mill", request });
  for (const [later, status] of [[null, 401], [member([]).who, 403], [{ ...member().who, accountId: "ben" }, 403]] as const) {
    const { who, calls } = member();
    let asked = 0;
    const routes = createQuotes(async () => (asked++ ? later : who), origin);
    const sent = new Request(`${origin}/x`, { method: "POST", body: input,
      headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" } });
    assert.equal((await routes.quotes(sent, "vendor", "shop-a")).status, status);
    assert.equal(calls.length, 0);
  }
});

test("without a database every route is closed", async () => {
  const context = { params: Promise.resolve({ store: "shop-a", quote: "q-2026-00001", supplier: "mill", product: "cup" }) };
  const routes = [supplierOne, supplierMinimum, supplierProducts, supplierAll, supplierTraders, vendorOne, vendorProducts, vendorAll];
  for (const route of routes) {
    for (const [method, handle] of Object.entries(route)) {
      if (typeof handle !== "function") continue;
      const answer = await handle(new Request(origin, { method }), context);
      assert.equal(answer.status, 404, method);
      assert.equal(answer.headers.get("cache-control"), "no-store");
    }
  }
});
