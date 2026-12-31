import assert from "node:assert/strict";
import { test } from "node:test";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";

const request = { action: "investor.home.read", period: "7d" };
const requiredGrants = [
  "demo.investor.home.read",
  "demo.investor.stores.list",
  "demo.investor.opportunities.list",
  "demo.investor.notifications.list",
];
const { userId, merchantId } = demoMemberships[0];
const session = { userId, merchantId };
const membership = { ...session, active: true, permissions: requiredGrants };

test("Investor home requires every grant on the selected merchant membership", () => {
  const otherMerchant = { ...membership, merchantId: "merchant-b" };
  const home = readDemo(session, [membership], demoData, request, false);
  assert.ok(home && "tabs" in home);
  assert.deepEqual(home.tabs.find(tab => tab.id === "stores")?.items.map(item => [item.id, item.status]), [
    ["store-paper", "saved"], ["store-planters", "watching"], ["store-linen", "saved"],
  ]);

  for (const grant of requiredGrants) {
    const incomplete = { ...membership, permissions: requiredGrants.filter(permission => permission !== grant) };
    assert.equal(readDemo(session, [incomplete, otherMerchant], demoData, request, false), null, grant);
  }
  assert.equal(readDemo({ userId, merchantId: otherMerchant.merchantId }, [membership, otherMerchant],
    demoData, request, false), null);
});
