import assert from "node:assert/strict";
import { test } from "node:test";
import { bootstrap, command } from "../lib/dashboard-server.ts";
import type { DemoHome, DemoPeriod } from "../lib/demo-contract.ts";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";

const origin = "http://127.0.0.1:3242";
const headers = { host: new URL(origin).host, origin };
const action = "investor.home.read";
const required = [
  "demo.investor.home.read",
  "demo.investor.stores.list",
  "demo.investor.opportunities.list",
  "demo.investor.notifications.list",
];

test("Investor Home serves period-scoped notifications and denies the whole response after grant removal", async t => {
  const previousOrigin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  const [membership] = demoMemberships;
  const permissions = membership.permissions;
  t.after(() => {
    membership.permissions = permissions;
    if (previousOrigin === undefined) delete process.env.SOUQAK_DASHBOARD_ORIGIN;
    else process.env.SOUQAK_DASHBOARD_ORIGIN = previousOrigin;
  });
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;

  const session = await bootstrap(new Request(origin + "/api/dashboard/session", { method: "POST", headers }));
  assert.equal(session.status, 204);
  const cookie = session.headers.get("set-cookie")?.split(";")[0] ?? "";
  assert.ok(cookie);

  const read = (period: DemoPeriod) =>
    command(new Request(origin + "/api/dashboard", {
      method: "POST",
      headers: { ...headers, cookie, "content-type": "application/json" },
      body: JSON.stringify({ action, period }),
    }));

  const short = [
    ["notice-paper", "unread"], ["notice-planters", "unread"],
  ];
  const expected = [...short, ["notice-lamps", "read"], ["notice-stamps", "read"]];
  async function notifications(period: DemoPeriod) {
    const response = await read(period);
    assert.equal(response.status, 200);
    const home: DemoHome = await response.json();
    assert.equal(home.period, period);
    const tab = home.tabs.find(tab => tab.id === "notifications");
    assert.ok(tab);
    return tab.items.map(({ id, status }) => [id, status]);
  }

  assert.deepEqual(await notifications("30d"), expected);
  assert.deepEqual(await notifications("7d"), short);

  for (const grant of required) {
    assert.ok(permissions.includes(grant));
    membership.permissions = permissions.filter(permission => permission !== grant);
    const denied = await read("30d");
    assert.equal(denied.status, 404, grant);
    assert.deepEqual(await denied.json(), { error: "unavailable" });
  }

  membership.permissions = permissions;
  assert.deepEqual(await notifications("30d"), expected);
});

test("Investor Home cannot borrow a required grant from another merchant", () => {
  const [membership] = demoMemberships;
  const { userId, merchantId } = membership;

  for (const grant of required) {
    const memberships = [
      { ...membership, permissions: membership.permissions.filter(permission => permission !== grant) },
      { ...membership, merchantId: "merchant-b" },
    ];
    assert.equal(readDemo({ userId, merchantId }, memberships, demoData, { action }, false), null, grant);
  }
});
