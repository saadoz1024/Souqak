// One order record on embedded PostgreSQL. Run with: node --test tests/orders.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const shipTo = { name: "Test Person", phone: "+966500000000", city: "Riyadh", street: "Example street 1" };
const choice = { delivery: "express", method: "card", shipTo };

test("orders", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (person, sql, values, businessId) =>
    (await db.query({ personId: person.id, businessId }, sql, values)).rows[0].answer;
  const review = (person, wanted = choice) =>
    ask(person, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(wanted)]);
  const place = (person, key, seen, wanted = choice) =>
    ask(person, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [key, seen, JSON.stringify(wanted)]);
  const pay = (person, id, result) =>
    ask(person, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result]);
  async function order(person = a, wanted = choice) {
    const placed = await place(person, randomUUID(), (await review(person, wanted)).review.review, wanted);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order;
  }

  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function put(person, slug, quantity) {
    const { revision } = await basket.read(person.session);
    const selection = quantity === null ? undefined : await basket.select(person.session, slug);
    const item = (await basket.read(person.session, { includeSelection: true })).items.find(i => i.slug === slug);
    return basket.write(person.session, revision,
      { type: "quantity", slug, quantity, selection: selection ?? item.selection });
  }
  const inBasket = async person => Object.fromEntries((await basket.read(person.session)).items.map(i => [i.slug, i.quantity]));
  const stock = async () => Object.fromEntries((await admin(
    "SELECT merchant_id, on_hand::int, held::int, hold_count::int FROM inventory.stock ORDER BY 1"))
    .map(row => [row.merchant_id, [row.on_hand, row.held, row.hold_count]]));
  const counts = () => one(`SELECT (SELECT count(*)::int FROM souqak.shopper_orders) AS orders,
    (SELECT count(*)::int FROM souqak.shopper_order_stores) AS parts,
    (SELECT count(*)::int FROM souqak.shopper_order_lines) AS lines,
    (SELECT count(*)::int FROM souqak.shopper_order_payments) AS payments,
    (SELECT count(*)::int FROM souqak.shopper_order_history) AS history,
    (SELECT count(*)::int FROM inventory.basket_stock_holds) AS holds`);
  const fill = async (person = a) => { await put(person, "shop-a-cup", 2); await put(person, "shop-b-cup", 1); };
  const restock = () => admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");

  await t.test("a basket from two stores becomes one paid order with one part per store", async () => {
    await fill();
    const before = await counts();
    const seen = await review(a);
    assert.equal(seen.outcome, "ok");
    const { review: quote } = seen;
    assert.match(quote.review, /^[0-9a-f]{64}$/);
    // 2 x 101 and 1 x 101 halalas, and one express parcel from each store.
    assert.deepEqual([quote.itemsMinor, quote.savingsMinor, quote.discountMinor, quote.shippingMinor,
      quote.taxMinor, quote.totalMinor], [303, 27, 0, 1198, 0, 1501]);
    assert.deepEqual(quote.deliveries.map(d => [d.service, d.shippingMinor]),
      [["standard", 0], ["express", 1198], ["sameday", quote.deliveries[2].shippingMinor]]);
    assert.deepEqual(await counts(), before, "a review saves nothing");

    const placed = await place(a, randomUUID(), quote.review);
    assert.equal(placed.outcome, "ok");
    const { order: made } = placed;
    assert.match(made.number, /^#ORD-\d{6}-[0-9A-HJKMNP-TV-Z]{8}$/);
    assert.equal(made.status, "awaiting_payment");
    assert.deepEqual(made.payment, { provider: "simulated", method: "card", status: "processing" });
    assert.deepEqual(made.stores.map(s => [s.merchantId, s.status, s.itemsMinor, s.shippingMinor, s.totalMinor,
      s.lines.map(l => [l.line, l.slug, l.quantity, l.unitPriceMinor])]), [
      ["shop-a", "unpaid", 202, 599, 801, [[1, "shop-a-cup", 2, 101]]],
      ["shop-b", "unpaid", 101, 599, 700, [[1, "shop-b-cup", 1, 101]]],
    ]);
    assert.deepEqual(await stock(), { "shop-a": [7, 2, 1], "shop-b": [7, 1, 1] });
    assert.deepEqual(await inBasket(a), { "shop-a-cup": 2, "shop-b-cup": 1 }, "the basket waits for the payment");

    const paid = await pay(a, made.id, "succeeded");
    assert.equal(paid.outcome, "ok");
    assert.equal(paid.order.status, "new");
    assert.ok(paid.order.paidAt);
    assert.equal(paid.order.payment.status, "succeeded");
    assert.deepEqual(paid.order.stores.map(s => [s.status, s.steps.map(step => step.status)]), [["new", ["new"]], ["new", ["new"]]]);
    assert.deepEqual(await stock(), { "shop-a": [5, 0, 0], "shop-b": [6, 0, 0] });
    assert.deepEqual(await inBasket(a), {});
    assert.deepEqual((await admin(`SELECT actor, action, merchant_id FROM souqak.shopper_order_history
      WHERE order_id=$1 ORDER BY id`, [made.id])).map(h => [h.actor === a.id, h.action, h.merchant_id]), [
      [true, "placed", null], [true, "paid", null], [true, "new", "shop-a"], [true, "new", "shop-b"],
    ]);
  });

  await t.test("a double click makes one order, and the key refuses another basket", async () => {
    await restock();
    await fill();
    const before = await counts();
    const key = randomUUID();
    const { review: { review: seen } } = await review(a);
    const [first, second] = await Promise.all([place(a, key, seen), place(a, key, seen)]);
    assert.equal(first.outcome, "ok");
    assert.deepEqual(second, first);
    const after = await counts();
    assert.deepEqual([after.orders - before.orders, after.payments - before.payments, after.holds - before.holds], [1, 1, 2]);
    assert.equal((await place(a, key, seen, { ...choice, method: "paypal" })).outcome, "conflict");
    assert.equal((await place(a, key, "0".repeat(64))).outcome, "conflict");
    const other = await place(a, randomUUID(), seen);
    assert.deepEqual([other.outcome, other.order.id], ["open", first.order.id], "one unpaid order at a time");
    assert.equal((await review(a)).outcome, "open");
    assert.deepEqual(await counts(), after);
    assert.equal((await pay(a, first.order.id, "abandoned")).outcome, "ok");
  });

  await t.test("a payment that fails or is given up returns the stock once and keeps the basket", async () => {
    await fill();
    const free = await stock();
    for (const [result, status] of [["failed", "payment_failed"], ["abandoned", "abandoned"]]) {
      const { id } = await order();
      assert.notDeepEqual(await stock(), free);
      const ended = await pay(a, id, result);
      assert.deepEqual([ended.outcome, ended.order.status], ["ok", status]);
      assert.deepEqual(ended.order.stores.map(s => s.status), ["unpaid", "unpaid"]);
      assert.deepEqual(await stock(), free);
      const again = await counts();
      assert.deepEqual(await pay(a, id, result), ended, "the same answer twice");
      const late = await pay(a, id, "succeeded");
      assert.deepEqual([late.outcome, late.order.status], ["conflict", status]);
      assert.deepEqual([await stock(), await counts()], [free, again]);
      assert.deepEqual(await inBasket(a), { "shop-a-cup": 2, "shop-b-cup": 1 });
    }
  });

  await t.test("after the time runs out a late yes is no sale", async () => {
    const free = await stock();
    const { id } = await order();
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [id]);
    const late = await pay(a, id, "succeeded");
    assert.deepEqual([late.outcome, late.order.status, late.order.payment.status], ["conflict", "expired", "expired"]);
    assert.deepEqual(await stock(), free);
    assert.equal((await one(`SELECT actor FROM souqak.shopper_order_history WHERE order_id=$1 AND action='expired'`, [id])).actor, "system");

    const forgotten = await order();
    await admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [forgotten.id]);
    assert.equal(await ask(b, "SELECT souqak.expire_unpaid_orders(20) AS answer"), 1, "anybody's request may clean up");
    assert.deepEqual(await stock(), free);
    assert.equal(await ask(b, "SELECT souqak.expire_unpaid_orders(20) AS answer"), 0);
  });

  await t.test("another person can neither pay for an order nor learn that it exists", async () => {
    const { id } = await order();
    const before = [await stock(), await counts()];
    assert.deepEqual(await pay(b, id, "succeeded"), { outcome: "missing" });
    assert.deepEqual(await pay(b, "ord-261224-00000000", "succeeded"), { outcome: "missing" });
    for (const sql of ["SELECT souqak.review_checkout('{}') AS answer",
      "SELECT souqak.place_order(gen_random_uuid(),'x','{\"shipTo\":{\"name\":\"x\",\"phone\":\"x\"}}') AS answer",
      `SELECT souqak.settle_simulated_payment('${id}','succeeded') AS answer`])
      assert.deepEqual((await db.query(null, sql)).rows[0].answer, { outcome: "denied" }, "nobody signed in");
    assert.deepEqual([await stock(), await counts()], before);
    for (const table of ["shopper_orders", "shopper_order_stores", "shopper_order_lines", "shopper_order_payments",
      "shopper_order_history", "order_settings", "delivery_services"])
      await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" }, "SELECT * FROM souqak." + table), { code: "42501" }, table);
    for (const call of [`souqak.finish_order('${id}','paid')`, `souqak.order_view('${id}')`,
      `inventory.spend_stock('${a.id}','shop-a',gen_random_uuid())`,
      `inventory.hold_stock('${a.id}','shop-a','shop-a-cup','shop-a-cup',0,1,gen_random_uuid())`,
      `inventory.release_stock('${a.id}','shop-a',gen_random_uuid())`])
      await assert.rejects(db.query({ personId: a.id, businessId: "shop-a" }, `SELECT ${call}`), { code: "42501" }, call);
    await pay(a, id, "abandoned");
  });

  await t.test("a changed price or a missing piece stops the order and leaves nothing behind", async () => {
    const { review: { review: seen } } = await review(a);
    const before = [await stock(), await counts()];
    await admin("UPDATE souqak.products SET price_halalas=105 WHERE id='shop-b-cup'");
    const dearer = await place(a, randomUUID(), seen);
    assert.equal(dearer.outcome, "changed");
    assert.equal(dearer.review.itemsMinor, 307);
    assert.deepEqual([await stock(), await counts()], before);

    // The second line is gone after the first one could have been held.
    await admin("UPDATE inventory.stock SET on_hand=0 WHERE product_id='shop-b-cup'");
    const gone = await place(a, randomUUID(), dearer.review.review);
    assert.equal(gone.outcome, "changed");
    assert.equal(gone.review.review, null);
    assert.deepEqual(gone.review.lines.map(l => l.availability), ["sufficient", "out-of-stock"]);
    assert.deepEqual(await counts(), before[1]);
    await admin("UPDATE inventory.stock SET on_hand=7 WHERE product_id='shop-b-cup'");
    await admin("UPDATE souqak.products SET price_halalas=101 WHERE id='shop-b-cup'");
  });

  await t.test("only the ticked lines are bought", async () => {
    const only = { ...choice, slugs: ["shop-b-cup"] };
    const { id, stores } = await order(a, only);
    assert.deepEqual(stores.map(s => s.lines.map(l => l.slug)), [["shop-b-cup"]]);
    assert.equal((await pay(a, id, "succeeded")).outcome, "ok");
    assert.deepEqual(await inBasket(a), { "shop-a-cup": 2 });
  });

  await t.test("a part moves only forward, and cancelling it puts its pieces back", async () => {
    await put(a, "shop-b-cup", 1);
    const { id } = await order();
    const move = (store, status) => admin(
      "UPDATE souqak.shopper_order_stores SET status=$3 WHERE order_id=$1 AND merchant_id=$2", [id, store, status]);
    await assert.rejects(move("shop-a", "accepted"), { code: "23514" }, "nobody paid yet");
    await pay(a, id, "succeeded");
    const sold = await stock();
    await assert.rejects(move("shop-a", "completed"), { code: "23514" });
    await assert.rejects(admin("UPDATE souqak.shopper_orders SET status='expired', paid_at=NULL WHERE id=$1", [id]), { code: "23514" });
    await move("shop-a", "cancelled");
    assert.deepEqual(await stock(), { ...sold, "shop-a": [sold["shop-a"][0] + 2, 0, 0] });
    await assert.rejects(move("shop-a", "new"), { code: "23514" });
    for (const status of ["accepted", "shipped", "completed"]) await move("shop-b", status);
    const { order: seen } = await pay(a, id, "succeeded");
    assert.deepEqual([seen.status, seen.stores.map(s => [s.status, s.receivedAt !== null])],
      ["completed", [["cancelled", false], ["completed", true]]]);
  });

  await t.test("an ordered product counts as ordered", async () => {
    const ordered = async id => (await one("SELECT souqak.product_is_ordered($1) AS yes", [id])).yes;
    assert.equal(await ordered("shop-a-cup"), true);
    assert.equal(await ordered("shop-a-draft"), false);
  });
});
