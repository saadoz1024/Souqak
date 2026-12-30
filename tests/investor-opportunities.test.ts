import assert from "node:assert/strict";
import { test } from "node:test";
import { demoData } from "../lib/demo-data.ts";
import { investorWatchlist } from "../lib/demo-investor.ts";
import { readDemo } from "../lib/demo-policy.ts";

const investor = { userId: "demo-user", merchantId: "merchant-a" };
const home = { action: "investor.home.read", period: "all" };
const membership = {
  ...investor,
  active: true,
  permissions: [
    "demo.investor.home.read",
    "demo.investor.stores.list",
    "demo.investor.opportunities.list",
    "demo.investor.notifications.list",
  ],
};

test("INV-007 requires every home grant in the selected investor membership", () => {
  assert.ok(readDemo(investor, [membership], demoData, home, false));
  for (const withheld of membership.permissions) {
    const selected = { ...membership, permissions: membership.permissions.filter(grant => grant !== withheld) };
    const otherMerchant = { ...membership, merchantId: "merchant-b" };
    const otherInvestor = { ...membership, userId: "other-investor" };
    assert.equal(readDemo(investor, [selected, otherMerchant, otherInvestor], demoData, home, false), null, withheld);
  }
  const foreign = { ...membership, merchantId: "merchant-b" };
  assert.equal(readDemo(foreign, [foreign], demoData, home, false), null);
});

test("INV-007 projects scoped opportunity details and counts without any write action", () => {
  const source = structuredClone(demoData);
  const before = structuredClone(source);
  const read = (command: unknown) => readDemo(investor, [membership], source, command, false, investorWatchlist);
  const result = read(home);
  assert.ok(result && "tabs" in result);
  const opportunities = result.tabs.find(tab => tab.id === "opportunities");
  assert.ok(opportunities);
  const sourceItems = before.tabs.investor.find(tab => tab.id === "opportunities")!.items;
  const expected = sourceItems.filter(item => item.id !== "compare-shelving")
    .map(({ id, status, date, title, detail }) => ({ id, status, date, title, detail }));
  assert.deepEqual(opportunities.items, expected);
  assert.deepEqual(result.kpis.filter(kpi => kpi.tab === "opportunities").map(({ status, value }) => [status, value]),
    [["new", 2], ["reviewed", 1]]);
  for (const action of ["investor.opportunity.review", "investor.opportunity.invest"]) {
    assert.equal(read({ action, id: "compare-paper" }), null);
  }
  assert.deepEqual(read(home), result);
  assert.deepEqual(source, before);
});
