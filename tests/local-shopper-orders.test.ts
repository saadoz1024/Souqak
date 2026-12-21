import assert from "node:assert/strict";
import { test } from "node:test";
import { getLocalShopperOrder, listLocalShopperOrders } from "../lib/server/local-shopper-orders.ts";
import { getLocalCheckoutOutcome } from "../lib/server/local-shopper-checkout-outcome.ts";
import { GET as listRoute } from "../app/api/local-shopper/orders/route.ts";
import { GET as detailRoute } from "../app/api/local-shopper/orders/[id]/route.ts";
import { GET as outcomeRoute } from "../app/api/local-shopper/checkout-outcome/[id]/route.ts";
import type {
  LocalShopperDependencies, LocalShopperIdentity, LocalShopperMembership,
  LocalShopperGrant, LocalShopperScope,
} from "../lib/server/local-shopper-contract.ts";

const origin = "http://127.0.0.1:4372";
const ordersPath = "/api/local-shopper/orders";
const outcomePath = "/api/local-shopper/checkout-outcome";
const identity: LocalShopperIdentity = { accountId: "account-a", sessionGeneration: "session-a", expiresAt: 100 };
const membership: LocalShopperMembership = {
  accountId: "account-a", tenantId: "tenant-a", membershipId: "member-a", role: "shopper",
  generation: "membership-a", expiresAt: 100,
};
const own = { accountId: "account-a", tenantId: "tenant-a", source: "fixture" as const };
const order = { ...own, id: "order-a", status: "shipped", internal: "internal-field" };
const entitlements = new Set([
  "orders.list/account/account-a",
  "orders.detail/order/order-a",
  "checkout-outcome.read/checkout-attempt/attempt-a",
]);

function fixture() {
  const state = {
    identity: identity as LocalShopperIdentity | null,
    membership: membership as LocalShopperMembership | null,
    env: { SOUQAK_LOCAL_SHOPPER: "1" } as Record<string, string>,
    now: 10,
    grants: new Set(entitlements),
    revise: (grant: LocalShopperGrant) => grant,
    reads: 0,
  };
  const deps: LocalShopperDependencies = {
    env: state.env,
    now: () => state.now,
    resolveIdentity: () => state.identity,
    resolveMembership: () => state.membership,
    resolveGrant: (_member, scope: LocalShopperScope) => {
      if (!state.grants.has([scope.action, scope.parent.kind, scope.parent.id].join("/"))) return null;
      return state.revise({
        ...scope, ...own, sessionGeneration: "session-a", membershipId: "member-a",
        generation: "membership-a", revision: "grant-a", expiresAt: 100,
      });
    },
  };
  const count = <T>(value: T) => async () => { state.reads++; return value; };
  return { state, deps, count };
}

function request(path: string, headers: HeadersInit = {}, method = "GET") {
  const requestHeaders = new Headers(headers);
  if (!requestHeaders.has("host")) requestHeaders.set("Host", "127.0.0.1:4372");
  return new Request(origin + path, { method, headers: requestHeaders });
}

async function expectJson(response: Response, status: number, body: unknown) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("etag"), null);
  assert.deepEqual(await response.json(), body);
}

test("LS-01 only own order references and authorized empty", async () => {
  const { deps, count } = fixture();
  const req = request(ordersPath);
  await expectJson(await listLocalShopperOrders(req, deps, count([
    order, { ...order, id: "order-b", accountId: "account-b" },
    { ...order, id: "order-c", tenantId: "tenant-b" },
  ])), 200, { orders: [{ id: "order-a" }] });
  await expectJson(await listLocalShopperOrders(req, deps, count([])), 200, { orders: [] });
  await expectJson(await listLocalShopperOrders(req, deps, count(null)), 503, { error: "unavailable" });
});

test("LS-02 detail reveals just the selected order and status", async () => {
  const { deps, count, state } = fixture();
  const req = request(ordersPath + "/order-a");
  await expectJson(await getLocalShopperOrder(req, "order-a", deps, count(order)),
    200, { order: { id: "order-a", status: "shipped" } });
  for (const row of [null, { ...order, id: "order-b" }, { ...order, accountId: "account-b" },
    { ...order, tenantId: "tenant-b" }]) {
    await expectJson(await getLocalShopperOrder(req, "order-a", deps, count(row)), 404, { error: "denied" });
  }
  const reads = state.reads;
  await expectJson(await getLocalShopperOrder(request(ordersPath + "/order-b"), "order-b", deps, count(order)),
    404, { error: "denied" });
  assert.equal(state.reads, reads);
});

test("LS-03 independent action and exact account, tenant, membership and parent grants", async () => {
  const req = request(ordersPath + "/order-a");
  const missing = fixture();
  missing.state.grants.delete("orders.detail/order/order-a");
  await expectJson(await getLocalShopperOrder(req, "order-a", missing.deps, missing.count(order)),
    404, { error: "denied" });
  assert.equal(missing.state.reads, 0);
  for (const change of [
    { accountId: "account-b" }, { tenantId: "tenant-b" }, { membershipId: "member-b" },
    { generation: "membership-b" }, { sessionGeneration: "session-b" }, { expiresAt: 10 },
    { parent: { kind: "order", id: "order-b" } }, { action: "orders.list" },
  ]) {
    const { deps, count, state } = fixture();
    state.revise = (grant) => ({ ...grant, ...change });
    await expectJson(await getLocalShopperOrder(req, "order-a", deps, count(order)), 404, { error: "denied" });
    assert.equal(state.reads, 0);
  }
});

test("LS-04 loss or replacement during the read conceals data before the response", async () => {
  const req = request(ordersPath + "/order-a");
  const changes: ((state: ReturnType<typeof fixture>["state"]) => void)[] = [
    (state) => { state.identity = null; },
    (state) => { state.membership = null; },
    (state) => { state.now = 100; },
    (state) => { state.grants.clear(); },
    (state) => { state.identity = { ...identity, sessionGeneration: "session-b" }; },
    (state) => { state.revise = (grant) => ({ ...grant, revision: "grant-b" }); },
    (state) => {
      state.membership = { ...membership, generation: "membership-b" };
      state.revise = (grant) => ({ ...grant, generation: "membership-b" });
    },
    (state) => { state.env.SOUQAK_LOCAL_SHOPPER = "0"; },
  ];
  for (const change of changes) {
    const { deps, state } = fixture();
    await expectJson(await getLocalShopperOrder(req, "order-a", deps, async () => {
      change(state);
      return order;
    }), 404, { error: "denied" });
  }
});

test("LS-05 opt-in, loopback, method and forwarding", async () => {
  const rejected: HeadersInit[] = [
    { Host: "localhost:4372" }, { Origin: "https://outside.invalid" }, { Forwarded: "for=127.0.0.1" },
    { Via: "proxy" }, { "X-Forwarded-For": "127.0.0.1, 10.0.0.1" },
    { "X-Forwarded-Prefix": "/" }, { "Sec-Fetch-Site": "cross-site" },
    { Referer: origin + "/unrelated" },
  ];
  for (const headers of rejected) {
    const { deps, count, state } = fixture();
    await expectJson(await listLocalShopperOrders(request(ordersPath, headers), deps, count([order])),
      404, { error: "denied" });
    assert.equal(state.reads, 0);
  }
  const { deps, count, state } = fixture();
  await expectJson(await listLocalShopperOrders(request(ordersPath, {}, "POST"), deps, count([order])),
    405, { error: "method-not-allowed" });
  state.env.RENDER = "true";
  await expectJson(await listLocalShopperOrders(request(ordersPath), deps, count([order])),
    404, { error: "denied" });
  assert.equal(state.reads, 0);
});

test("LS-06 malformed selectors, caller authority and malformed protected records", async () => {
  const { deps, count, state } = fixture();
  for (const path of [ordersPath + "?accountId=account-b", ordersPath + "?", ordersPath + "/order-a"]) {
    await expectJson(await listLocalShopperOrders(request(path), deps, count([])), 404, { error: "denied" });
  }
  for (const id of ["", "../order-a", "order%2Fa", "order-a\n", "x".repeat(81)]) {
    await expectJson(await getLocalShopperOrder(request(ordersPath + "/order-a"), id, deps, count(order)),
      404, { error: "denied" });
  }
  assert.equal(state.reads, 0);
  await expectJson(await getLocalShopperOrder(request(ordersPath + "/order-a"), "order-a", deps,
    count({ ...order, status: "guessed" })), 503, { error: "unavailable" });
  await expectJson(await listLocalShopperOrders(request(ordersPath), deps, count([order, order])),
    503, { error: "unavailable" });
});

test("LS-07 checkout uncertain, processing, confirmed and unavailable are explicit", async () => {
  const { deps, count } = fixture();
  const req = request(outcomePath + "/attempt-a");
  const entry = { ...own, id: "attempt-a" };
  const read = (attempt: unknown, confirmation: unknown = null) => getLocalCheckoutOutcome(req, entry.id, deps, {
    readAttempt: count(attempt),
    readConfirmation: async () => confirmation,
  });
  for (const state of ["uncertain", "processing", "unavailable"]) {
    await expectJson(await read({ ...entry, state }), 200, { outcome: state });
  }
  const confirmed = { ...entry, state: "confirmed", orderId: "order-a" };
  const confirmation = { ...own, id: "order-a", attemptId: entry.id, kind: "order-confirmation" };
  for (const record of [null, { ...confirmed, orderId: undefined }, { ...confirmed, orderId: "draft-a" },
    { ...entry, state: "draft" }]) {
    await expectJson(await read(record, confirmation), 200, { outcome: "unavailable" });
  }
  await expectJson(await read(confirmed, confirmation), 200, { outcome: "confirmed" });
  await expectJson(await read({ ...entry, accountId: "account-b" }), 404, { error: "denied" });
});

test("LS-08 actual pinned routes are closed with no-store", async () => {
  const detail = { params: Promise.resolve({ id: "order-a" }) };
  const outcome = { params: Promise.resolve({ id: "attempt-a" }) };
  for (const response of [
    await listRoute(request(ordersPath)),
    await detailRoute(request(ordersPath + "/order-a"), detail),
    await outcomeRoute(request(outcomePath + "/attempt-a"), outcome),
  ]) await expectJson(response, 404, { error: "denied" });
});

test("LS-09 the switch alone closes authorized handlers, and the real routes stay closed", async () => {
  const detail = { params: Promise.resolve({ id: "order-a" }) };
  const outcome = { params: Promise.resolve({ id: "attempt-a" }) };
  const { deps, count, state } = fixture();
  const handlers = () => Promise.all([
    listLocalShopperOrders(request(ordersPath), deps, count([order])),
    getLocalShopperOrder(request(ordersPath + "/order-a"), "order-a", deps, count(order)),
    getLocalCheckoutOutcome(request(outcomePath + "/attempt-a"), "attempt-a", deps, {
      readAttempt: count({ ...own, id: "attempt-a", state: "confirmed", orderId: "order-a" }),
      readConfirmation: count({ ...own, id: "order-a", attemptId: "attempt-a", kind: "order-confirmation" }),
    }),
  ]);
  const expectOpen = async () => {
    const [list, one, checkout] = await handlers();
    await expectJson(list, 200, { orders: [{ id: "order-a" }] });
    await expectJson(one, 200, { order: { id: "order-a", status: "shipped" } });
    await expectJson(checkout, 200, { outcome: "confirmed" });
  };

  await expectOpen();
  const reads = state.reads;
  for (const value of [undefined, "0"]) {
    if (value === undefined) delete state.env.SOUQAK_LOCAL_SHOPPER;
    else state.env.SOUQAK_LOCAL_SHOPPER = value;
    for (const response of await handlers()) await expectJson(response, 404, { error: "denied" });
    assert.equal(state.reads, reads);
  }
  state.env.SOUQAK_LOCAL_SHOPPER = "1";
  await expectOpen();

  const previous = process.env.SOUQAK_LOCAL_SHOPPER;
  try {
    for (const value of [undefined, "0", "1"]) {
      if (value === undefined) delete process.env.SOUQAK_LOCAL_SHOPPER;
      else process.env.SOUQAK_LOCAL_SHOPPER = value;
      for (const response of [
        await listRoute(request(ordersPath)),
        await detailRoute(request(ordersPath + "/order-a"), detail),
        await outcomeRoute(request(outcomePath + "/attempt-a"), outcome),
      ]) await expectJson(response, 404, { error: "denied" });
    }
  } finally {
    if (previous === undefined) delete process.env.SOUQAK_LOCAL_SHOPPER;
    else process.env.SOUQAK_LOCAL_SHOPPER = previous;
  }
});
