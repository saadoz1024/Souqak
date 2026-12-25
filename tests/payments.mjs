// Payments through a company on embedded PostgreSQL. Run with: node --test tests/payments.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { createShopperOrders } from "../lib/server/checkout-submission.ts";
import { createPaymentNotices, createPaymentStart, lookUpPayments, sendRefunds, startPayment, testPaymentCompany } from "../lib/server/payments.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { createTestPaymentCompany } from "../tools/test-payment-company.mjs";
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
  /** An unpaid order. Each cup is 101 and 599 for its parcel. */
  async function order(slugs = ["shop-a-cup"], coupon) {
    await admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");
    for (const slug of slugs) {
      const { revision } = await basket.read(a.session);
      await basket.write(a.session, revision, { type: "quantity", slug, quantity: 1, selection: await basket.select(a.session, slug) });
    }
    const choice = JSON.stringify({ delivery: "express", method: "card", address, coupon });
    const seen = await ask(a, "review_checkout($1::jsonb)", [choice]);
    const placed = await ask(a, "place_order($1,$2,$3::jsonb)", [randomUUID(), seen.review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order.id;
  }
  async function started(slugs, amount = 700) {
    const id = await order(slugs);
    const begun = await ask(a, "begin_payment($1,'test')", [id]);
    assert.deepEqual([begun.outcome, begun.payment.amountMinor, begun.payment.key], ["ok", amount, "order:" + id]);
    const { left } = await one("SELECT extract(epoch FROM held_until-$2::timestamptz)::float AS left FROM souqak.shopper_orders WHERE id=$1",
      [id, begun.payment.expiresAt]);
    assert.ok(Math.abs(left - 180) < 0.01, `the page closes 3 minutes before the order ends, not ${left} seconds`);
    const reference = "pay-" + id;
    assert.deepEqual(await pays("payment_started($1,'test',$2,'http://127.0.0.1:4010/pay/x')", id, reference), { outcome: "ok" });
    return { id, reference };
  }
  const status = async id => (await one("SELECT status FROM souqak.shopper_orders WHERE id=$1", [id])).status;
  const refunds = id =>
    admin("SELECT key, amount_minor::int AS amount, state FROM souqak.payment_refunds WHERE order_id=$1 ORDER BY source, again", [id]);
  const overdue = id => admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [id]);
  /** The time ran out and nobody paid. */
  const over = async id => { await overdue(id); await ask(a, "expire_unpaid_orders(20)"); assert.equal(await status(id), "expired"); };
  const late = async id => (await one("SELECT state FROM souqak.late_payments WHERE order_id=$1", [id]))?.state;
  /** The next refund for the company, and what the company says about one. */
  const nextRefund = async () => (await pays("next_refund('test')")).refund;
  const told = async (key, state) => (await pays("settle_refund($1,'ref-1',$2)", key, state)).outcome;
  async function cancelled() {
    const { id, reference } = await started();
    assert.equal(await settle(reference, "paid-" + id, "succeeded", 700, "SAR"), "ok");
    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
    return { id, reference, key: `refund:cancel:${id}:shop-a` };
  }

  // b works for Souqak too.
  const rights = names => admin(`INSERT INTO souqak.staff VALUES ($1,true,$2)
    ON CONFLICT (user_id) DO UPDATE SET permissions=excluded.permissions`, [b.id, names]);
  await rights(["staff.money.read", "staff.money.manage"]);
  const again = key => ask(b, "money_refund_again($1)", [key]);
  const sendBack = event => ask(b, "money_return_other_amount('test',$1)", [event]);
  const troubles = async id => (await ask(b, "money_payment_troubles()")).troubles.filter(({ orderId }) => orderId === id);
  const problems = async id => (await troubles(id)).map(({ problem, key, eventId }) => [problem, key ?? eventId]);

  await t.test("a shopper cannot settle, start or refund, and the payments login can do nothing else", async () => {
    const { id, reference } = await started();
    for (const call of [`settle_payment('test','${reference}','e','succeeded',700,'SAR')`,
      `payment_started('${id}','test','x','y')`, "settle_refund('x','y','succeeded')", "next_refund('test')",
      "next_payment_to_look_up('test')", `settle_simulated_payment('${id}','succeeded')`])
      await assert.rejects(ask(a, call), { code: "42501" }, call);
    for (const sql of ["SELECT * FROM souqak.shopper_orders", "SELECT * FROM souqak.payment_refunds",
      `SELECT souqak.order_view('${id}')`, `SELECT souqak.finish_order('${id}','paid')`])
      await assert.rejects(admin(sql, [], "payments_login"), { code: "42501" }, sql);
    // Given back, it still does not touch what a company is taking.
    await admin("GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app");
    assert.equal((await ask(a, `settle_simulated_payment('${id}','succeeded')`)).outcome, "denied");
    assert.equal((await ask(b, "begin_payment($1,'test')", [id])).outcome, "missing", "another person's order");
    assert.equal(await status(id), "awaiting_payment");
    assert.equal(await settle(reference, "end-1", "abandoned", 700, "SAR"), "ok");

    const staffOnly = ["money_payment_troubles()", "money_refund_again('x')", "money_return_other_amount('test','x')"];
    for (const call of staffOnly) assert.equal((await ask(a, call)).outcome, "denied", call);
    await rights(["staff.money.read"]);
    const reader = [];
    for (const call of staffOnly) reader.push((await ask(b, call)).outcome);
    assert.deepEqual(reader, ["ok", "denied", "denied"], "reading is not sending money");
    await rights(["staff.money.read", "staff.money.manage"]);
  });

  await t.test("no function is open to PUBLIC, because every login of ours sees the schema", async () => {
    assert.deepEqual(await admin(`SELECT p.oid::regprocedure::text AS open FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) given
      WHERE n.nspname IN ('souqak','money') AND given.grantee = 0`), []);
  });

  await t.test("paid once, whatever comes twice, and a cancelled part goes back through the company", async () => {
    const { id, reference } = await started();
    assert.equal((await ask(a, "begin_payment($1,'test')", [id])).payment.url, "http://127.0.0.1:4010/pay/x", "asked again");
    assert.equal(await settle("pay-unknown", "p-0", "succeeded", 700, "SAR"), "missing");
    for (const [event, amount, currency] of [["p-1", 1, "SAR"], ["p-2", 700, "USD"]])
      assert.equal(await settle(reference, event, "succeeded", amount, currency), "mismatch");
    assert.equal(await status(id), "awaiting_payment", "another amount sells nothing");
    for (const event of ["p-3", "p-3", "p-4"]) assert.equal(await settle(reference, event, "succeeded", 700, "SAR"), "ok");
    for (const event of ["p-3", "p-5"]) assert.equal(await settle(reference, event, "failed", 700, "SAR"), "conflict", event);
    for (const [event, result, amount, currency] of [["p-3", "succeeded", 701, "SAR"], ["p-3", "succeeded", 700, "USD"],
      ["end-1", "abandoned", 700, "SAR"]])
      assert.equal(await settle(reference, event, result, amount, currency), "reused", "an earlier event with another amount or payment");
    assert.equal(await status(id), "paid");
    assert.equal((await one("SELECT count(*)::int AS n FROM money.events WHERE order_id=$1 AND kind='sale'", [id])).n, 1);
    assert.deepEqual(await refunds(id), []);
    assert.deepEqual(await problems(id), [], "the other amounts are no problem any more");
    assert.equal((await sendBack("p-2")).outcome, "conflict", "it bought the order");

    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
    const key = `refund:cancel:${id}:shop-a`;
    assert.deepEqual(await refunds(id), [{ key, amount: 700, state: "waiting" }]);
    assert.deepEqual(await nextRefund(), { key, reference, amountMinor: 700, currency: "SAR", refundReference: null });
    assert.equal(await nextRefund(), null, "its next turn comes later");
    assert.equal((await pays("settle_refund($1,NULL,'waiting')", key)).outcome, "invalid", "without a name it would be sent again");
    assert.equal(await told(key, "waiting"), "ok");
    await admin("UPDATE souqak.payment_refunds SET next_try_at=now() WHERE key=$1", [key]);
    assert.equal((await nextRefund()).refundReference, "ref-1", "from now on it is only asked about");
    for (const state of ["succeeded", "succeeded"]) assert.equal(await told(key, state), "ok");
    assert.equal(await told(key, "failed"), "conflict");
    assert.equal((await refunds(id))[0].state, "succeeded");
  });

  await t.test("one refund is taken at a time, and its next turn comes after far more than one call", async () => {
    const keys = [(await cancelled()).key, (await cancelled()).key];
    assert.deepEqual([(await nextRefund()).key, (await nextRefund()).key, await nextRefund()], [...keys, null]);
    const { seconds } = await one(`SELECT extract(epoch FROM min(next_try_at)-now())::int AS seconds
      FROM souqak.payment_refunds WHERE key=ANY($1)`, [keys]);
    assert.ok(seconds > 60, "one call to a company ends after 10 seconds");
    for (const key of keys) assert.equal(await told(key, "succeeded"), "ok");
  });

  await t.test("a refund that the company refused goes out again, once, under a new key", async () => {
    const { id, reference, key } = await cancelled();
    assert.equal((await nextRefund()).key, key);
    assert.equal((await again(key)).outcome, "conflict", "still on its way");
    await assert.rejects(admin(`INSERT INTO souqak.payment_refunds (source, again, order_id, amount_minor)
      SELECT source, 1, order_id, amount_minor FROM souqak.payment_refunds WHERE key=$1`, [key]), { code: "23505" }, "nor does the table take one");
    assert.equal(await told(key, "failed"), "ok");
    assert.equal(await nextRefund(), null, "the old key would only get the old answer");
    assert.deepEqual(await problems(id), [["refund_refused", key]]);

    const second = key + ":again-1";
    const asked = { outcome: "ok", refund: { key: second, state: "waiting", amountMinor: 700, currency: "SAR" } };
    for (const press of ["once", "twice"]) assert.deepEqual(await again(key), asked, press);
    assert.deepEqual(await problems(id), []);
    assert.deepEqual(await nextRefund(), { key: second, reference, amountMinor: 700, currency: "SAR", refundReference: null });
    assert.equal((await one("SELECT asked_by FROM souqak.payment_refunds WHERE key=$1", [second])).asked_by, b.id);

    assert.equal(await told(second, "failed"), "ok");
    assert.equal((await again(key)).outcome, "conflict", "an old page: the newer try was refused too");
    assert.deepEqual(await problems(id), [["refund_refused", second]], "only the last try");
    const third = key + ":again-2";
    assert.equal((await again(second)).refund.key, third);
    assert.equal(await told(third, "succeeded"), "ok");
    assert.equal((await again(third)).outcome, "conflict", "it went back");
    assert.equal((await again("refund:unknown")).outcome, "missing");
    assert.deepEqual((await refunds(id)).map(({ state }) => state), ["failed", "failed", "succeeded"]);
    assert.deepEqual(await problems(id), []);
  });

  await t.test("money that came too late is no sale and goes back by itself", async () => {
    for (const first of ["failed", null]) {
      const { id, reference } = await started();
      if (first) assert.equal(await settle(reference, `l-1-${id}`, first, 700, "SAR"), "ok");
      else await overdue(id);
      // A company that names its events after the payment says yes under the same id as its no.
      for (const event of first ? ["l-1", "l-1"] : ["l-2", "l-3"])
        assert.equal(await settle(reference, `${event}-${id}`, "succeeded", 700, "SAR"), "conflict");
      assert.equal(await status(id), first ? "payment_failed" : "expired");
      assert.deepEqual(await refunds(id), [{ key: "late:" + id, amount: 700, state: "waiting" }]);
      assert.equal(await told("late:" + id, "succeeded"), "ok");
      assert.equal(await late(id), "returned");
    }
  });

  await t.test("a page is not opened when a payment could no longer arrive in time", async () => {
    const minutes = (id, left) => admin("UPDATE souqak.shopper_orders SET held_until=now()+make_interval(mins=>$2) WHERE id=$1", [id, left]);
    const begin = id => ask(a, "begin_payment($1,'test')", [id]);
    const { id: open } = await started();
    await minutes(open, 2);
    assert.equal((await begin(open)).payment.url, "http://127.0.0.1:4010/pay/x", "an open page knows best how it ended");
    assert.equal(await settle("pay-" + open, "m-1", "succeeded", 700, "SAR"), "ok", "paid just before");

    const id = await order();
    await minutes(id, 4);
    assert.equal((await begin(id)).outcome, "ok");
    await minutes(id, 2);
    const over = await begin(id);
    assert.deepEqual([over.outcome, over.order.status, await status(id)], ["conflict", "expired", "expired"]);
  });

  await t.test("a late payment that the company refuses to send back goes back by hand or by a new try, never both", async () => {
    const byHand = id => ask(b, "money_return_late($1,1)", [id]);
    for (const way of ["by hand", "a new try"]) {
      const { id, reference } = await started();
      const key = "late:" + id;
      await settle(reference, "h-1-" + id, "failed", 700, "SAR");
      await settle(reference, "h-2-" + id, "succeeded", 700, "SAR");
      assert.equal((await byHand(id)).outcome, "conflict", "on its way through the company");
      assert.equal(await told(key, "failed"), "ok");
      assert.deepEqual([await late(id), await problems(id)], ["to_return", [["refund_refused", key]]]);
      if (way === "by hand") {
        assert.equal((await byHand(id)).outcome, "ok");
        assert.equal((await again(key)).outcome, "conflict", "it went back by hand");
      } else {
        assert.equal((await again(key)).outcome, "ok");
        assert.equal((await byHand(id)).outcome, "conflict", "on its way once more");
        assert.equal(await told(key + ":again-1", "succeeded"), "ok");
      }
      assert.deepEqual([await late(id), await problems(id)], ["returned", []], way);
    }
  });

  await t.test("the list of late payments says what the company does with each", async () => {
    const { id, reference } = await started();
    const key = "late:" + id;
    const atCompany = async state => (await ask(b, "money_late_payments($1,1,100)", [state])).latePayments.payments
      .find(({ orderId }) => orderId === id)?.atCompany;
    await settle(reference, "l-1", "failed", 700, "SAR");
    await settle(reference, "l-2", "succeeded", 700, "SAR");
    assert.equal(await atCompany("to_return"), "waiting", "on its way, so staff must not send it as well");
    assert.equal(await told(key, "failed"), "ok");
    assert.equal(await atCompany("to_return"), "failed", "now they may");
    assert.equal((await again(key)).outcome, "ok");
    assert.equal(await atCompany("to_return"), "waiting", "the last try counts");
    assert.equal(await told(key + ":again-1", "succeeded"), "ok");
    assert.deepEqual([await atCompany("to_return"), await atCompany("returned")], [undefined, "succeeded"], "given back, and nobody pressed");
    await admin("DELETE FROM souqak.payment_refunds WHERE order_id=$1", [id]);
    assert.equal(await atCompany("returned"), null, "no company was asked");
  });

  await t.test("another amount cannot go back while ours can still come and buy the order", async () => {
    const { id, reference } = await started();
    assert.equal(await settle(reference, "b-1", "succeeded", 801, "SAR"), "mismatch");
    assert.deepEqual([await problems(id), (await sendBack("b-1")).outcome], [[], "conflict"]);
    assert.equal(await settle(reference, "b-2", "succeeded", 700, "SAR"), "ok");
    assert.deepEqual([await status(id), await problems(id), await refunds(id)], ["paid", [], []]);
  });

  await t.test("a refund that the company refused ends when staff paid it another way", async () => {
    const elsewhere = (key, how = " By bank, number 12 ") => ask(b, "money_refund_paid_elsewhere($1,$2)", [key, how]);
    const hand = async id => (await troubles(id)).map(({ problem, byHand }) => [problem, byHand]);
    const { id, key } = await cancelled();
    assert.equal((await elsewhere(key)).outcome, "conflict", "it is still on its way");
    assert.equal(await told(key, "failed"), "ok");
    assert.deepEqual(await hand(id), [["refund_refused", true]]);
    for (const how of [null, "", "  ", "x".repeat(301)]) assert.equal((await elsewhere(key, how)).outcome, "invalid", String(how).slice(0, 9));
    assert.equal((await elsewhere("refund:unknown")).outcome, "missing");
    await rights(["staff.money.read"]);
    assert.equal((await elsewhere(key)).outcome, "denied");
    await rights(["staff.money.read", "staff.money.manage"]);
    const done = await elsewhere(key);
    assert.deepEqual([done.outcome, done.refund.state], ["ok", "elsewhere"]);
    assert.deepEqual(await elsewhere(key, "again"), done, "twice counts once");
    assert.deepEqual([await hand(id), (await again(key)).outcome, await told(key, "succeeded")], [[], "conflict", "conflict"], "an old page, a late word");
    assert.deepEqual(await one("SELECT elsewhere_by AS who, elsewhere_how AS how, elsewhere_at IS NOT NULL AS noted FROM souqak.payment_refunds WHERE key=$1", [key]),
      { who: b.id, how: "By bank, number 12", noted: true });

    // Another amount that went back by hand is gone too: ours, or a third amount, cannot send money a second time.
    const other = await started(), otherKey = "other:" + other.id;
    await settle(other.reference, "e-1", "succeeded", 801, "SAR");
    await over(other.id);
    assert.equal((await sendBack("e-1")).outcome, "ok");
    assert.equal(await told(otherKey, "failed"), "ok");
    assert.equal((await elsewhere(otherKey)).outcome, "ok");
    for (const [event, amount] of [["e-2", 802], ["e-3", 700]]) {
      assert.equal(await settle(other.reference, event, "succeeded", amount, "SAR"), "mismatch");
      assert.deepEqual([await problems(other.id), (await sendBack(event)).outcome], [[["only_at_company", event]], "conflict"]);
    }
    assert.deepEqual([await refunds(other.id), await late(other.id)], [[{ key: otherKey, amount: 801, state: "elsewhere" }], undefined]);

    // A late payment has its own step.
    const slow = await started();
    await settle(slow.reference, "e-4", "failed", 700, "SAR");
    await settle(slow.reference, "e-5", "succeeded", 700, "SAR");
    assert.equal(await told("late:" + slow.id, "failed"), "ok");
    assert.deepEqual([await hand(slow.id), (await elsewhere("late:" + slow.id)).outcome], [[["refund_refused", false]], "conflict"]);
    assert.equal((await ask(b, "money_return_late($1,1)", [slow.id])).outcome, "ok");
  });

  await t.test("another amount goes back when staff say so, and then it buys nothing", async () => {
    const { id, reference } = await started();
    await over(id);
    const key = "other:" + id;
    /** A line without a button: the only button there is would not do it either. */
    async function onlyAtCompany(event, why) {
      assert.deepEqual(await problems(id), [["only_at_company", event]], why);
      assert.equal((await sendBack(event)).outcome, "conflict", why);
    }
    assert.equal(await settle(reference, "o-0", "succeeded", 0, "SAR"), "mismatch");
    await onlyAtCompany("o-0", "nothing came, so nothing can go back");
    for (const [event, state, amount, currency] of [["o-1", "failed", 801, "SAR"],
      ["o-2", "succeeded", 801, "SAR"], ["o-3", "failed", 900, "USD"], ["o-3", "succeeded", 900, "USD"]])
      assert.equal(await settle(reference, event, state, amount, currency), "mismatch");
    assert.deepEqual((await troubles(id)).map(({ problem, eventId, provider, amountMinor, currency }) =>
      [problem, eventId, provider, amountMinor, currency]), [["other_amount", "o-3", "test", 900, "USD"]], "the company's last word");
    for (const [event, outcome] of [["o-0", "conflict"], ["o-1", "conflict"], ["end-1", "conflict"], ["o-unknown", "missing"]])
      assert.equal((await sendBack(event)).outcome, outcome, event);
    const asked = { outcome: "ok", refund: { key, state: "waiting", amountMinor: 900, currency: "USD" } };
    for (const press of ["once", "twice"]) assert.deepEqual(await sendBack("o-3"), asked, press);
    assert.equal((await sendBack("o-2")).outcome, "conflict", "one payment goes back once");
    assert.deepEqual(await problems(id), []);

    // Our amount after all: sold, or late and sent back, it would be one payment that counts twice.
    assert.equal(await settle(reference, "o-4", "succeeded", 700, "SAR"), "mismatch");
    await onlyAtCompany("o-4", "the other amount is on its way");
    assert.deepEqual(await nextRefund(), { key, reference, amountMinor: 900, currency: "USD", refundReference: null });
    assert.equal(await told(key, "succeeded"), "ok");
    assert.equal(await settle(reference, "o-5", "succeeded", 700, "SAR"), "mismatch");
    assert.deepEqual(await refunds(id), [{ key, amount: 900, state: "succeeded" }]);
    await onlyAtCompany("o-5", "the other amount went back");
  });

  await t.test("another amount that the company refuses to send back stops nothing", async () => {
    const { id, reference } = await started();
    const key = "other:" + id;
    assert.equal(await settle(reference, "q-1", "succeeded", 801, "SAR"), "mismatch");
    await over(id);
    assert.equal((await sendBack("q-1")).outcome, "ok");
    assert.equal(await told(key, "failed"), "ok");
    assert.deepEqual(await problems(id), [["refund_refused", key]], "one line for one problem");
    assert.equal((await sendBack("q-1")).outcome, "conflict", "money_refund_again is for this");
    // It named the amount wrongly, and that is why it refused.
    assert.equal(await settle(reference, "q-2", "succeeded", 802, "SAR"), "mismatch");
    assert.deepEqual((await sendBack("q-2")).refund, { key: key + ":again-1", state: "waiting", amountMinor: 802, currency: "SAR" });
    assert.equal(await settle(reference, "q-1-again", "succeeded", 801, "SAR"), "mismatch");
    assert.deepEqual(await problems(id), [["only_at_company", "q-1-again"]], "the first amount again, the second on its way");
    assert.equal(await told(key + ":again-1", "failed"), "ok");
    assert.deepEqual(await problems(id), [["other_amount", "q-1-again"], ["refund_refused", key + ":again-1"]], "now either can go back");
    assert.equal(await settle(reference, "q-3", "succeeded", 700, "SAR"), "conflict", "ours came after all, too late");
    assert.deepEqual([await status(id), await late(id)], ["expired", "to_return"]);
    assert.equal(await told("late:" + id, "succeeded"), "ok", "and it goes back");
    for (const answer of [await again(key + ":again-1"), await sendBack("q-2")]) assert.equal(answer.outcome, "conflict");
    assert.deepEqual(await problems(id), []);
  });

  await t.test("staff see what nobody answered, by its age", async () => {
    const { id, key } = await cancelled();
    const asked = hours => admin("UPDATE souqak.payment_refunds SET asked_at=now()-make_interval(hours=>$2) WHERE key=$1", [key, hours]);
    await asked(23);
    assert.deepEqual(await problems(id), []);
    await asked(25);
    assert.deepEqual(await problems(id), [["refund_unanswered", key]], "also when nobody ever tried");
    assert.equal(await told(key, "waiting"), "ok");
    assert.deepEqual(await problems(id), [], "a slow bank is no trouble while the company answers");
    await admin("UPDATE souqak.payment_refunds SET answered_at=now()-interval '25 hours' WHERE key=$1", [key]);
    assert.deepEqual(await problems(id), [["refund_unanswered", key]], "and then nothing for a day");
    assert.equal(await told(key, "succeeded"), "ok");
    assert.deepEqual(await problems(id), []);

    const { id: open, reference } = await started();
    const begun = hours => admin("UPDATE souqak.shopper_order_payments SET started_at=now()-make_interval(hours=>$2) WHERE order_id=$1", [open, hours]);
    await begun(71);
    assert.deepEqual(await problems(open), [], "we still ask");
    await begun(73);
    assert.deepEqual((await troubles(open)).map(({ at, ...rest }) => [typeof at, rest]), [["string", { problem: "payment_unanswered",
      orderId: open, provider: "test", reference, amountMinor: 700, currency: "SAR", key: null, eventId: null, byHand: false }]]);
    for (const known of [reference, "pay-unknown"]) assert.equal(await settle(known, "s-0", "waiting", 700, "SAR"), "waiting");
    assert.deepEqual(await problems(open), [], "still open on the last day: the shopper only closed the page");
    await admin("UPDATE souqak.shopper_order_payments SET answered_at=started_at+interval '1 day' WHERE order_id=$1", [open]);
    assert.deepEqual(await problems(open), [["payment_unanswered", null]], "nothing on the last day");
    assert.equal(await settle(reference, "s-1", "succeeded", 1, "SAR"), "mismatch");
    assert.deepEqual(await problems(open), [], "its order still waits, so ours can come");
    assert.equal(await settle(reference, "s-2", "abandoned", 700, "SAR"), "ok");
  });

  await t.test("many payments without an answer do not hide a refused refund", async () => {
    const { id, key } = await cancelled();
    assert.equal(await told(key, "failed"), "ok");
    await admin("UPDATE souqak.payment_refunds SET asked_at=now()-interval '9 days' WHERE key=$1", [key]);
    await admin(`WITH copies AS (
        INSERT INTO souqak.shopper_orders SELECT (jsonb_populate_record(o, jsonb_build_object('request_key', gen_random_uuid(),
          'id', 'ord-000000-' || to_char(n, 'FM00000000')))).* FROM souqak.shopper_orders o, generate_series(1,101) n
        WHERE o.id=$1 RETURNING id)
      INSERT INTO souqak.shopper_order_payments
        (order_id, provider, method, amount_minor, status, ended_at, reference, page_url, next_look_at, started_at)
      SELECT id, 'test', 'card', 700, 'expired', now(), 'pay-' || id, 'x', now(), now()-interval '4 days' FROM copies`, [id]);
    const { troubles: all } = await ask(b, "money_payment_troubles()");
    assert.equal(all.filter(({ problem }) => problem === "payment_unanswered").length, 100);
    assert.deepEqual(await problems(id), [["refund_refused", key]]);
  });

  await t.test("a payment nobody told us about is looked up, also after its order ran out", async () => {
    const { id, reference } = await started();
    const next = async () => (await pays("next_payment_to_look_up('test')")).payment;
    assert.equal(await next(), null, "not at once");
    await overdue(id);
    await ask(a, "expire_unpaid_orders(20)");
    const second = await started();
    await admin(`UPDATE souqak.shopper_order_payments SET next_look_at=now()-CASE order_id WHEN $1 THEN interval '2 seconds' ELSE interval '1 second' END
      WHERE order_id IN ($1,$2)`, [id, second.id]);
    assert.deepEqual([await next(), await next(), await next()], [{ reference }, { reference: second.reference }, null],
      "one at a time, and the next turn comes later");
    assert.equal(await settle(reference, "u-1", "abandoned", 700, "SAR"), "conflict");
    assert.equal(await settle(second.reference, "u-2", "abandoned", 700, "SAR"), "ok");
    assert.equal((await ask(a, "begin_payment($1,'test')", [id])).outcome, "conflict", "the order is over");
  });

  await t.test("two stores: each cancelled part goes back by itself", async () => {
    const { id, reference } = await started(["shop-a-cup", "shop-b-cup"], 1400);
    assert.equal(await settle(reference, "t-1", "succeeded", 1400, "SAR"), "ok");
    for (const store of ["shop-a", "shop-b"]) {
      const { revision } = (await ask(a, "read_order($1)", [id])).order.stores.find(part => part.merchantId === store);
      assert.equal((await ask(a, "cancel_order($1,$2,$3)", [id, store, revision])).outcome, "ok");
    }
    const back = await refunds(id);
    assert.deepEqual(back, ["shop-a", "shop-b"].map(store => ({ key: `refund:cancel:${id}:${store}`, amount: 700, state: "waiting" })));
    for (const { key } of back) assert.equal(await told(key, "succeeded"), "ok");
  });

  await t.test("nothing to pay: paid at once, and no company hears of it", async () => {
    const parcel = price => admin("UPDATE souqak.delivery_services SET price_minor=$1 WHERE name='express'", [price]);
    await parcel(0);
    await admin(`INSERT INTO souqak.coupons SELECT * FROM jsonb_populate_record(NULL::souqak.coupons, '{"id":"c-all",
      "merchant_id":"shop-a","name":"All","code":"ALL","kind":"amount","value":100000,"currency":"SAR",
      "every_product":true,"starts_on":"2026-01-01","ends_on":"2099-12-31","state":"active","revision":1,
      "created_at":"2026-01-01"}')`);
    const id = await order(["shop-a-cup"], "ALL");
    assert.deepEqual(await ask(a, "begin_payment($1,'test')", [id]), { outcome: "ok", payment: { paid: true, url: null } });
    assert.equal(await status(id), "paid");
    assert.equal((await ask(a, "begin_payment($1,'test')", [id])).outcome, "conflict", "pressed twice");
    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
    assert.deepEqual(await refunds(id), []);
    await parcel(599);
  });

  await t.test("a payment belongs to one company", async () => {
    const { id, reference } = await started();
    assert.equal((await ask(a, "begin_payment($1,'second')", [id])).outcome, "conflict");
    for (const name of ["simulated", "none", "Test", "", null])
      assert.equal((await ask(a, "begin_payment($1,$2)", [id, name])).outcome, "invalid", name);
    assert.equal((await pays("settle_payment('second',$1,'c-1','succeeded',700,'SAR')", reference)).outcome, "missing");
    assert.equal((await pays("payment_started($1,'second','x','y')", id)).outcome, "missing");
    assert.equal((await pays("payment_started($1,'test','x','y')", id)).outcome, "conflict");
    assert.equal(await settle(reference, "c-2", "abandoned", 700, "SAR"), "ok");
  });

  await t.test("from the basket to paid through the routes: the order names the company, and only its notice pays", async t => {
    t.mock.method(console, "log", () => {});
    const [key, secret] = ["example-key", "example-secret"];
    const database = { query: async (sql, values) => ({ rows: await admin(sql, values, "payments_login") }) };
    const person = { accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) };
    // In place of the app: only the address for notices.
    const app = createServer(async (request, response) => {
      const body = Buffer.concat(await request.toArray());
      const answer = await notice(new Request(origin + request.url, { method: "POST", headers: request.headers, body }), "test");
      response.writeHead(answer.status).end(await answer.text());
    });
    await once(app.listen(0, "127.0.0.1"), "listening");
    const company = createTestPaymentCompany({ key, secret, pauses: [] });
    t.after(() => { app.close(); return company.close(); });
    const origin = `http://127.0.0.1:${app.address().port}`;
    const payment = testPaymentCompany({ url: `http://127.0.0.1:${await company.listen()}`, key, noticeSecret: secret }, origin);
    const open = async () => ({ payment, database });
    const notice = createPaymentNotices(open);
    const start = createPaymentStart(async () => person, origin, open);
    const routes = createShopperOrders(async () => person, origin, async () => payment.name);
    const send = async (work, body) => {
      const response = await work(new Request(origin + "/api/shopper/orders", { method: body ? "POST" : "GET",
        headers: { host: new URL(origin).host, origin, "content-type": "application/json" }, body: body && JSON.stringify(body) }));
      return [response.status, await response.json()];
    };

    await admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");
    const { revision } = await basket.read(a.session);
    const selection = await basket.select(a.session, "shop-a-cup");
    await basket.write(a.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 1, selection });
    const choice = { delivery: "express", method: "card", address };
    const [, { result: review }] = await send(routes.review, choice);
    assert.equal(review.payment, "test");
    const wanted = { ...choice, key: randomUUID(), review: review.review };
    const [placed, { result: made }] = await send(routes.place, wanted);
    assert.deepEqual([placed, made?.status], [200, "awaiting_payment"]);
    const { id } = made;
    const stored = async () => (await one("SELECT provider FROM souqak.shopper_order_payments WHERE order_id=$1", [id])).provider;
    assert.equal(await stored(), "simulated", "the database does not know the company yet");
    const [, { result: read }] = await send(request => routes.read(request, id));
    const [, { result: attempt }] = await send(request => routes.attempt(request, wanted.key));
    const [, { result: list }] = await send(routes.list);
    const [again, { order: earlier }] = await send(routes.place, { ...wanted, key: randomUUID() });
    assert.equal(again, 409);
    // The page sends the person to the company only when the order does not say "simulated".
    assert.deepEqual([made, read, attempt, list.orders.find(order => order.id === id), earlier].map(order => order.payment.provider),
      Array(5).fill("test"));
    assert.deepEqual(await send(request => routes.pay(request, id), { result: "succeeded" }), [503, { error: "payment_closed" }]);

    const [opened, { result: { url } }] = await send(request => start(request, id), {});
    assert.deepEqual([opened, await stored(), await status(id)], [200, "test", "awaiting_payment"]);
    await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action: "paid" }) });
    await company.quiet();
    const [, { result: paid }] = await send(request => routes.read(request, id));
    assert.deepEqual([paid.status, paid.payment.provider, paid.payment.status], ["new", "test", "succeeded"]);
  });

  await t.test("the whole way with the test company: paid, found, cancelled, refused, asked again, back", async t => {
    t.mock.method(console, "log", () => {});
    const [key, secret] = ["example-key", "example-secret"];
    const company = createTestPaymentCompany({ key, secret, pauses: [] });
    const url = `http://127.0.0.1:${await company.listen()}`;
    t.after(() => company.close());
    // Nothing listens at this address, so no notice arrives.
    const origin = "http://127.0.0.1:9";
    const payment = testPaymentCompany({ url, key, noticeSecret: secret }, origin);
    const database = { query: async (sql, values) => ({ rows: await admin(sql, values, "payments_login") }) };
    const person = { accountId: a.id, query: (sql, values) => db.query({ personId: a.id }, sql, values) };

    const id = await order();
    const { value } = await startPayment(person, id, { payment, database, origin });
    const response = await fetch(value.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action: "refund-refused" }) });
    assert.equal(response.headers.get("location"), `${origin}/checkout/payment/${id}`);
    await company.quiet();
    assert.equal(await status(id), "awaiting_payment");
    await admin("UPDATE souqak.shopper_order_payments SET next_look_at=now() WHERE order_id=$1", [id]);
    assert.deepEqual(await lookUpPayments(payment, database), { done: 1, unclear: 0 });
    assert.equal(await status(id), "paid");

    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
    assert.deepEqual(await sendRefunds(payment, database), { done: 1, unclear: 0 });
    const [refused] = await troubles(id);
    assert.equal(refused.problem, "refund_refused");
    assert.equal((await again(refused.key)).outcome, "ok");
    assert.deepEqual(await sendRefunds(payment, database), { done: 1, unclear: 0 });
    assert.deepEqual((await refunds(id)).map(({ state }) => state), ["failed", "succeeded"]);
    assert.deepEqual(await troubles(id), []);

    // A bank that takes its time: sent once, and then only asked about.
    const slow = await order();
    const opened = await startPayment(person, slow, { payment, database, origin });
    await fetch(opened.value.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action: "refund-waits" }) });
    await company.quiet();
    await admin("UPDATE souqak.shopper_order_payments SET next_look_at=now() WHERE order_id=$1", [slow]);
    assert.deepEqual(await lookUpPayments(payment, database), { done: 1, unclear: 0 });
    assert.equal((await ask(a, "cancel_order($1,NULL,NULL)", [slow])).outcome, "ok");
    const sent = [], states = [];
    const counted = { ...payment, refund: wanted => { sent.push(wanted.key); return payment.refund(wanted); } };
    for (let turn = 0; turn < 4; turn++) {
      await admin("UPDATE souqak.payment_refunds SET next_try_at=now() WHERE order_id=$1", [slow]);
      assert.deepEqual(await sendRefunds(counted, database), { done: 1, unclear: 0 });
      states.push((await refunds(slow))[0].state);
    }
    assert.deepEqual([states, sent.length], [["waiting", "waiting", "waiting", "succeeded"], 1]);
  });
});
