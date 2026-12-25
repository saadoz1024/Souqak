// A buyer cancels at the very moment the store accepts: one wins, stock and money move at most once. Two
// returns of one order received at the same moment give back no more than was paid. The
// embedded database has one connection and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/returns-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { changeSellerOrder, confirmReceived } from "../lib/server/fulfilment.ts";
import { changeStoreReturn, requestReturn } from "../lib/server/returns.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { startServer } from "./fixtures/native-server.mjs";

test("cancel and accept, and two returns, at the same moment", { timeout: 120_000 }, async t => {
  const { auth, a, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = (identity, call, values) => db.transaction(identity,
    async query => (await query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer);
  const buyer = { personId: a.id };
  const store = { personId: a.id, businessId: "shop-a" };
  const rights = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship", "vendor.return.read",
    "vendor.return.decide", "vendor.return.receive"];
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id=$2",
    [rights, a.id]);
  const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
    building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
  const address = { id: randomUUID(), revision: "1" };
  await ask(buyer, "add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify(home)]);
  const choice = JSON.stringify({ delivery: "standard", method: "card", address });
  const basket = createShopperBasket(auth, () => true, db.forAccount());

  /** A paid order. discount: halalas off, as a coupon would give. */
  async function bought(quantity = 3, discount = 0) {
    await admin("UPDATE inventory.stock SET on_hand = 7 + held, revision = revision + 1");
    const { revision } = await basket.read(a.session);
    const selection = await basket.select(a.session, "shop-a-cup");
    await basket.write(a.session, revision, { type: "quantity", slug: "shop-a-cup", quantity, selection });
    const seen = await ask(buyer, "review_checkout($1::jsonb)", [choice]);
    const placed = await ask(buyer, "place_order($1,$2,$3::jsonb)", [randomUUID(), seen.review.review, choice]);
    if (discount) {
      await admin("UPDATE souqak.shopper_order_lines SET discount_minor=$2 WHERE order_id=$1", [placed.order.id, discount]);
      for (const [table, key] of [["shopper_order_stores", "order_id"], ["shopper_orders", "id"]])
        await admin(`UPDATE souqak.${table} SET discount_minor=$2, total_minor=total_minor-$2 WHERE ${key}=$1`,
          [placed.order.id, discount]);
    }
    await ask(buyer, "settle_simulated_payment($1,'succeeded')", [placed.order.id]);
    return placed.order.id;
  }

  for (let round = 0; round < 20; round++) {
    const id = await bought();
    const shelf = async () => (await one("SELECT on_hand::int AS n FROM inventory.stock WHERE product_id='shop-a-cup'")).n;
    const left = await shelf();
    const { revision } = await one("SELECT revision::text FROM souqak.shopper_order_stores WHERE order_id=$1", [id]);
    const cancel = () => ask(buyer, "cancel_order($1,'shop-a',$2)", [id, revision]);
    const accept = () => ask(store, "fulfil('vendor',$1,'accept',$2,$3,'{}')", [id, revision, randomUUID()]);
    // Who starts first changes from round to round.
    const answers = await Promise.all(round % 2 ? [cancel(), accept()] : [accept(), cancel()]);
    const [cancelled, accepted] = round % 2 ? answers : answers.reverse();
    const won = cancelled.outcome === "ok";
    assert.notEqual(won, accepted.outcome === "ok", JSON.stringify(answers));
    assert.equal((await one("SELECT status FROM souqak.shopper_order_stores WHERE order_id=$1", [id])).status,
      won ? "cancelled" : "accepted");
    assert.equal(await shelf(), won ? left + 3 : left);
    assert.equal((await one("SELECT count(*)::int AS n FROM money.events WHERE order_id=$1 AND kind='refund'", [id])).n,
      won ? 1 : 0);
  }

  // Two pieces for 201 together: alone, each is rounded up to 101.
  const good = async result => { const answer = await result; assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };
  const identity = (who, more) => ({ accountId: a.id, query: (sql, values) => db.query(who, sql, values), ...more });
  const person = identity(buyer);
  const seller = identity(store, { merchantId: "shop-a", transaction: work => db.transaction(store, work),
    memberships: [{ userId: a.id, merchantId: "shop-a", active: true, permissions: rights }] });
  const id = await bought(2, 1);
  const revision = async () => (await one("SELECT revision::text FROM souqak.shopper_order_stores WHERE order_id=$1", [id])).revision;
  for (const action of ["accept", "ship"])
    await good(changeSellerOrder(seller, "vendor", id, { action, key: randomUUID(), revision: await revision() }));
  await good(confirmReceived(person, id, { merchantId: "shop-a", revision: await revision() }));
  const asked = [];
  for (let n = 0; n < 2; n++) {
    const made = await good(requestReturn(person, id, { key: randomUUID(), merchantId: "shop-a",
      lines: [{ line: 1, quantity: 1 }], reason: "damaged" }));
    asked.push(await good(changeStoreReturn(seller, made.id, { action: "approve", revision: made.revision })));
  }
  const receive = async (query, { id: target, revision: seen }) => (await query(
    "SELECT souqak.receive_return($1,$2,$3::jsonb) AS answer",
    [target, seen, JSON.stringify([{ line: 1, good: 1, damaged: 0 }])])).rows[0].answer;
  let second, waiting = true;
  const first = await db.transaction(store, async query => {
    const answer = await receive(query, asked[0]);
    second = db.transaction(store, other => receive(other, asked[1])).finally(() => { waiting = false; });
    await delay(500);
    assert.ok(waiting, "the second one waits for the first");
    return answer;
  });
  const back = [first, await second].map(answer => answer.result.refundMinor);
  assert.deepEqual(back, [101, 100]);
  assert.deepEqual(await admin("SELECT * FROM money.differences()"), []);
});
