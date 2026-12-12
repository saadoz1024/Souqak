import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, command } from "../lib/dashboard-server.ts";
import type { DemoArea, DemoHome, DemoPeriod, DemoRead, SupplierDirectory } from "../lib/demo-contract.ts";

const origin = "http://127.0.0.1:3226";
process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
const headers = { origin, host: new URL(origin).host };
const areas: DemoArea[] = ["vendor", "supplier", "investor", "factory"];
const periods: DemoPeriod[] = ["7d", "30d", "90d", "all"];
const directory = { action: "vendor.suppliers.read" } as const;
const reads: DemoRead[] = [
  ...areas.map(area => ({ action: `${area}.home.read` } as const)),
  directory,
];

async function start(cookie = "") {
  const response = await bootstrap(new Request(origin + "/api/dashboard/session", {
    method: "POST", headers: { ...headers, cookie },
  }));
  assert.equal(response.status, 204);
  const issued = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(issued);
  return issued;
}

function post(cookie: string, input: unknown) {
  return command(new Request(origin + "/api/dashboard", {
    method: "POST", headers: { ...headers, cookie, "content-type": "application/json" },
    body: JSON.stringify(input),
  }));
}

async function denied(response: Response, status: 403 | 404, label?: string) {
  assert.equal(response.status, status, label);
  assert.equal(response.headers.has("set-cookie"), false);
  assert.deepEqual(await response.json(), { error: "unavailable" });
}

test("each home accepts only its requested period and defaults to 30 days", async () => {
  const cookie = await start();
  for (const area of areas) {
    for (const period of [undefined, ...periods]) {
      const response = await post(cookie, { action: `${area}.home.read`, period });
      assert.equal(response.status, 200);
      const home: DemoHome = await response.json();
      assert.equal(home.area, area);
      assert.equal(home.period, period ?? "30d");
      assert.equal(home.illustrative, true);
    }
  }
});

test("the vendor directory returns only the listed profile fields", async () => {
  const response = await post(await start(), directory);
  assert.equal(response.status, 200);
  const result: SupplierDirectory = await response.json();
  assert.deepEqual(Object.keys(result).sort(), ["illustrative", "items"]);
  assert.equal(result.illustrative, true);
  assert.ok(Array.isArray(result.items) && result.items.length > 0);
  for (const profile of result.items) {
    assert.deepEqual(Object.keys(profile).sort(), [
      "category", "city", "id", "minimumHalalas", "name", "products", "rating",
    ]);
  }
});

test("missing sessions cannot read or silently bootstrap any demo resource", async () => {
  for (const read of reads) await denied(await post("", read), 403);
});

test("expiry blocks pending reads and the old cookie cannot use a replacement fixture", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const old = await start();
  t.mock.timers.tick(4 * 60 * 60 * 1000 - 1);
  assert.equal((await post(old, directory)).status, 200);
  // Advance while the handler awaits the JSON body.
  const pending = post(old, { action: "vendor.home.read" });
  t.mock.timers.tick(1);
  await denied(await pending, 403);
  for (const read of reads) await denied(await post(old, read), 403);
  const fresh = await start(old);
  assert.equal((await post(fresh, directory)).status, 200);
  for (const read of reads) await denied(await post(old, read), 403);
});

test("caller-supplied identity, grants and tabs invalidate otherwise valid reads", async () => {
  const cookie = await start();
  for (const read of reads) {
    for (const field of [
      { role: "vendor" }, { user: "user-b" }, { merchant: "merchant-b" },
      { userId: "user-b" }, { merchantId: "merchant-b" },
      { grant: read.action }, { grants: [read.action] }, { permissions: [read.action] }, { tab: "orders" },
    ]) {
      await denied(await post(cookie, { ...read, ...field }), 404, read.action + " with " + Object.keys(field)[0]);
    }
  }
});

test("unknown actions, writes and invalid periods have no fallback", async () => {
  const cookie = await start();
  for (const input of [
    { action: "unknown.home.read" }, { action: "vendor.home.write" },
    { action: "supplier.suppliers.read" }, { action: "factory.suppliers.read" },
    { action: "investor.suppliers.read" }, { ...directory, period: "30d" },
    { action: "supplier.home.read", period: "weekly" }, { action: "factory.home.read", period: ["7d"] },
    { action: "investor.home.read", period: null }, { action: ["vendor.home.read"] },
  ]) {
    await denied(await post(cookie, input), 404, JSON.stringify(input));
  }
});
