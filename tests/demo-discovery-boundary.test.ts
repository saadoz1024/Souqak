import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, command } from "../lib/dashboard-server.ts";
import type { DemoHome, DemoText } from "../lib/demo-contract.ts";
import type { DiscoveryRead, FactoryDirectory, StoreComparison } from "../lib/demo-discovery-contract.ts";

const origin = "http://127.0.0.1:3227";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const headers = { origin, host: new URL(origin).host };
const factories = { action: "supplier.factories.read" } satisfies DiscoveryRead;
const compare = { action: "investor.compare.read" } satisfies DiscoveryRead;

async function start() {
  const response = await bootstrap(new Request(origin + "/api/dashboard/session", {
    method: "POST", headers,
  }));
  assert.equal(response.status, 204);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function post(cookie: string, input: unknown, status = 200) {
  const response = await command(new Request(origin + "/api/dashboard", {
    method: "POST", headers: { ...headers, cookie, "content-type": "application/json" },
    body: JSON.stringify(input),
  }));
  assert.equal(response.status, status, JSON.stringify(input));
  assert.equal(response.headers.has("set-cookie"), false);
  const body = await response.json();
  if (status !== 200) assert.deepEqual(body, { error: "unavailable" });
  return body;
}

function checkText(value: DemoText) {
  assert.deepEqual(Object.keys(value).sort(), ["ar", "en"]);
  for (const text of [value.ar, value.en]) {
    assert.equal(typeof text, "string");
    assert.doesNotMatch(text, /@|https?:|mailto:|tel:/i);
  }
}

test("supplier discovery returns listed factory profiles without contact details", async () => {
  const result: FactoryDirectory = await post(await start(), factories);
  assert.deepEqual(Object.keys(result).sort(), ["illustrative", "items"]);
  assert.equal(result.illustrative, true);
  assert.ok(result.items.some(item => item.id === "folded-dune"));
  assert.ok(!result.items.some(item => item.id === "felt-comet"));
  for (const item of result.items) {
    assert.deepEqual(Object.keys(item).sort(), [
      "capabilities", "city", "id", "leadDays", "minimumUnits", "name", "products",
    ]);
    [item.name, item.city, ...item.capabilities, ...item.products].forEach(checkText);
    assert.ok(Number.isSafeInteger(item.leadDays) && Number.isSafeInteger(item.minimumUnits));
  }
});

test("comparison returns only aggregates for saved or watched stores across valid periods", async () => {
  const cookie = await start();
  const home: DemoHome = await post(cookie, { action: "investor.home.read", period: "all" });
  const stores = home.tabs.find(tab => tab.id === "stores");
  assert.ok(stores);
  const allowed = new Set(stores.items.filter(row => ["saved", "watching"].includes(row.status)).map(row => row.id));
  for (const period of [undefined, "7d", "30d", "90d", "all"]) {
    const result: StoreComparison = await post(cookie, { ...compare, period });
    assert.deepEqual(Object.keys(result).sort(), ["asOf", "from", "illustrative", "items", "period", "source"]);
    assert.equal(result.illustrative, true);
    assert.equal(result.period, period ?? "30d");
    assert.equal(result.asOf, "2026-12-13");
    assert.equal(result.source, "synthetic-order-samples");
    assert.ok(result.items.length > 0);
    for (const item of result.items) {
      assert.ok(allowed.has(item.id));
      assert.deepEqual(Object.keys(item).sort(), [
        "activeDays", "available", "averageOrderHalalas", "id", "name", "orderCount", "totalHalalas",
      ]);
      checkText(item.name);
      assert.equal(typeof item.available, "boolean");
      const metrics = [item.orderCount, item.totalHalalas, item.averageOrderHalalas, item.activeDays];
      if (!item.available) assert.deepEqual(metrics, [null, null, null, null]);
      else if (item.orderCount === 0) assert.deepEqual(metrics, [0, 0, null, 0]);
      else assert.ok(metrics.every(Number.isSafeInteger));
    }
  }
});

test("missing, unknown and expired sessions cannot discover or renew", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const cookie = await start();
  const unknown = cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0");
  t.mock.timers.tick(4 * 60 * 60 * 1000 - 1);
  for (const read of [factories, compare]) {
    await post("", read, 403);
    await post(unknown, read, 403);
    await post(cookie, read);
  }
  t.mock.timers.tick(1);
  for (const read of [factories, compare]) await post(cookie, read, 403);
});

test("neither read accepts injected authority, store selection or extra parameters", async () => {
  const cookie = await start();
  for (const read of [factories, compare]) {
    for (const extra of [
      { role: "vendor" }, { userId: "user-b" }, { merchantId: "merchant-b" },
      { permissions: [read.action] }, { storeIds: ["store-paper"] }, { listed: false }, { extra: true },
    ]) await post(cookie, { ...read, ...extra }, 404);
  }
  for (const action of ["vendor.factories.read", "supplier.compare.read", "investor.compare.write"]) {
    await post(cookie, { action }, 404);
  }
});

test("factory discovery takes no period and comparison rejects malformed periods", async () => {
  const cookie = await start();
  await post(cookie, { ...factories, period: "30d" }, 404);
  for (const period of [null, 7, "", "7D", "30d ", "14d", ["7d"], { days: 90 }]) {
    await post(cookie, { ...compare, period }, 404);
  }
});
