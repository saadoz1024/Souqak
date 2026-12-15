import assert from "node:assert/strict";
import { test } from "node:test";
import { createInventory } from "../lib/server/inventory.ts";

function fixture() {
  const selected = { accountId: "account-a", merchantId: "shop-a", membershipVersion: "version-a" };
  let live: typeof selected | null = selected;
  let version = "version-a";
  let active = true;
  let connected = 0;
  const inventory = createInventory(
    { resolveSelection: () => live },
    async () => { connected++; throw Error("Unexpected lease"); },
    async () => ({ memberships: [{
      userId: "account-a", merchantId: "shop-a", active, permissions: [], membershipVersion: version,
    }] }),
  );
  return { inventory, connected: () => connected, signOut: () => { live = null; },
    changeVersion: () => { version = "version-b"; }, deactivate: () => { active = false; } };
}

test("counts and expected revisions are validated before leasing a connection", async () => {
  const { inventory, connected } = fixture();
  for (const count of ["0", null, undefined, false, [], {}, -1, 1.5, NaN, Infinity, 2 ** 53]) {
    await assert.rejects(inventory.adjust("session", "selection", "product-a", "0", count), /^Error: Invalid$/);
  }
  for (const revision of [0, "", "01", "-1", "1.0", null, "9223372036854775808"]) {
    await assert.rejects(inventory.adjust("session", "selection", "product-a", revision, 0), /^Error: Invalid$/);
  }
  assert.equal(connected(), 0);
});

test("inventory accepts only a stored product ID and uses no caller-supplied scope", async () => {
  const { inventory, connected } = fixture();
  for (const input of ["", "product-a\n", { productId: "product-a", merchantId: "shop-b" }, ["product-a"]]) {
    await assert.rejects(inventory.read("session", "selection", input), /^Error: Invalid$/);
  }
  assert.equal(connected(), 0);
});

test("a missing selection, changed membership version or inactive team member denies before SQL", async () => {
  for (const revoke of ["signOut", "changeVersion", "deactivate"] as const) {
    const { inventory, connected, ...state } = fixture();
    state[revoke]();
    await assert.rejects(inventory.read("session", "selection", "product-a"), /^Error: Denied$/);
    await assert.rejects(inventory.adjust("session", "selection", "product-a", "0", 0), /^Error: Denied$/);
    assert.equal(connected(), 0);
  }
});
