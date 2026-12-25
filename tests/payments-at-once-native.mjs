// Two hands on the same money at the same moment. The embedded database has one connection and cannot show this.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/payments-at-once-native.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { startServer } from "./fixtures/native-server.mjs";

test("one payment never goes back twice", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  await admin("INSERT INTO souqak.staff VALUES ($1,true,ARRAY['staff.money.read','staff.money.manage'])", [b.id]);

  const password = randomBytes(16).toString("hex");
  await admin(`CREATE ROLE payments_login LOGIN PASSWORD '${password}' IN ROLE sq_payments`);
  const { port } = await one("SELECT inet_server_port() AS port");
  const pool = new pg.Pool({ host: "127.0.0.1", port, database: "postgres", ssl: false, user: "payments_login", password, max: 2 });
  t.after(() => pool.end());

  /** Who acts: each does its work in one transaction on a connection of its own. */
  const staff = work => db.transaction({ personId: b.id }, work);
  async function server(work) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const value = await work((sql, values) => client.query(sql, values));
      await client.query("COMMIT");
      return value;
    } finally {
      client.release(true);
    }
  }
  const answer = async (query, call, values) => (await query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  const now = (who, call, ...values) => who(query => answer(query, call, values));

  /** The first has done its work and not saved it when the second starts. Returns both answers and whether the second waited. */
  async function overlap([first, firstCall, ...firstValues], second, meanwhile = async () => {}) {
    let save, worked;
    const maySave = new Promise(resolve => { save = resolve; });
    const answered = new Promise(resolve => { worked = resolve; });
    const saved = first(async query => {
      worked(await answer(query, firstCall, firstValues));
      await maySave;
    });
    const before = await Promise.race([answered, saved]);
    await meanwhile();
    let ended = false, waited = false;
    const after = now(...second).finally(() => { ended = true; });
    after.catch(() => {});
    for (let tries = 0; tries < 100 && !waited && !ended; tries++) {
      waited = (await one("SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename=ANY($1) AND wait_event_type='Lock'",
        [["souqak_app", "payments_login"]])).n > 0;
      if (!waited) await delay(10);
    }
    save();
    await saved;
    return [...[before, await after].map(answer => answer.outcome ?? answer), waited];
  }

  let number = 0;
  /** An order without lines that waits for the company's word about 700. */
  async function started() {
    const id = `ord-000000-${String(++number).padStart(8, "0")}`;
    await admin("UPDATE souqak.shopper_orders SET status='expired' WHERE status='awaiting_payment'");
    await admin(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, held_until, delivery,
        ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor)
      VALUES ($1,$2,gen_random_uuid(),'x',1,now()+interval '15 minutes','standard','{}','{}',700,0,0,0,0,700)`, [id, a.id]);
    await admin(`INSERT INTO souqak.shopper_order_payments (order_id, provider, method, amount_minor, reference, page_url, next_look_at)
      VALUES ($1,'test','card',700,$1,'x',now())`, [id]);
    return id;
  }
  const settle = (id, event, state, amount = 700) => [server, "settle_payment('test',$1,$2,$3,$4,'SAR')", id, event + id, state, amount];
  /** Money that came too late, and the company refused to send it back. */
  async function refused() {
    const id = await started();
    await now(...settle(id, "e-1", "failed"));
    await now(...settle(id, "e-2", "succeeded"));
    assert.equal((await now(server, "settle_refund($1,'ref','failed')", "late:" + id)).outcome, "ok");
    return id;
  }
  const byHand = id => [staff, "money_return_late($1,1)", id];
  const again = (id, source = "late:") => [staff, "money_refund_again($1)", source + id];
  const sendBack = id => [staff, "money_return_other_amount('test',$1)", "e-1" + id];
  const tries = async id => (await admin("SELECT state FROM souqak.payment_refunds WHERE order_id=$1 ORDER BY again", [id])).map(({ state }) => state);

  await t.test("by hand and through the company", async () => {
    const first = await refused();
    assert.deepEqual(await overlap(byHand(first), again(first)), ["ok", "conflict", true]);
    assert.deepEqual(await tries(first), ["failed"]);
    const second = await refused();
    assert.deepEqual(await overlap(again(second), byHand(second)), ["ok", "conflict", true]);
    assert.deepEqual(await tries(second), ["failed", "waiting"]);
  });

  await t.test("asked again by two people", async () => {
    const id = await refused();
    assert.deepEqual(await overlap(again(id), again(id)), ["ok", "ok", true]);
    assert.deepEqual(await tries(id), ["failed", "waiting"]);
  });

  const over = id => admin("UPDATE souqak.shopper_orders SET status='expired' WHERE id=$1", [id]);
  await t.test("paid another way, while somebody asks again or says the same", async () => {
    const elsewhere = id => [staff, "money_refund_paid_elsewhere($1,'By bank')", "other:" + id];
    for (const [name, first, second, answers, states] of [["asked again first", id => again(id, "other:"), elsewhere, ["ok", "conflict", true], ["failed", "waiting"]],
      ["paid first", elsewhere, id => again(id, "other:"), ["ok", "conflict", true], ["elsewhere"]], ["two people", elsewhere, elsewhere, ["ok", "ok", true], ["elsewhere"]]]) {
      const id = await started();
      await over(id);
      await now(...settle(id, "e-1", "succeeded", 801));
      assert.equal((await now(...sendBack(id))).outcome, "ok");
      assert.equal((await now(server, "settle_refund($1,'ref','failed')", "other:" + id)).outcome, "ok");
      assert.deepEqual(await overlap(first(id), second(id)), answers, name);
      assert.deepEqual(await tries(id), states, name);
    }
  });

  await t.test("sent back as another amount, and bought with ours", async () => {
    const first = await started();
    assert.equal((await now(...settle(first, "e-1", "succeeded", 801))).outcome, "mismatch");
    assert.deepEqual(await overlap(sendBack(first), settle(first, "e-2", "succeeded")), ["conflict", "ok", true]);
    assert.deepEqual(await tries(first), []);
    const second = await started();
    assert.equal((await now(...settle(second, "e-1", "succeeded", 801))).outcome, "mismatch");
    assert.deepEqual(await overlap(settle(second, "e-2", "succeeded"), sendBack(second)), ["ok", "conflict", true]);
    assert.deepEqual(await tries(second), []);

    // The order is over, and the company refused to send the other amount back.
    for (const ours of ["second", "first"]) {
      const id = await started();
      await over(id);
      await now(...settle(id, "e-1", "succeeded", 801));
      assert.equal((await now(...sendBack(id))).outcome, "ok");
      assert.equal((await now(server, "settle_refund($1,'ref','failed')", "other:" + id)).outcome, "ok");
      const both = [again(id, "other:"), settle(id, "e-2", "succeeded")];
      if (ours === "first") both.reverse();
      assert.deepEqual(await overlap(...both), ours === "first" ? ["conflict", "conflict", true] : ["ok", "mismatch", true]);
      // Never both amounts: ours came too late and goes back itself, or the other amount goes back once more.
      assert.deepEqual((await admin("SELECT key, state FROM souqak.payment_refunds WHERE order_id=$1 ORDER BY again, key DESC", [id])).map(Object.values),
        [["other:" + id, "failed"], [ours === "first" ? "late:" + id : `other:${id}:again-1`, "waiting"]]);
    }
  });

  await t.test("two workers take two refunds, without waiting for each other", async () => {
    await admin("UPDATE souqak.payment_refunds SET next_try_at=now()-interval '1 minute' WHERE state='waiting'");
    const due = await one("SELECT count(*)::int AS n FROM souqak.payment_refunds WHERE state='waiting'");
    assert.equal(due.n, 5);
    assert.deepEqual(await overlap([server, "next_refund('test')"], [server, "next_refund('test')"]), ["ok", "ok", false]);
    assert.deepEqual((await admin("SELECT tries FROM souqak.payment_refunds WHERE state='waiting' ORDER BY tries")).map(({ tries }) => tries), [0, 0, 0, 1, 1]);
  });

  // From here on with orders as a shopper makes them, because the cup counts too.
  const shopper = work => db.transaction({ personId: a.id }, work);
  const address = { id: randomUUID(), revision: "1" };
  assert.equal((await now(shopper, "add_address($1,$2::jsonb,false,20)", address.id, JSON.stringify({ country: "SA", firstName: "Test",
    lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: "1", buildingType: "villa", postalCode: "12345",
    phone: "+966500000000", fullAddress: "Example street 1" }))).outcome, "ok");
  const choice = JSON.stringify({ delivery: "express", method: "card", address });
  await admin("INSERT INTO souqak.shopper_baskets (account_id) VALUES ($1) ON CONFLICT DO NOTHING", [a.id]);

  /** One cup is held for it, and with its parcel it costs 700. It waits for the company's word. */
  async function ordered() {
    await admin("UPDATE souqak.shopper_orders SET status='expired' WHERE status='awaiting_payment'");
    await admin(`INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ($1,'shop-a-cup',1,false,'shop-a-cup','shop-a',false) ON CONFLICT DO NOTHING`, [a.id]);
    const seen = await now(shopper, "review_checkout($1::jsonb)", choice);
    const placed = await now(shopper, "place_order($1,$2,$3::jsonb)", randomUUID(), seen.review?.review, choice);
    assert.equal(placed.outcome, "ok", JSON.stringify([seen, placed]));
    const { id } = placed.order;
    assert.equal((await now(shopper, "begin_payment($1,'test')", id)).payment.amountMinor, 700);
    assert.equal((await now(server, "payment_started($1,'test',$1,'x')", id)).outcome, "ok");
    return id;
  }
  const cups = async () => Object.values(await one("SELECT on_hand::int, held::int FROM inventory.stock WHERE product_id='shop-a-cup'"));
  /** How it ended, and how often each thing was written down. */
  const written = id => one(`SELECT o.status, (SELECT count(*)::int FROM souqak.payment_events e WHERE e.order_id=o.id) AS events,
      (SELECT count(*)::int FROM money.events m WHERE m.order_id=o.id AND m.kind='sale') AS sales,
      (SELECT count(*)::int FROM souqak.payment_refunds r WHERE r.order_id=o.id) AS refunds
    FROM souqak.shopper_orders o WHERE o.id=$1`, [id]);
  const runsOut = (id, seconds) =>
    admin("UPDATE souqak.shopper_orders SET held_until=clock_timestamp()+make_interval(secs=>$2) WHERE id=$1", [id, seconds]);

  await t.test("the same notice twice, in time and too late", async () => {
    for (const late of [false, true]) {
      const [here, held] = await cups();
      const id = await ordered();
      assert.deepEqual(await cups(), [here, held + 1]);
      if (late) await runsOut(id, -1);
      const notice = settle(id, "n-1", "succeeded"), answer = late ? "conflict" : "ok";
      assert.deepEqual(await overlap(notice, notice), [answer, answer, true]);
      assert.deepEqual(await written(id), late ? { status: "expired", events: 1, sales: 0, refunds: 1 }
        : { status: "paid", events: 1, sales: 1, refunds: 0 });
      assert.deepEqual(await cups(), [late ? here : here - 1, held]);
    }
  });

  await t.test("a yes while the order runs out", async () => {
    const cleanUp = [staff, "expire_unpaid_orders(20)"];
    const [here, held] = await cups();
    // The yes came in time. Before it is saved the time is over, and the clean-up passes by.
    const sold = await ordered();
    await runsOut(sold, 3);
    const over = async () => {
      while (!(await one("SELECT held_until<clock_timestamp() AS over FROM souqak.shopper_orders WHERE id=$1", [sold])).over) await delay(50);
    };
    assert.deepEqual(await overlap(settle(sold, "n-1", "succeeded"), cleanUp, over), ["ok", 0, false]);
    assert.equal(await now(...cleanUp), 0, "nor afterwards");
    assert.deepEqual(await written(sold), { status: "paid", events: 1, sales: 1, refunds: 0 });
    assert.deepEqual(await cups(), [here - 1, held]);

    // The clean-up was first: the cup is free again, and the money goes back.
    const ended = await ordered();
    await runsOut(ended, -1);
    assert.deepEqual(await overlap(cleanUp, settle(ended, "n-1", "succeeded")), [1, "conflict", true]);
    assert.deepEqual(await written(ended), { status: "expired", events: 1, sales: 0, refunds: 1 });
    assert.deepEqual(await cups(), [here - 1, held]);
  });
});
