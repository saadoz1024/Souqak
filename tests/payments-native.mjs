// Payments, refunds and the notices about them on a real PostgreSQL, with the three logins of a server: the website
// (sq_app), the payments login and the worker. The test payment company runs as its own process and its buttons are
// pressed over HTTP. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/payments-native.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createOutbox } from "../lib/server/outbox.ts";
import { createPaymentNotices, lookUpPayments, sendRefunds, signTestNotice, startPayment, testPaymentCompany }
  from "../lib/server/payments.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { startServer } from "./fixtures/native-server.mjs";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const tool = fileURLToPath(new URL("../tools/test-payment-company.mjs", import.meta.url));

/** The company in a process of its own, on a free port. */
async function startCompany(t, key, noticeSecret) {
  const child = spawn(process.execPath, [tool], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, PORT: "0",
    SOUQAK_PAYMENT_KEY: key, SOUQAK_PAYMENT_NOTICE_SECRET: noticeSecret, TEST_PAYMENT_LATE_SECONDS: "0.3" } });
  t.after(() => child.kill("SIGKILL"));
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), "line"),
    once(child, "exit").then(([code]) => { throw Error(`The test payment company ended with ${code}`); })]);
  return { child, url: `http://127.0.0.1:${line.match(/port (\d+)/)[1]}` };
}

test("payments with the three logins of a server", { timeout: 120_000 }, async t => {
  const { admin, auth, a, b, db, connection } = await startServer(t, { simulatedPayment: false });
  for (const [login, group] of [["payments_login", "sq_payments"], ["worker_login", "sq_worker"]])
    await admin(`CREATE ROLE ${login} LOGIN PASSWORD '${connection.password}' IN ROLE ${group}`);
  t.mock.method(console, "warn", () => {}); // One line for each notice that did not end in "ok".
  const pools = ["payments_login", "worker_login"].map(user => new pg.Pool({ ...connection, user, max: 4 }));
  const [money, worker] = pools.map(pool => ({ query: (sql, values) => pool.query(sql, values) }));

  // The app: the address that the company calls, over real HTTP.
  const replies = [];
  let notices;
  const app = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const answer = await notices(new Request(`http://app${request.url}`, { method: "POST", headers: request.headers,
      body: Buffer.concat(chunks) }), request.url.split("/")[3]);
    replies.push(answer.status);
    response.writeHead(answer.status).end(await answer.text());
  }).listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => { app.closeAllConnections(); app.close(); });

  try {
    // All connections open now. Otherwise the first of several calls "at once" is over before the others have one.
    await Promise.all(pools.flatMap(pool => [1, 2, 3, 4].map(() => pool.query("SELECT pg_sleep(0.1)"))));
    const origin = `http://127.0.0.1:${app.address().port}`;
    const key = randomUUID(), noticeSecret = randomUUID();
    const company = await startCompany(t, key, noticeSecret);
    const payment = testPaymentCompany({ url: company.url, key, noticeSecret }, origin);
    notices = createPaymentNotices(payment, money);

    // Person b buys, person a works in shop-a and hears of its orders. Both have a confirmed mail address.
    await admin("UPDATE souqak.memberships SET permissions = permissions || '{vendor.order.read}' WHERE user_id=$1", [a.id]);
    for (const [name, { id }] of Object.entries({ vendor: a, buyer: b })) {
      const mail = `${name}@example.com`;
      await admin(`INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p) VALUES ($1,$2,$3,$4,32768,8,1)`,
        [id, createHash("sha256").update(mail).digest("hex"), Buffer.alloc(16), Buffer.alloc(64)]);
      await admin("UPDATE souqak.shopper_profiles SET email=$2, language='en' WHERE account_id=$1", [id, mail]);
    }
    const person = { accountId: b.id, query: (sql, values) => db.query({ personId: b.id }, sql, values) };
    const ask = async (call, values = []) => (await person.query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    const one = async (sql, values) => (await admin(sql, values))[0];
    const address = { id: randomUUID(), revision: "1" };
    assert.equal((await ask("add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify(home)])).outcome, "ok");
    const basket = createShopperBasket(auth, () => true, db.forAccount());
    const choice = JSON.stringify({ delivery: "express", method: "card", address });

    /** An unpaid order of one cup, 101 and 599 for the parcel, whose payment the company has opened. */
    async function order() {
      await admin("UPDATE inventory.stock SET on_hand=7+held, revision=revision+1");
      const { revision } = await basket.read(b.session);
      await basket.write(b.session, revision, { type: "quantity", slug: "shop-a-cup", quantity: 1,
        selection: await basket.select(b.session, "shop-a-cup") });
      const { review } = await ask("review_checkout($1::jsonb)", [choice]);
      const placed = await ask("place_order($1,$2,$3::jsonb)", [randomUUID(), review.review, choice]);
      assert.equal(placed.outcome, "ok", JSON.stringify(placed));
      const { id } = placed.order;
      const started = await startPayment(person, id, { payment, database: money, origin, returnPath: `/orders/${id}` });
      assert.ok(started.ok, JSON.stringify(started));
      const { reference } = await one("SELECT reference FROM souqak.shopper_order_payments WHERE order_id=$1", [id]);
      const press = action => fetch(started.value.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action }) });
      /** A notice as the company would send it. Answers with the status. */
      const tell = async (event, status) => {
        const body = JSON.stringify({ event, payment: reference, status, amount: 700, currency: "SAR" }), time = String(Date.now());
        return (await fetch(`${origin}/api/payments/test/notice`, { method: "POST", body, headers: { "x-test-payment-time": time,
          "x-test-payment-signature": signTestNotice(noticeSecret, time, body) } })).status;
      };
      return { id, press, tell };
    }
    /** The answers that the company got, once there are so many. */
    async function answered(count) {
      for (let turn = 0; replies.length < count && turn < 500; turn++) await delay(10);
      return replies.splice(0);
    }
    const seen = async id => {
      const { status } = await one("SELECT status FROM souqak.shopper_orders WHERE id=$1", [id]);
      const events = await admin("SELECT result, outcome FROM souqak.payment_events WHERE order_id=$1 ORDER BY received_at", [id]);
      const back = await admin("SELECT key, amount_minor::int AS amount FROM souqak.payment_refunds WHERE order_id=$1", [id]);
      const { sales } = await one("SELECT count(*)::int AS sales FROM money.events WHERE order_id=$1 AND kind='sale'", [id]);
      return { status, events: events.map(event => `${event.result} ${event.outcome}`), sales,
        back: back.map(({ key: name, amount }) => `${name.split(":")[0]} ${amount}`) };
    };
    const runOut = id => admin("UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [id]);

    for (const [button, codes, status, events, sales = 0] of [
      ["paid", [200], "paid", ["succeeded ok"], 1],
      ["failed", [200], "payment_failed", ["failed ok"]],
      ["given-up", [200], "abandoned", ["abandoned ok"]],
      ["twice", [200, 200], "paid", ["succeeded ok"], 1],
    ]) {
      await t.test(`button ${button}`, async () => {
        const { id, press } = await order();
        const response = await press(button);
        assert.deepEqual([response.status, response.headers.get("location")], [303, `${origin}/orders/${id}`]);
        assert.deepEqual(await answered(codes.length), codes);
        assert.deepEqual(await seen(id), { status, events, sales, back: [] });
      });
    }

    await t.test("button wrong-signature: refused, and the real payment still counts", async () => {
      const { id, press } = await order();
      assert.match(await (await press("wrong-signature")).text(), /HTTP 401/);
      assert.deepEqual(await answered(1), [401]);
      assert.deepEqual(await seen(id), { status: "awaiting_payment", events: [], sales: 0, back: [] });
      await press("paid");
      assert.deepEqual(await answered(1), [200]);
      assert.equal((await seen(id)).status, "paid");
    });

    await t.test("button wrong-amount: nothing is sold, and only staff can solve it", async () => {
      const { id, press } = await order();
      await press("wrong-amount");
      assert.deepEqual(await answered(1), [200]);
      const now = { status: "awaiting_payment", events: ["succeeded mismatch"], sales: 0, back: [] };
      assert.deepEqual(await seen(id), now);
      await runOut(id);
      await ask("expire_unpaid_orders(20)");
      assert.deepEqual(await seen(id), { ...now, status: "expired" }, "the company keeps the money until somebody looks");
    });

    await t.test("button no-notice: only our own question finds the money", async () => {
      const { id, press } = await order();
      await press("no-notice");
      assert.deepEqual(await lookUpPayments(payment, money), { done: 0, unclear: 0 }, "not at once");
      await admin("UPDATE souqak.shopper_order_payments SET next_look_at=now() WHERE order_id=$1", [id]);
      assert.deepEqual(await lookUpPayments(payment, money), { done: 1, unclear: 0 });
      assert.deepEqual(await seen(id), { status: "paid", events: ["succeeded ok"], sales: 1, back: [] });
    });

    await t.test("button late: no sale, and the money goes back through the company", async () => {
      const { id, press } = await order();
      await press("late");
      await runOut(id);
      await ask("expire_unpaid_orders(20)");
      assert.deepEqual(await answered(1), [200]);
      assert.deepEqual(await seen(id), { status: "expired", events: ["succeeded conflict"], sales: 0, back: ["late 700"] });
    });

    // The company has the money and tells nobody. The test sends the notices, so that they arrive together.
    const outbox = mail => createOutbox({ query: worker.query, mail, sms: null });
    const mails = [];
    const mail = { ready: async () => true, async send(message) { mails.push(JSON.stringify(message)); } };

    await t.test("the same notice twelve times at once counts once", async () => {
      const { id, press, tell } = await order();
      await press("no-notice");
      assert.deepEqual(await Promise.all(Array.from({ length: 12 }, () => tell("evt-same", "paid"))), Array(12).fill(200));
      assert.deepEqual(await seen(id), { status: "paid", events: ["succeeded ok"], sales: 1, back: [] });
    });

    await t.test("yes and no at the same moment, while the worker sends: sold, or the money goes back", async () => {
      const ends = { sold: 0, back: 0 };
      for (let round = 0; round < 12; round++) {
        const { id, press, tell } = await order();
        await press("no-notice");
        const words = round % 2 ? ["paid", "declined"] : ["declined", "paid"];
        const [first, second] = await Promise.all([
          ...words.map(word => tell(`${word}-${round}`, word)), outbox(mail).sendDue({ most: 5 })]);
        assert.deepEqual([first, second], [200, 200]);
        const { status, sales, back } = await seen(id);
        if (status === "paid") ends.sold++;
        else ends.back++;
        assert.deepEqual([status, sales, back], status === "paid" ? ["paid", 1, []] : ["payment_failed", 0, ["late 700"]]);
      }
      t.diagnostic(`sold ${ends.sold}, given back ${ends.back}`);
    });

    await t.test("a yes at the moment when the time runs out: no sale, no deadlock, the money goes back", async () => {
      for (let round = 0; round < 12; round++) {
        const { id, press, tell } = await order();
        await press("no-notice");
        await runOut(id);
        const [code] = await Promise.all([tell(`over-${round}`, "paid"), ask("expire_unpaid_orders(20)")]);
        assert.equal(code, 200);
        assert.deepEqual(await seen(id), { status: "expired", events: ["succeeded conflict"], sales: 0, back: ["late 700"] });
      }
    });

    await t.test("three workers send the refunds, and the company is asked once for each", async () => {
      const { id } = await one("SELECT id FROM souqak.shopper_orders WHERE status='paid' ORDER BY paid_at LIMIT 1");
      assert.equal((await ask("cancel_order($1,NULL,NULL)", [id])).outcome, "ok");
      const { waiting } = await one("SELECT count(*)::int AS waiting FROM souqak.payment_refunds WHERE state='waiting'");
      const asked = [];
      const counted = { ...payment, refund: request => { asked.push(request.key); return payment.refund(request); } };
      const rounds = await Promise.all([1, 2, 3].map(() => sendRefunds(counted, money, 100)));
      assert.equal(rounds.reduce((sum, round) => sum + round.done, 0), waiting);
      assert.deepEqual([asked.length, new Set(asked).size], [waiting, waiting]);
      assert.deepEqual(await admin("SELECT DISTINCT state FROM souqak.payment_refunds"), [{ state: "succeeded" }]);
      assert.deepEqual(await admin("SELECT DISTINCT state FROM souqak.late_payments"), [{ state: "returned" }]);
      assert.deepEqual(await admin("SELECT * FROM money.differences()"), []);
    });

    await t.test("each notice about these payments leaves once, with three senders", async () => {
      await Promise.all([1, 2, 3].map(() => outbox(mail).sendDue({ most: 1000 })));
      const rows = await admin("SELECT channel, state, count(*)::int AS n FROM souqak.simulated_outbox GROUP BY 1, 2 ORDER BY 1, 2");
      const sent = rows.find(row => row.channel === "email");
      assert.deepEqual([sent.state, sent.n, new Set(mails).size], ["sent", mails.length, mails.length]);
      assert.deepEqual(rows.filter(row => row.channel === "push").map(row => row.state), ["off"]);
      const titles = Object.groupBy(mails.map(text => JSON.parse(text)), message => `${message.to.split("@")[0]}: ${message.subject}`);
      t.diagnostic(Object.entries(titles).map(([title, list]) => `${title} ×${list.length}`).join(", "));
      for (const wanted of ["buyer: Payment came after the order had ended", "vendor: New order"]) assert.ok(titles[wanted], wanted);
    });

    await t.test("SIGTERM ends the company", async () => {
      assert.deepEqual(await (await fetch(company.url + "/health")).json(), { ok: true });
      company.child.kill("SIGTERM");
      assert.deepEqual(await once(company.child, "exit"), [0, null]);
      await assert.rejects(fetch(company.url + "/health"));
    });
  } finally {
    await Promise.all(pools.map(pool => pool.end())); // Before the server stops.
  }
});
