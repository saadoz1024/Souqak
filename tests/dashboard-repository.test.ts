import assert from "node:assert/strict";
import test from "node:test";
import { readDashboard } from "../lib/server/dashboard-repository.ts";

const request = { action: "vendor.home.read" };
const scope = { accountId: "a", merchantId: "shop", asOf: "2026-12-13" };
const offline = { ...scope, async query(): Promise<never> { throw Error("private"); } };

test("guest and malformed requests never reach SQL", async () => {
  assert.equal(await readDashboard(null, request), null);
  for (const key of ["userId", "accountId", "merchantId", "permissions", "query", "tabs", "asOf", Symbol()])
    assert.equal(await readDashboard(offline, { ...request, [key]: "x" }), null);
  for (const input of [null, [], {}, { action: "vendor.orders.read" }, { ...request, period: "1d" },
    Object.create(request), { get action() { throw Error(); } }])
    assert.equal(await readDashboard(offline, input), null);
});

test("denial differs from unavailable and authorized empty", async () => {
  await assert.rejects(readDashboard(offline, request), { message: "Dashboard unavailable" });
  const denied = { ...scope, query: async () => ({ rows: [] }) };
  assert.equal(await readDashboard(denied, request), null);
  const empty = { ...scope, query: async () => ({ rows: [{ id: null }] }) };
  const home = await readDashboard(empty, request);
  assert.equal(home?.period, "30d");
  assert.equal(home?.series.length, 30);
  assert.deepEqual(home?.kpis.map(card => card.value), [0, 0, 0, 0]);
});
