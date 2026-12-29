import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { changeSellerOrder, confirmReceived, readSellerOrder } from "../../lib/server/fulfilment.ts";
import { createShopperBasket } from "../../lib/server/shopper-basket.ts";
import { good } from "./supplier-orders.mjs";

const shopA = "shop-a";
const shopB = "shop-b";
const oak = "shop-a-cup";
const foreign = "shop-b-cup";
const marked = "ven-fixture-marked";
const plain = "ven-fixture-plain";
const rights = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship"];
const addressFields = {
  country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh",
  district: null, building: "1", buildingType: "villa", postalCode: "12345",
  phone: "+966500000000", fullAddress: "Example street 1",
};

// In Riyadh it is already March 3, although it is still March 2 in UTC.
const now = Date.parse("2026-03-02T21:30:00Z");
const first = day => day + "T00:00:00+03:00";
const last = day => day + "T23:59:59.999999+03:00";

/** `older`: when to place more new orders of shop-a. Their ids come back in the same order. */
export async function addVendorOrders({ admin, db, auth, a, b, older = [] }) {
  for (const [person, shop] of [[a, shopA], [b, shopB]]) {
    await admin(`UPDATE souqak.memberships SET permissions = permissions || $3::text[]
      WHERE user_id = $1 AND merchant_id = $2`, [person.id, shop, rights]);
  }
  async function member(person, store) {
    const accountId = auth.resolve(person.session).accountId;
    const identity = { personId: accountId, businessId: store };
    const memberships = await admin(`SELECT user_id AS "userId", merchant_id AS "merchantId",
      active, permissions FROM souqak.memberships WHERE user_id = $1`, [accountId]);
    return {
      accountId, merchantId: store, memberships,
      query: (sql, values) => db.query(identity, sql, values),
      transaction: work => db.transaction(identity, work),
    };
  }
  const seller = await member(a, shopA);
  const otherSeller = await member(b, shopB);
  const buyer = { accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) };

  await admin("UPDATE souqak.products SET name_ar=$2, name_en=$3 WHERE id=$1", [oak, "كوب بلوط", "Oak Cup"]);
  await admin("UPDATE souqak.products SET name_ar=$2, name_en=$3 WHERE id=$1", [foreign, "كوب كتان", "Linen Cup"]);
  for (const [id, nameAr, nameEn] of [
    [marked, "لفافة خاصة", "Meter 50%_ Roll"],
    [plain, "لفافة عادية", "Meter 50AX Roll"],
  ]) {
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas,
      rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,true,$3,$4,'وصف','Test item','cat','brand',101,110,4,'store',7)`,
    [id, shopA, nameAr, nameEn]);
    await admin(`INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision)
      VALUES ($1,$2,50,1)`, [id, shopA]);
  }
  await admin("UPDATE inventory.stock SET on_hand=50, revision=revision+1 WHERE product_id=$1", [oak]);

  async function ask(sql, values) {
    return (await buyer.query(sql, values)).rows[0].answer;
  }
  async function ok(sql, values) {
    const answer = await ask(sql, values);
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  }
  const address = { id: randomUUID(), revision: "1" };
  await ok("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer",
    [address.id, JSON.stringify(addressFields)]);
  const choice = JSON.stringify({ delivery: "standard", method: "card", address });
  const basket = createShopperBasket(auth, () => true, db.forAccount());

  async function place(placedAt, slugs, paid = true) {
    const before = await basket.read(a.session);
    assert.deepEqual(before.items.filter(item => item.quantity > 0), [], "previous payment cleared the basket");
    for (const slug of slugs) {
      const { revision } = await basket.read(a.session);
      const selection = await basket.select(a.session, slug);
      assert.ok(selection, slug);
      await basket.write(a.session, revision, { type: "quantity", slug, quantity: 1, selection });
      const selected = (await basket.read(a.session)).items.find(item => item.slug === slug);
      assert.equal(selected?.quantity, 1, slug);
    }
    const { review } = await ok("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice]);
    const { order } = await ok("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), review.review, choice]);
    assert.deepEqual(order.stores.map(part => part.merchantId).sort(),
      slugs.map(slug => slug === foreign ? shopB : shopA).sort());
    if (paid) {
      await ok("SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [order.id]);
    }
    // Both timestamps are copied by checkout. Set exact fixture times after using the real write paths.
    await admin("UPDATE souqak.shopper_orders SET placed_at=$2::timestamptz WHERE id=$1", [order.id, placedAt]);
    await admin("UPDATE souqak.shopper_order_stores SET placed_at=$2::timestamptz WHERE order_id=$1", [order.id, placedAt]);
    return order.id;
  }

  // Before the unpaid order below, which keeps the basket.
  const olderIds = [];
  for (const placedAt of older) olderIds.push(await place(placedAt, [oak]));
  const orders = {
    completed: await place(last("2026-03-03"), [oak]),
    multi: await place(first("2026-03-03"), [oak, foreign]),
    shipped: await place(first("2026-03-02"), [marked]),
    cancelled: await place(first("2026-03-01"), [plain]),
    first7: await place(first("2026-02-25"), [oak]),
    before7: await place(last("2026-02-24"), [oak]),
    first30: await place(first("2026-02-02"), [oak]),
    before30: await place(last("2026-02-01"), [oak]),
    first90: await place(first("2025-12-04"), [oak]),
    before90: await place(last("2025-12-03"), [oak]),
    otherOnly: await place(first("2026-03-02"), [foreign]),
    unpaid: await place("2026-03-03T12:00:00+03:00", [oak], false),
  };
  async function move(id, action, extra = {}) {
    const { revision } = await good(readSellerOrder(seller, "vendor", id));
    return good(changeSellerOrder(seller, "vendor", id, {
      action, revision, key: randomUUID(), ...extra,
    }));
  }
  assert.equal((await move(orders.multi, "accept")).status, "accepted");
  assert.equal((await move(orders.cancelled, "decline", { reason: "Fixture cancellation" })).status, "cancelled");
  for (const id of [orders.shipped, orders.completed]) {
    await move(id, "accept");
    const { status, revision } = await move(id, "ship");
    assert.equal(status, "shipped");
    if (id === orders.completed) {
      const receipt = await good(confirmReceived(buyer, id, { merchantId: shopA, revision }));
      assert.equal(receipt.stores[0].status, "completed");
    }
  }
  const snapshot = () => Promise.all([
    "souqak.shopper_orders", "souqak.shopper_order_stores", "souqak.shopper_order_lines",
    "souqak.shopper_order_payments", "souqak.shopper_order_history", "souqak.parcels",
    "souqak.parcel_lines", "souqak.order_declines", "souqak.fulfilment_actions",
    "inventory.stock", "inventory.basket_stock_holds",
  ].map(table => admin("SELECT to_jsonb(t) AS row FROM " + table + " t ORDER BY to_jsonb(t)::text")));
  const revoke = () => admin(`UPDATE souqak.memberships
    SET permissions=array_remove(permissions,'vendor.order.read') WHERE user_id=$1 AND merchant_id=$2`,
  [a.id, shopA]);
  const stillSignedIn = () => auth.resolve(a.session)?.accountId === a.id;
  return { now, orders, older: olderIds, seller, otherSeller, snapshot, revoke, stillSignedIn };
}
