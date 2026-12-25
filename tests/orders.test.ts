// The order routes without a database: input, refusals and their HTTP answers. tests/orders.mjs has the rest.
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as reviewRoute } from "../app/api/shopper/checkout/route.ts";
import { GET as attemptRoute } from "../app/api/shopper/checkout/[key]/route.ts";
import { GET as listRoute, POST as placeRoute } from "../app/api/shopper/orders/route.ts";
import { GET as readRoute } from "../app/api/shopper/orders/[id]/route.ts";
import { POST as payRoute } from "../app/api/shopper/orders/[id]/payment/route.ts";
import { createShopperOrders, placeOrder, reviewCheckout, shownOrder } from "../lib/server/checkout-submission.ts";
import { listOrders, listStoreOrders, readStoreOrder, type Order } from "../lib/server/orders.ts";
import { simulatedPaymentOpen } from "../lib/server/simulated-payment.ts";
import type { Member, Person } from "../lib/server/request.ts";

const origin = "http://127.0.0.1:3000";
const key = "11111111-1111-4111-8111-111111111111";
const seen = "a".repeat(64);
const small = "v-00000000-0000-4000-8000-000000000001";
const address = { id: key, revision: "1" };
const input = { delivery: "express", method: "card", address, key, review: seen };
const id = "ord-261223-7k3m9qxt";

/** A person whose database gives this answer, or fails with this error. */
function shopper(answer: unknown, accountId = "person-a") {
  const calls: { sql: string; values: unknown[] }[] = [];
  const person: Person = {
    accountId,
    query: async (sql, values = []) => {
      if (sql.includes("expire_unpaid_orders")) return { rows: [], rowCount: 0 };
      calls.push({ sql, values });
      if (answer instanceof Error) throw answer;
      return { rows: [{ answer }], rowCount: 1 };
    },
    transaction: () => { throw Error("Not used"); },
  };
  return { person, calls, routes: createShopperOrders(async () => person, origin, async () => "simulated"),
    closed: createShopperOrders(async () => person, origin) };
}

function request(body?: unknown, extra: Record<string, string> = {}, method = "POST", path = "") {
  return new Request(`${origin}/api/shopper/orders${path}`, {
    method,
    headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json", ...extra },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
const get = (path = "") => request(undefined, {}, "GET", path);
const said = async (response: Response) => [response.status, await response.json()];

test("each wrong field has its own answer and nothing reaches the database", async () => {
  const { person, calls } = shopper({ outcome: "ok" });
  const errors = async (answer: Promise<unknown>) => (await answer as { errors: unknown }).errors;
  assert.deepEqual(await errors(placeOrder(person, {})),
    { delivery: "required", address: "required", method: "required", key: "required", review: "required" });
  assert.deepEqual(await errors(placeOrder(person, {
    lines: [], delivery: "Express!", coupon: "x".repeat(41), address: { id: "1", revision: "1" },
    billing: { ...address, city: "Riyadh" }, method: "cash", key: "1", review: "x", shipTo: {}, totalMinor: 1,
  })), {
    lines: "invalid", delivery: "invalid", coupon: "too_long", address: "invalid", billing: "invalid",
    method: "invalid", key: "invalid", review: "invalid", shipTo: "not_supported", totalMinor: "not_supported",
  });
  assert.deepEqual(await errors(reviewCheckout(person, { key, review: seen })), { key: "not_supported", review: "not_supported" });
  for (const lines of ["cup", ["cup"], [{ slug: "Cup" }], [{ slug: "cup", optionId: "S" }], [{ optionId: small }],
    [{ slug: "cup", quantity: 9 }], Array(201).fill({ slug: "cup" })])
    assert.deepEqual(await errors(reviewCheckout(person, { lines })), { lines: "invalid" });
  assert.deepEqual(await errors(reviewCheckout(person, { slugs: ["cup"] })), { slugs: "not_supported" }, "a product does not say which size");
  assert.deepEqual(await errors(listOrders(person, { status: "unpaid", page: "0", size: "51", store: "x" })),
    { status: "invalid", page: "invalid", size: "invalid", store: "not_supported" });
  assert.deepEqual(calls, []);
});

test("the database receives only known fields, and the order of the ticks says nothing", async () => {
  const { person, calls } = shopper({ outcome: "ok" });
  await placeOrder(person, { ...input, lines: [{ slug: "b" }, { slug: "a", optionId: small }, { slug: "b", optionId: null }], coupon: " TEN " });
  assert.deepEqual(calls.map(({ values }) => [values[0], values[1], JSON.parse(values[2] as string)]),
    [[key, seen, { lines: [{ slug: "a", optionId: small }, { slug: "b", optionId: null }], delivery: "express", coupon: "TEN", address, method: "card" }]]);
  await reviewCheckout(person, { coupon: "" });
  assert.deepEqual(calls[1]!.values, ["{}"]);
});

test("every outcome has its HTTP answer", async () => {
  // As the database answers it, and as a page gets it: the pages of the stores are closed, and there is no such drawing.
  const order = { id, stores: [{ merchantId: "shop-a", logoFileId: "f-00000000-0000-4000-8000-000000000001",
    lines: [{ line: 1, image: "/design/no-such-drawing.webp" }] }] };
  const shown = { id, stores: [{ merchantId: "shop-a", logo: null, lines: [{ line: 1, image: null }] }] };
  const review = { review: seen };
  for (const [answer, status, body] of [
    [{ outcome: "ok", order }, 200, { result: shown }],
    [{ outcome: "denied" }, 403, { error: "denied" }],
    [{ outcome: "missing", field: "address" }, 404, { error: "missing", field: "address" }],
    [{ outcome: "stale", field: "billing", revision: "2" }, 409, { error: "stale", field: "billing", revision: "2" }],
    [{ outcome: "empty" }, 409, { error: "empty" }],
    [{ outcome: "cannot_order" }, 409, { error: "cannot_order" }],
    [{ outcome: "conflict", order }, 409, { error: "conflict", order: shown }],
    [{ outcome: "open", order }, 409, { error: "open", order: shown }],
    [{ outcome: "changed", review }, 409, { error: "changed", review: { ...review, payment: "simulated" } }],
    [{ outcome: "unavailable" }, 503, { error: "unavailable" }],
    [{ outcome: "constructor" }, 503, { error: "unavailable" }],
    [undefined, 503, { error: "unavailable" }],
  ] as const) {
    const response = await shopper(answer).routes.place(request(input));
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await said(response), [status, body]);
  }
});

test("nobody orders or pays where the payment is closed, and the review says so before", async () => {
  const { closed, calls, routes } = shopper({ outcome: "ok", review: { totalMinor: 5 } });
  assert.deepEqual(await said(await closed.place(request(input))), [503, { error: "payment_closed" }]);
  assert.deepEqual(await said(await closed.pay(request({ result: "succeeded" }), id)), [503, { error: "payment_closed" }]);
  assert.deepEqual(calls, [], "nothing was saved and no stock held");
  assert.deepEqual(await said(await closed.review(request({}))), [200, { result: { totalMinor: 5, payment: null } }]);
  assert.deepEqual(await said(await routes.review(request({}))), [200, { result: { totalMinor: 5, payment: "simulated" } }]);

  const on = { SOUQAK_SIMULATED_PAYMENT: "1" };
  for (const here of ["http://127.0.0.1:3000", "http://localhost", "http://[::1]:3000"])
    assert.equal(simulatedPaymentOpen(here, on), true, here);
  for (const [address, env] of [[origin, {}], [origin, { SOUQAK_SIMULATED_PAYMENT: "true" }],
    [origin, { ...on, SOUQAK_PREVIEW_MODE: "hostinger" }], ["https://www.example.com", on], ["https://localhost", on],
    ["http://localhost.example.com", on], ["http://10.0.0.5:3000", on]] as const)
    assert.equal(simulatedPaymentOpen(address, env), false, address);
});

test("the real addresses take an order where a company or the simulated payment is open", async t => {
  t.mock.method(console, "error", () => {});
  // As the database gives them: a new order says "simulated", whoever takes the payment here.
  const waiting = { id, status: "awaiting_payment", payment: { provider: "simulated" }, stores: [] as Order["stores"] };
  const paid = { ...waiting, status: "new" };
  const { person, calls } = shopper({ outcome: "ok", order: waiting, review: { totalMinor: 5 }, page: { orders: [waiting, paid] } });
  const shared = globalThis as Record<string, unknown>;
  const [database, before] = [{}, { ...process.env }];
  const company = { SOUQAK_PAYMENT: "test", SOUQAK_PAYMENT_URL: "http://127.0.0.1:4010",
    SOUQAK_PAYMENT_KEY: "invented", SOUQAK_PAYMENT_NOTICE_SECRET: "invented" };
  const login = "postgres://invented@127.0.0.1/invented?sslmode=disable";
  const [open, simulated] = [{ ...company, SOUQAK_PAYMENTS_DATABASE_URL: login }, { SOUQAK_SIMULATED_PAYMENT: "1" }];
  const closed = [503, { error: "payment_closed" }];
  const unavailable = [503, { error: "unavailable" }];
  try {
    for (const [name, settings, payer] of [
      ["nothing", {}, null], ["simulated", simulated, "simulated"], ["a company without the payments login", company, null],
      ["a company", open, "test"], ["a company beside the simulated payment", { ...open, ...simulated }, "test"],
      ["a wrong address of the payments login", { ...open, SOUQAK_PAYMENTS_DATABASE_URL: `${login}&host=invented` }, undefined],
    ] as const) {
      for (const setting of Object.keys(process.env)) if (setting.startsWith("SOUQAK_")) delete process.env[setting];
      Object.assign(process.env, { SOUQAK_DATABASE_URL: "invented", SOUQAK_ORIGIN: origin }, settings);
      for (const kept of ["souqakIntegrations", "souqakServerDatabases"]) delete shared[kept];
      shared.souqakDatabase = Promise.resolve(database);
      shared.souqakAccounts = { database, accounts: { origin, who: { person: async () => person } } };
      calls.length = 0;
      const shown = { ...waiting, payment: { provider: payer ?? "simulated" } };

      assert.deepEqual(await said(await placeRoute(request(input))),
        payer ? [200, { result: shown }] : payer === null ? closed : unavailable, name);
      assert.deepEqual(calls.map(({ sql }) => /souqak\.(\w+)/.exec(sql)![1]), payer ? ["place_order"] : [], name);
      assert.deepEqual(await said(await reviewRoute(request({}))),
        payer === undefined ? unavailable : [200, { result: { totalMinor: 5, payment: payer } }], name);
      // The page of the simulated payment says how it ended. Beside a company nobody may.
      const params = Promise.resolve({ id });
      assert.deepEqual(await said(await payRoute(request({ result: "succeeded" }), { params })),
        payer === "simulated" ? [200, { result: waiting }] : payer === undefined ? unavailable : closed, name);
      assert.deepEqual(await said(await readRoute(get(), { params })), [200, { result: shown }], name);
      assert.deepEqual(await said(await attemptRoute(get(), { params: Promise.resolve({ key }) })), [200, { result: shown }], name);
      assert.deepEqual(await said(await listRoute(get())), [200, { result: { orders: [shown, paid] } }], name);
      assert.deepEqual(await shownOrder(waiting as Order), payer === "test" ? shown : waiting, "for a page that reads without the routes");
    }
    // The earlier order that a refusal carries.
    const earlier = createShopperOrders(async () => shopper({ outcome: "open", order: waiting }).person, origin, async () => "test");
    const refusal = [409, { error: "open", order: { ...waiting, payment: { provider: "test" } } }];
    assert.deepEqual(await said(await earlier.place(request(input))), refusal);
    assert.deepEqual(await said(await earlier.review(request({}))), refusal);
  } finally {
    for (const setting of Object.keys(process.env)) if (!(setting in before)) delete process.env[setting];
    Object.assign(process.env, before);
    for (const name of ["souqakIntegrations", "souqakDatabase", "souqakAccounts", "souqakServerDatabases"]) delete shared[name];
  }
});

test("a lost answer is unconfirmed, never a success and never sent again", async t => {
  t.mock.method(console, "error", () => {});
  for (const act of ["place", "pay"] as const) {
    const { routes, calls } = shopper(Object.assign(Error("Lost"), { code: "COMMIT_UNKNOWN" }));
    const response = act === "place" ? routes.place(request(input)) : routes.pay(request({ result: "succeeded" }), id);
    assert.deepEqual(await said(await response), [503, { error: "unconfirmed" }], act);
    assert.equal(calls.length, 1, act);
  }
  assert.deepEqual(await said(await shopper(Error("+966500000000")).routes.place(request(input))), [503, { error: "unavailable" }]);
});

test("a wrong site, nobody signed in and unreadable input stop at the door", async () => {
  const { routes, calls } = shopper({ outcome: "ok" });
  const status = async (response: Promise<Response>) => (await said(await response)).flatMap(x => typeof x === "object" ? x.error : x);
  assert.deepEqual(await status(routes.place(request(input, { origin: "https://example.com" }))), [403, "denied"]);
  assert.deepEqual(await status(routes.place(request(input, { host: "example.com" }))), [403, "denied"]);
  assert.deepEqual(await status(routes.place(request("a=b", { "content-type": "text/plain" }))), [415, "not_json"]);
  assert.deepEqual(await status(routes.place(request("{"))), [400, "not_json"]);
  assert.deepEqual(await status(routes.place(request("x".repeat(65_537)))), [413, "too_large"]);
  assert.deepEqual(await status(routes.place(get())), [405, "method"]);
  const nobody = createShopperOrders(async () => null, origin);
  for (const response of [nobody.place(request(input)), nobody.review(request({})), nobody.pay(request({}), id),
    nobody.list(get()), nobody.read(get(), id), nobody.attempt(get(), key)])
    assert.deepEqual(await status(response), [401, "signed_out"]);
  // Signed out while the body was still arriving.
  let asked = 0;
  const left = createShopperOrders(async () => asked++ ? null : shopper({ outcome: "ok" }).person, origin);
  assert.deepEqual(await status(left.place(request(input))), [401, "signed_out"]);
  assert.deepEqual(calls, []);
});

test("a number that cannot be an order is missing, and a payment needs a clear result", async () => {
  const { routes, calls } = shopper({ outcome: "ok", order: { id, stores: [] } });
  for (const wrong of ["ord-1", "ord-261223-7K3M9QXT", "", "ord-261223-iiiiiiii"])
    for (const response of [routes.read(get(), wrong), routes.pay(request({ result: "succeeded" }), wrong)])
      assert.deepEqual(await said(await response), [404, { error: "missing" }]);
  assert.deepEqual(await said(await routes.attempt(get(), "1")), [404, { error: "missing" }]);
  assert.deepEqual(await said(await routes.pay(request({}), id)), [400, { error: "invalid", fields: { result: "required" } }]);
  assert.deepEqual(await said(await routes.pay(request({ result: "paid" }), id)), [400, { error: "invalid", fields: { result: "invalid" } }]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await said(await routes.read(get(), id)), [200, { result: { id, stores: [] } }]);
});

test("a store's orders need vendor.order.read in that store", async () => {
  const page = { orders: [], total: 0, page: 2, size: 5 };
  const { person, calls } = shopper({ outcome: "ok", page });
  const member = (permissions: string[], store = "shop-a", active = true): Member =>
    ({ ...person, merchantId: "shop-a", memberships: [{ userId: "person-a", merchantId: store, active, permissions }] });
  for (const refused of [member([]), member(["vendor.catalog.read"]), member(["vendor.order.read"], "shop-b"),
    member(["vendor.order.read"], "shop-a", false)]) {
    assert.deepEqual(await listStoreOrders(refused, {}), { ok: false, code: "denied" });
    assert.deepEqual(await readStoreOrder(refused, id), { ok: false, code: "denied" });
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await listStoreOrders(member(["vendor.order.read"]), { status: "new", page: "2", size: "5" }), { ok: true, value: page });
  assert.deepEqual(calls[0]!.values, ["new", 2, 5, null, null]);
  await listStoreOrders(member(["vendor.order.read"]), { stage: "ready_to_ship", product: "cup" });
  assert.deepEqual(calls[1]!.values, [null, 1, 10, "ready_to_ship", "cup"]);
  for (const [field, value] of [["stage", "accepted"], ["stage", ""], ["product", ""], ["product", "x".repeat(201)]] as const)
    assert.deepEqual(await listStoreOrders(member(["vendor.order.read"]), { [field]: value }),
      { ok: false, code: "invalid", errors: { [field]: "invalid" } });
  assert.equal(calls.length, 2);
});

test("without a database every route answers 404", async () => {
  const params = Promise.resolve({ id, key });
  for (const response of [reviewRoute(request({})), attemptRoute(get(), { params }), listRoute(get()),
    placeRoute(request(input)), readRoute(get(), { params }), payRoute(request({}), { params })])
    assert.deepEqual(await said(await response), [404, { error: "missing" }]);
});
