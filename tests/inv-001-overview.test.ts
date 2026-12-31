import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, command } from "../lib/dashboard-server.ts";
import type { DemoHome } from "../lib/demo-contract.ts";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";

const action = { action: "investor.home.read" };
const requiredGrants = [
  "demo.investor.home.read",
  "demo.investor.stores.list",
  "demo.investor.opportunities.list",
  "demo.investor.notifications.list",
];

test("INV-001 demo overview returns the default portfolio counts and charts store records by date", async t => {
  const origin = "http://127.0.0.1:3261";
  const headers = { origin, host: new URL(origin).host };
  const env = process.env;
  process.env = { ...env, SOUQAK_DASHBOARD_ORIGIN: origin };
  delete process.env.SOUQAK_DATABASE_URL;
  delete process.env.SOUQAK_LOCAL_INVESTOR_WATCHLIST;
  t.after(() => { process.env = env; });

  const session = await bootstrap(new Request(origin + "/api/dashboard/session", { method: "POST", headers }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const read = (sessionCookie: string) => command(new Request(origin + "/api/dashboard", {
    method: "POST", headers: { ...headers, cookie: sessionCookie, "content-type": "application/json" },
    body: JSON.stringify(action),
  }));

  const denied = await read("");
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "unavailable" });

  const response = await read(cookie);
  assert.equal(response.status, 200);
  const home: DemoHome = await response.json();
  assert.equal(home.area, "investor");
  assert.equal(home.illustrative, true);
  assert.equal(home.period, "30d");
  assert.deepEqual(home.kpis.map(({ id, value, unit }) => ({ id, value, unit })), [
    { id: "opportunities-new", value: 2, unit: "count" },
    { id: "stores-saved", value: 3, unit: "count" },
    { id: "stores-watching", value: 3, unit: "count" },
    { id: "opportunities-reviewed", value: 1, unit: "count" },
  ]);

  const storeDates = new Set([
    "2026-11-25", "2026-12-01", "2026-12-06", "2026-12-10", "2026-12-12", "2026-12-13",
  ]);
  assert.deepEqual(home.series, Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 14 + index)).toISOString().slice(0, 10);
    return { date, value: Number(storeDates.has(date)) };
  }));
});

test("INV-001 rejects the entire overview when any grant is missing from the selected merchant", () => {
  const { userId, merchantId } = demoMemberships[0];
  const session = { userId, merchantId };
  const selected = { ...session, active: true, permissions: requiredGrants };
  const other = { ...selected, merchantId: "merchant-b" };

  assert.ok(readDemo(session, [selected, other], demoData, action, false));
  for (const missing of requiredGrants) {
    const restricted = { ...selected, permissions: requiredGrants.filter(grant => grant !== missing) };
    assert.equal(readDemo(session, [restricted, other], demoData, action, false), null, missing);
  }
  assert.equal(readDemo({ userId, merchantId: other.merchantId }, [selected, other], demoData, action, false), null);
});
