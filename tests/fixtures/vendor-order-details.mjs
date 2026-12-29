import assert from "node:assert/strict";
import { openStoreOrder } from "../../lib/server/orders.ts";
import { good } from "./supplier-orders.mjs";
import { addVendorOrders } from "./vendor-orders.mjs";

/** The orders of vendor-orders.mjs with 15% tax and 7.00 for the delivery, so that no two amounts of `multi` are the same. */
export async function addChargedOrders(app, more) {
  await app.admin("UPDATE souqak.order_settings SET tax_basis_points = 1500");
  await app.admin("UPDATE souqak.delivery_services SET price_minor = 700 WHERE name = 'standard'");
  return addVendorOrders({ ...app, ...more });
}

const line = (number, nameAr, nameEn, option, quantity, unitPriceMinor, amountMinor) =>
  ({ line: number, nameAr, nameEn, optionAr: option?.[0] ?? null, optionEn: option?.[1] ?? null, quantity, unitPriceMinor, amountMinor });

/** What each store may read of `multi`, every field and no other. Worked out by hand: 5 pieces of 1.01 less 20%, the delivery, and 15%
 * of 11.04. */
export const multiOfA = id => ({
  id, number: "#" + id.toUpperCase(), status: "accepted", placedAt: "2026-03-02T21:00:00.000Z", currency: "SAR",
  itemsMinor: 505, discountMinor: 101, shippingMinor: 700, taxMinor: 166, totalMinor: 1270,
  lines: [line(1, "كوب بلوط", "Oak Cup", null, 3, 101, 303), line(2, "مصباح زنك", "Zinc Lamp", ["عريض", "Wide"], 2, 101, 202)],
});

/** The parts that the embedded and the real PostgreSQL both have to pass. */
export async function checkDetails(t, { admin, person, world }) {
  const { now, orders: o, seller, otherSeller, revoke } = world;
  const details = async (id, member = seller, input = {}) => (await good(openStoreOrder(member, input, id, now))).opened;
  const right = (name, given) => admin(given
    ? "UPDATE souqak.memberships SET permissions = permissions || ARRAY[$2::text] WHERE user_id = $1 AND merchant_id = 'shop-a'"
    : "UPDATE souqak.memberships SET permissions = array_remove(permissions, $2::text) WHERE user_id = $1 AND merchant_id = 'shop-a'", [person, name]);

  await t.test("only the app's role may run the function, and PUBLIC may not", async () => {
    // A new role has only what PUBLIC has.
    await admin("CREATE ROLE details_outsider");
    const mayRun = async role => (await admin(
      "SELECT has_function_privilege($1, 'souqak.read_store_order_details(text)', 'EXECUTE') AS may", [role]))[0].may;
    assert.equal(await mayRun("sq_app"), true);
    for (const role of ["details_outsider", "sq_guest", "sq_shopper", "sq_member"]) assert.equal(await mayRun(role), false, role);
  });

  await t.test("a shared order shows each store its own part, with every field named and none about the customer", async () => {
    assert.deepEqual(await details(o.multi), multiOfA(o.multi));
    const other = await details(o.multi, otherSeller);
    assert.deepEqual(Object.keys(other).sort(), Object.keys(multiOfA(o.multi)).sort());
    assert.deepEqual([other.status, other.discountMinor, other.lines.map(({ nameEn }) => nameEn)], ["new", 0, ["Linen Cup"]]);
    assert.equal(other.itemsMinor, other.lines[0].amountMinor);
  });

  await t.test("an order of another store, an unpaid, an unknown and a malformed one are all nothing", async () => {
    for (const id of [o.otherOnly, o.unpaid, "ord-260303-00000000", "ord-1", "", null, undefined, ["a"], { id: o.multi }, o.multi.toUpperCase(),
      o.multi + "' OR '1'='1", o.multi + "\0"]) assert.equal(await details(id), null, String(id));
    assert.equal(await details(o.completed, otherSeller), null);
  });

  await t.test("a right or a store that is gone after the page looked refuses the list and the order", async () => {
    // The member still carries both rights.
    const denied = { ok: false, code: "denied" };
    const direct = async id => (await seller.query("SELECT souqak.read_store_order_details($1) AS answer", [id])).rows[0].answer;
    for (const name of ["vendor.order.read", "vendor.catalog.read"]) {
      await right(name, false);
      assert.deepEqual(await openStoreOrder(seller, {}, o.multi, now), denied, name);
      // The same for an order that is not there: the refusal tells nothing.
      for (const id of [o.multi, o.otherOnly, null]) assert.deepEqual(await direct(id), { outcome: "denied" }, name);
      await right(name, true);
      assert.ok(await details(o.multi));
    }
    await admin("UPDATE souqak.stores SET active = false WHERE id = 'shop-a'");
    assert.deepEqual(await openStoreOrder(seller, {}, o.multi, now), denied, "a closed store");
    await admin("UPDATE souqak.stores SET active = true WHERE id = 'shop-a'");
    await revoke();
    assert.deepEqual(await openStoreOrder(seller, {}, o.multi, now), denied);
  });
}
