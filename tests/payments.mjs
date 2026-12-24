// Payments through a company on embedded PostgreSQL. Run with: node --test tests/payments.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

test("payments through a company", async t => {
  // As on a server. Every other test database gives the simulated payment back.
  const { admin, db, auth, a, b } = await embeddedApp(t, { simulatedPayment: false });
  await admin("CREATE ROLE payments_login LOGIN IN ROLE sq_payments");
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (person, call, values = []) =>
    (await db.query({ personId: person.id }, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  /** As the payments login, which is no superuser and no member of sq_app. */
  const pays = async (call, ...values) => (await admin(`SELECT souqak.${call} AS answer`, values, "payments_login"))[0].answer;
  const settle = async (...values) => (await pays("settle_payment($1,$2,$3,$4,$5,$6)", "test", ...values)).outcome;

  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await ask(a, "add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify(home)])).outcome, "ok");
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  const choice = JSON.stringify({ delivery: "express", method: "card", address });
  /** An unpaid order of one cup: 101 and 599 for the parcel. */
  async function order() {
    await admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");
    const { revision } = await basket.read(a.session);
    await basket.write(a.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 1,
      selection: await basket.select(a.session, "shop-a-cup") });
    const seen = await ask(a, "review_checkout($1::jsonb)", [choice]);
    const placed = await ask(a, "place_order($1,$2,$3::jsonb)", [randomUUID(), seen.review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order.id;
  }
  async function started() {
    const id = await order();
    const begun = await ask(a, "begin_payment($1,'test')", [id]);
    assert.deepEqual([begun.outcome, begun.payment.amountMinor, begun.payment.key], ["ok", 700, "order:" + id]);
    const reference = "pay-" + id;
    assert.deepEqual(await pays("payment_started($1,'test',$2,'http://127.0.0.1:4010/pay/x')", id, reference), { outcome: "ok" });
    return { id, reference };
  }
  const status = async id => (await one("SELECT status FROM souqak.shopper_orders WHERE id=$1", [id])).status;
  const refunds = id => admin("SELECT key, amount_minor::int AS amount, state FROM souqak.payment_refunds WHERE order_id=$1", [id]);
  const overdue = id => admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [id]);

  await t.test("a shopper cannot settle, start or refund, and the payments login can do nothing else", async () => {
    const { id, reference } = await started();
    for (const call of [`settle_payment('test','${reference}','e','succeeded',700,'SAR')`,
      `payment_started('${id}','test','x','y')`, "settle_refund('x','y','succeeded')", "claim_refunds('test',1)",
      "payments_to_look_up('test',1)", `settle_simulated_payment('${id}','succeeded')`])
      await assert.rejects(ask(a, call), { code: "42501" }, call);
    for (const sql of ["SELECT * FROM souqak.shopper_orders", "SELECT * FROM souqak.payment_refunds",
      `SELECT souqak.order_view('${id}')`, `SELECT souqak.finish_order('${id}','paid')`])
      await assert.rejects(admin(sql, [], "payments_login"), { code: "42501" }, sql);
    // Also where a test database gives the simulated payment back.
    await admin("GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app");
    assert.equal((await ask(a, `settle_simulated_payment('${id}','succeeded')`)).outcome, "denied");
    assert.equal((await ask(b, "begin_payment($1,'test')", [id])).outcome, "missing", "another person's order");
    assert.equal(await status(id), "awaiting_payment");
    assert.equal(await settle(reference, "end-1", "abandoned", 700, "SAR"), "ok");
  });

  await t.test("paid once, whatever comes twice, and a cancelled part goes back through the company", async () => {
    const { id, reference } = await started();
    assert.equal((await ask(a, "begin_payment($1,'test')", [id])).payment.url, "http://127.0.0.1:4010/pay/x", "asked again");
    assert.equal(await settle("pay-unknown", "p-0", "succeeded", 700, "SAR"), "missing");
    for (const [event, amount, currency] of [["p-1", 1, "SAR"], ["p-2", 700, "USD"]])
      assert.equal(await settle(reference, event, "succeeded", amount, currency), "mismatch");
    assert.equal(await status(id), "awaiting_payment", "another amount sells nothing");
    for (const event of ["p-3", "p-3", "p-4"]) assert.equal(await settle(reference, event, "succeeded", 700, "SAR"), "ok");
    assert.equal(await settle(reference, "p-3", "failed", 700, "SAR"), "conflict", "the same event with other content");
    assert.equal(await settle(reference, "p-5", "failed", 700, "SAR"), "conflict");
    assert.equal(await status(id), "paid");
    assert.equal((await one("SELECT count(*)::int AS n FROM money.events WHERE order_id=$1 AND kind='sale'", [id])).n, 1);
    assert.deepEqual(await refunds(id), []);

    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
    const key = `refund:cancel:${id}:shop-a`;
    assert.deepEqual(await refunds(id), [{ key, amount: 700, state: "waiting" }]);
    assert.deepEqual((await pays("claim_refunds('test',20)")).refunds, [{ key, reference, amountMinor: 700 }]);
    assert.deepEqual((await pays("claim_refunds('test',20)")).refunds, [], "its next turn comes later");
    for (const told of ["waiting", "succeeded", "succeeded"])
      assert.equal((await pays("settle_refund($1,'ref-1',$2)", key, told)).outcome, "ok");
    assert.equal((await pays("settle_refund($1,'ref-1','failed')", key)).outcome, "conflict");
    assert.equal((await refunds(id))[0].state, "succeeded");
  });

  await t.test("money that came too late is no sale and goes back by itself", async () => {
    for (const first of ["failed", null]) {
      const { id, reference } = await started();
      if (first) assert.equal(await settle(reference, `l-1-${id}`, first, 700, "SAR"), "ok");
      else await overdue(id);
      for (const event of ["l-2", "l-3"])
        assert.equal(await settle(reference, `${event}-${id}`, "succeeded", 700, "SAR"), "conflict");
      assert.equal(await status(id), first ? "payment_failed" : "expired");
      assert.deepEqual(await refunds(id), [{ key: "late:" + id, amount: 700, state: "waiting" }]);
      await pays("settle_refund($1,'ref-2','succeeded')", "late:" + id);
      assert.equal((await one("SELECT state FROM souqak.late_payments WHERE order_id=$1", [id])).state, "returned");
    }
  });

  await t.test("a payment nobody told us about is looked up, also after its order ran out", async () => {
    const { id, reference } = await started();
    assert.deepEqual((await pays("payments_to_look_up('test',20)")).payments, [], "not at once");
    await overdue(id);
    await ask(a, "expire_unpaid_orders(20)");
    await admin("UPDATE souqak.shopper_order_payments SET next_look_at=now()-interval '1 second' WHERE order_id=$1", [id]);
    assert.deepEqual((await pays("payments_to_look_up('test',20)")).payments, [{ reference }]);
    assert.deepEqual((await pays("payments_to_look_up('test',20)")).payments, []);
    assert.equal(await settle(reference, "u-1", "abandoned", 700, "SAR"), "conflict");
    assert.equal((await ask(a, "begin_payment($1,'test')", [id])).outcome, "conflict", "the order is over");
  });
});
