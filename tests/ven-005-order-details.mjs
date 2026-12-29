// Run with: node --test tests/ven-005-order-details.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { findStoreOrders, openStoreOrder } from "../lib/server/orders.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { good } from "./fixtures/supplier-orders.mjs";
import { addChargedOrders, checkDetails } from "./fixtures/vendor-order-details.mjs";
import { secrets } from "./fixtures/vendor-orders.mjs";

test("VEN-005 reads one stored vendor order", async t => {
  const app = await embeddedApp(t);
  const world = await addChargedOrders(app);
  const { now, orders: o, seller, snapshot } = world;
  const before = await snapshot();

  await t.test("the details have the number, date, status and total of their row, and their amounts add up", async () => {
    const { orders } = await good(findStoreOrders(seller, { size: "50" }, now));
    assert.equal(orders.length, 10);
    for (const row of orders) {
      const { opened } = await good(openStoreOrder(seller, {}, row.id, now));
      for (const key of ["id", "number", "placedAt", "status", "totalMinor"]) assert.equal(opened[key], row[key], key);
      assert.equal(opened.itemsMinor, opened.lines.reduce((sum, { amountMinor }) => sum + amountMinor, 0));
      assert.equal(opened.totalMinor, opened.itemsMinor - opened.discountMinor + opened.shippingMinor + opened.taxMinor);
    }
  });

  await t.test("the list around an open order is the list without it, also when the order is not in it", async () => {
    for (const input of [{}, { status: "processing", period: "7d", search: "oak" }, { page: "2", size: "3" }, { search: "walnut" }]) {
      const { opened, ...list } = await good(openStoreOrder(seller, input, o.first90, now));
      assert.deepEqual(list, await good(findStoreOrders(seller, input, now)));
      assert.equal(opened.id, o.first90);
    }
  });

  await t.test("nothing of the customer, the payment or the history is in the answer", async () => {
    // The whole answer of the database, the list included, whether an order is open or not.
    for (const found of [await good(findStoreOrders(seller, {}, now)), await good(openStoreOrder(seller, {}, o.multi, now))]) {
      assert.deepEqual(Object.keys(found.orders[1]).sort(), ["id", "lines", "number", "placedAt", "status", "totalMinor"]);
      for (const word of Object.values(secrets)) assert.equal(JSON.stringify(found).includes(word), false, word);
    }
    const { rows: [{ answer }] } = await seller.query("SELECT souqak.read_store_order_details($1) AS answer", [o.multi]);
    const text = JSON.stringify(answer);
    for (const word of [...Object.values(secrets), "shipTo", "delivery", "payment", "apple_pay", "coupon", "steps", "Linen"])
      assert.equal(text.toLowerCase().includes(word.toLowerCase()), false, word);
  });

  await t.test("a right that the person does not have, or a wrong choice, never reaches the database", async () => {
    const query = () => assert.fail("sent to the database");
    for (const name of ["vendor.order.read", "vendor.catalog.read"]) {
      const memberships = seller.memberships.map(one => ({ ...one, permissions: one.permissions.filter(p => p !== name) }));
      assert.deepEqual(await openStoreOrder({ ...seller, memberships, query }, {}, o.multi, now), { ok: false, code: "denied" }, name);
    }
    assert.equal((await openStoreOrder({ ...seller, query }, { period: "14d" }, o.multi, now)).code, "invalid");
  });

  await checkDetails(t, { admin: app.admin, person: app.a.id, world });
  assert.deepEqual(await snapshot(), before, "reading changed no order");
});
