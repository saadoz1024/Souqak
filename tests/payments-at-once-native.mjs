// Two hands on the same money at the same moment. The embedded database has one connection and cannot show this.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/payments-at-once-native.mjs
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { startServer } from "./fixtures/native-server.mjs";

test("one payment never goes back twice", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  await admin("INSERT INTO souqak.staff VALUES ($1,true,ARRAY['staff.money.read','staff.money.manage'])", [b.id]);
  // The staff page brings this line with its server code. Until then nobody holds these three.
  await admin(`GRANT EXECUTE ON FUNCTION souqak.money_payment_troubles(), souqak.money_refund_again(text),
    souqak.money_return_other_amount(text,text) TO sq_app`);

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
  async function overlap([first, firstCall, ...firstValues], second) {
    let save, worked;
    const maySave = new Promise(resolve => { save = resolve; });
    const answered = new Promise(resolve => { worked = resolve; });
    const saved = first(async query => {
      worked(await answer(query, firstCall, firstValues));
      await maySave;
    });
    const before = await Promise.race([answered, saved]);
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
    return [before.outcome, (await after).outcome, waited];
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

  await t.test("sent back as another amount, and bought with ours", async () => {
    const first = await started();
    assert.equal((await now(...settle(first, "e-1", "succeeded", 801))).outcome, "mismatch");
    assert.deepEqual(await overlap(sendBack(first), settle(first, "e-2", "succeeded")), ["ok", "mismatch", true]);
    const second = await started();
    assert.equal((await now(...settle(second, "e-1", "succeeded", 801))).outcome, "mismatch");
    assert.deepEqual(await overlap(settle(second, "e-2", "succeeded"), sendBack(second)), ["ok", "conflict", true]);
    assert.deepEqual(await tries(second), []);

    // The same after the company refused to send the other amount back.
    for (const ours of ["second", "first"]) {
      const id = await started();
      await now(...settle(id, "e-1", "succeeded", 801));
      assert.equal((await now(...sendBack(id))).outcome, "ok");
      assert.equal((await now(server, "settle_refund($1,'ref','failed')", "other:" + id)).outcome, "ok");
      const both = [again(id, "other:"), settle(id, "e-2", "succeeded")];
      if (ours === "first") both.reverse();
      assert.deepEqual(await overlap(...both), ["ok", ours === "first" ? "conflict" : "mismatch", true]);
      assert.deepEqual(await tries(id), ours === "first" ? ["failed"] : ["failed", "waiting"]);
    }
  });

  await t.test("two workers take two refunds, without waiting for each other", async () => {
    await admin("UPDATE souqak.payment_refunds SET next_try_at=now()-interval '1 minute' WHERE state='waiting'");
    const due = await one("SELECT count(*)::int AS n FROM souqak.payment_refunds WHERE state='waiting'");
    assert.equal(due.n, 4);
    assert.deepEqual(await overlap([server, "next_refund('test')"], [server, "next_refund('test')"]), ["ok", "ok", false]);
    assert.deepEqual((await admin("SELECT tries FROM souqak.payment_refunds WHERE state='waiting' ORDER BY tries")).map(({ tries }) => tries), [0, 0, 1, 1]);
  });
});
