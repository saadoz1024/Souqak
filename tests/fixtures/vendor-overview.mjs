// Invented stored orders and products of one store, for the vendor overview (VEN-003).
// Give it what openTestPeople() answers, on the embedded or on the native database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { payOrder, placeOrder, reviewCheckout } from "../../lib/server/checkout-submission.ts";
import { changeSellerOrder, confirmReceived, readSellerOrder } from "../../lib/server/fulfilment.ts";
import { changeBasket, readBasket } from "../../lib/server/shopper-basket.ts";
import { privateActions } from "../../lib/membership.ts";

export const overviewStore = "overview-shop";
const otherStore = "overview-other";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

const products = [
  { id: "overview-mug", store: overviewStore, published: true },
  { id: "overview-tray", store: overviewStore, published: true },
  { id: "overview-draft", store: overviewStore },
  { id: "overview-archived", store: overviewStore, archived: true },
  { id: "overview-other-lamp", store: otherStore, published: true },
  { id: "overview-other-vase", store: otherStore, published: true },
  { id: "overview-other-rug", store: otherStore, published: true },
];

const mug = "overview-mug";
const tray = "overview-tray";
const lamp = "overview-other-lamp";

// `ago` is whole Riyadh days before today and `time` is Riyadh time. Without them the order keeps its real time.
const plan = [
  { name: "new", slugs: [mug] },
  // Shared with the other store, whose own part is completed.
  { name: "accepted", slugs: [mug, lamp], steps: { [overviewStore]: "accepted", [otherStore]: "completed" }, ago: 1, time: "12:00" },
  // 22:30 UTC of the day before, so a chart by UTC days puts it on the wrong day.
  { name: "shipped", slugs: [tray], steps: { [overviewStore]: "shipped" }, ago: 4, time: "01:30" },
  { name: "completed", slugs: [mug], steps: { [overviewStore]: "completed" }, ago: 4, time: "15:00" },
  { name: "cancelled", slugs: [tray], steps: { [overviewStore]: "cancelled" }, ago: 8, time: "12:00" },
  // The first of the 30 days, and 21:30 UTC of the day before it.
  { name: "completedFirstDay", slugs: [tray], steps: { [overviewStore]: "completed" }, ago: 29, time: "00:30" },
  // In the cards, but too old for the chart.
  { name: "completedOld", slugs: [mug], steps: { [overviewStore]: "completed" }, ago: 35, time: "12:00" },
  { name: "otherNew", slugs: [lamp], ago: 2, time: "12:00" },
  { name: "otherShipped", slugs: [lamp], steps: { [otherStore]: "shipped" }, ago: 3, time: "12:00" },
  // Last: a person can have only one unpaid order, and it stops the next one.
  { name: "unpaid", slugs: [mug], unpaid: true, ago: 11, time: "12:00" },
];

async function good(result) {
  const answer = await result;
  assert.equal(answer.ok, true, JSON.stringify(answer));
  return answer.value;
}

function dayBefore(today, days) {
  return new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Answers { vendor, shopper, store, otherStore, orders, today, expected }. Sign in as `vendor` (email and
 * password), who works only in `store`. `orders` has the order number of each entry of the plan.
 */
export async function addVendorOverview({ database, as, addPerson }) {
  for (const store of [overviewStore, otherStore])
    await as(null, "INSERT INTO souqak.stores (id, active) VALUES ($1,true)", [store]);
  const vendor = await addPerson("overviewVendor", { [overviewStore]: "all" });
  const otherVendor = await addPerson("overviewOtherVendor", { [otherStore]: "all" });
  const shopper = await addPerson("overviewShopper");

  // Straight into the tables, like fillStore() in test-people.mjs.
  for (const { id, store, published = false, archived = false } of products) {
    await as(null, `INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas, archived_at)
      VALUES ($1,$2,$1,$3,'منتج تجريبي',$4,'وصف تجريبي','Test description','home','brand',5000,5000,4,'store',100,
        CASE WHEN $5::boolean THEN now() END)`, [id, store, published, "Test " + id, archived]);
    await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,$2,50,1)", [id, store]);
  }

  function actor(accountId, businessId) {
    const identity = { personId: accountId, businessId };
    return { accountId,
      query: (sql, values) => database.query(identity, sql, values),
      transaction: work => database.transaction(identity, work) };
  }
  // As lib/server/request.ts makes a member, with the rights the database holds.
  async function member({ accountId }, store) {
    const [{ permissions }] = await as(null,
      "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id=$2", [accountId, store]);
    return { ...actor(accountId, store), merchantId: store, memberships: [{ userId: accountId, merchantId: store,
      active: true, permissions: permissions.filter(name => privateActions.has(name)) }] };
  }
  const buyer = actor(shopper.accountId);
  const sellers = {
    [overviewStore]: await member(vendor, overviewStore),
    [otherStore]: await member(otherVendor, otherStore),
  };

  const address = { id: randomUUID(), revision: "1" };
  const { rows: [{ answer: added }] } = await buyer.query(
    "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [address.id, JSON.stringify(home)]);
  assert.equal(added.outcome, "ok", JSON.stringify(added));

  async function place(slugs) {
    for (const slug of slugs) {
      const { revision } = await good(readBasket(buyer));
      await good(changeBasket(buyer, revision, { type: "quantity", slug, quantity: 1 }));
    }
    const choice = { delivery: "standard", method: "card", address };
    const { review } = await good(reviewCheckout(buyer, choice));
    return (await good(placeOrder(buyer, { ...choice, key: randomUUID(), review }))).id;
  }

  async function bring(id, store, state) {
    const seller = sellers[store];
    const revision = async () => (await good(readSellerOrder(seller, "vendor", id))).revision;
    const act = async (action, extra = {}) => good(changeSellerOrder(seller, "vendor", id,
      { action, key: randomUUID(), revision: await revision(), ...extra }));
    if (state === "cancelled") return act("decline", { reason: "Synthetic stock shortage" });
    await act("accept");
    if (state === "accepted") return;
    await act("ship");
    if (state === "completed")
      await good(confirmReceived(buyer, id, { merchantId: store, revision: await revision() }));
  }

  const orders = {};
  for (const { name, slugs, steps = {}, unpaid } of plan) {
    const id = orders[name] = await place(slugs);
    if (!unpaid) await good(payOrder(buyer, id, { result: "succeeded" }));
    for (const [store, state] of Object.entries(steps)) await bring(id, store, state);
  }

  // No function can place an order in the past, so these dates are changed directly, after every step.
  // The order and each store's part hold the same moment. A paid order was also paid then.
  const [{ today }] = await as(null, `SELECT to_char(placed_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD') AS today
    FROM souqak.shopper_orders WHERE id=$1`, [orders.new]);
  for (const { name, ago, time } of plan) {
    if (ago === undefined) continue;
    const at = new Date(`${dayBefore(today, ago)}T${time}:00+03:00`).toISOString();
    await as(null, `UPDATE souqak.shopper_orders SET placed_at=$2::timestamptz,
      paid_at=CASE WHEN paid_at IS NOT NULL THEN $2::timestamptz END WHERE id=$1`, [orders[name], at]);
    await as(null, "UPDATE souqak.shopper_order_stores SET placed_at=$2::timestamptz WHERE order_id=$1", [orders[name], at]);
  }

  // Written by hand, not worked out from the plan. The cancelled order is the one 8 days ago.
  const counts = { 0: 1, 1: 1, 4: 2, 8: 1, 29: 1 };
  const perDay = Array.from({ length: 30 }, (_, index) => {
    const ago = 29 - index;
    return { day: dayBefore(today, ago), orders: counts[ago] ?? 0 };
  });
  return { vendor, shopper, store: overviewStore, otherStore, orders, today,
    expected: { cards: { new: 1, processing: 2, completed: 3, published: 2 }, perDay, cancelledOn: dayBefore(today, 8) } };
}
