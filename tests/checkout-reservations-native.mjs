import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { openTestPeople } from "./fixtures/test-people.mjs";

const host = "127.0.0.1";
const product = "shop-a-cup";
const reviewPath = "/api/shopper/checkout";
const orderPath = "/api/shopper/orders";
const addressFields = {
  country: "SA", firstName: "Fixture", lastName: "Shopper", region: "riyadh", city: "Riyadh",
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1",
};

test("checkout reserves the last unit once and releases it on abandonment or expiry", { timeout: 150_000 }, async t => {
  assert.ok(process.env.SOUQAK_PG_BIN, "Native PostgreSQL is required");
  assert.equal(process.env.SOUQAK_PREVIEW_MODE, undefined);
  await using cleanup = new AsyncDisposableStack();
  let handle;
  const server = createServer((req, res) => handle ? handle(req, res) : res.writeHead(503).end());
  server.listen(0, host);
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://${host}:${port}`;
  const closeServer = async () => {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  };
  cleanup.defer(closeServer);
  const { people, addPerson, as, close } = await openTestPeople({ origin, native: process.env.SOUQAK_PG_BIN });
  cleanup.defer(close);
  const { default: next } = await import("next");
  const app = next({ dev: false, hostname: host, port, httpServer: server, quiet: true });
  cleanup.defer(() => app.close());
  cleanup.defer(closeServer);
  await app.prepare();
  handle = app.getRequestHandler();

  await addPerson("otherShopper");
  await as(null, "UPDATE inventory.stock SET on_hand=1 WHERE product_id=$1", [product]);
  const query = (sql, params) => as(null, sql, params);
  const stock = async () => (await query(`SELECT on_hand::int, held::int, hold_count::int, revision::int
    FROM inventory.stock WHERE product_id=$1`, [product]))[0];
  const holds = () => query(`SELECT account_id, quantity::int, released FROM inventory.basket_stock_holds
    WHERE product_id=$1 ORDER BY account_id`, [product]);
  const orders = () => query("SELECT id, account_id, status FROM souqak.shopper_orders ORDER BY account_id");
  const snapshot = async () => [await stock(), await holds(), await orders()];

  async function send(path, body, shopper, account = shopper?.accountId) {
    const write = body !== undefined;
    const headers = new Headers(shopper ? { Cookie: shopper.cookie } : {});
    if (write) {
      headers.set("Origin", origin);
      headers.set("Content-Type", "application/json");
      if (account) headers.set("X-Souqak-Account", account);
    }
    const response = await fetch(origin + path, { method: write ? "POST" : "GET", headers,
      body: write ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return [response.status, await response.json()];
  }

  async function signIn(person) {
    const { email, password, accountId } = person;
    const response = await fetch(origin + "/api/account/sign-in", { method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200);
    const cookie = response.headers.getSetCookie().map(line => line.split(";")[0]).join("; ");
    assert.ok(cookie);
    await as(null, "INSERT INTO souqak.shopper_baskets (account_id, revision) VALUES ($1,1)", [accountId]);
    await as(null, `INSERT INTO souqak.shopper_items (account_id,slug,quantity,saved,product_id,merchant_id,legacy_selection)
      VALUES ($1,$2,1,false,$2,'shop-a',false)`, [accountId, product]);
    const shopper = { accountId, cookie };
    const [status, { result }] = await send("/api/account/addresses", { key: randomUUID(), address: addressFields }, shopper);
    assert.equal(status, 200);
    const { id, revision } = result.addresses[0];
    return { ...shopper, choice: { address: { id, revision }, delivery: "standard", method: "card" } };
  }

  delete process.env.SOUQAK_SIMULATED_PAYMENT;
  const a = await signIn(people.shopper);
  const b = await signIn(people.otherShopper);
  const initial = await snapshot();
  const review = shopper => send(reviewPath, shopper.choice, shopper);
  const [closedStatus, { result: closed }] = await review(a);
  assert.equal(closedStatus, 200);
  assert.equal(closed.payment, null);
  assert.deepEqual(await send(orderPath, { ...a.choice, key: randomUUID(), review: closed.review }, a),
    [503, { error: "payment_closed" }]);
  assert.deepEqual(await snapshot(), initial);

  process.env.SOUQAK_SIMULATED_PAYMENT = "1";
  const inputs = new Map();
  for (const shopper of [a, b]) {
    const [status, { result }] = await review(shopper);
    assert.equal(status, 200);
    assert.equal(result.payment, "simulated");
    assert.equal(result.lines[0].availability, "sufficient");
    assert.match(result.review, /^[0-9a-f]{64}$/);
    inputs.set(shopper, { ...shopper.choice, key: randomUUID(), review: result.review });
  }
  assert.deepEqual(await send(orderPath, inputs.get(a)), [401, { error: "signed_out" }]);
  assert.deepEqual(await send(orderPath, inputs.get(a), b, a.accountId), [409, { error: "other_account" }]);
  assert.deepEqual(await snapshot(), initial);

  async function waitForQuery(event, waitType, prefix, count) {
    const end = Date.now() + 2_500;
    do {
      const sessions = await query(`SELECT pid FROM pg_stat_activity
        WHERE wait_event_type=$1 AND query LIKE $2 AND state='active'
          AND ($3::text IS NULL OR wait_event=$3)`, [waitType, prefix + "%", event]);
      if (sessions.length === count) return sessions;
      await delay(25);
    } while (Date.now() < end);
    assert.fail(`Expected ${count} concurrent ${prefix} sessions waiting on ${event ?? waitType}`);
  }

  // Cancel only the fixture's lock statement once both real requests reach it.
  const lock = query(`DO $race$ BEGIN
    PERFORM 1 FROM inventory.stock WHERE product_id='shop-a-cup' FOR NO KEY UPDATE;
    PERFORM pg_sleep(8);
    END $race$`).then(() => null, error => error.code);
  const [{ pid }] = await waitForQuery("PgSleep", "Timeout", "DO $race$", 1);
  const requests = [a, b].map(shopper => send(orderPath, inputs.get(shopper), shopper));
  const resultsReady = Promise.allSettled(requests);
  try {
    await waitForQuery(null, "Lock", "SELECT souqak.place_order", 2);
  } finally {
    await query(`SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE pid=$1
      AND state='active' AND wait_event='PgSleep' AND query LIKE 'DO $race$%'`, [pid]);
    await resultsReady;
  }
  assert.equal(await lock, "57014", "the fixture released the row on cue");
  const results = await Promise.all(requests);
  assert.deepEqual(results.map(([status]) => status).sort(), [200, 409]);
  const winnerIndex = results.findIndex(([status]) => status === 200);
  const [winner, loser] = winnerIndex === 0 ? [a, b] : [b, a];
  const { result: first } = results[winnerIndex][1];
  const rejected = results[1 - winnerIndex][1];
  assert.equal(rejected.error, "changed");
  assert.equal(rejected.review.lines[0].availability, "out-of-stock");
  assert.equal(first.status, "awaiting_payment");
  const held = await stock();
  assert.deepEqual(held, { on_hand: 1, held: 1, hold_count: 1, revision: initial[0].revision + 1 });
  assert.deepEqual(await orders(), [{ id: first.id, account_id: winner.accountId, status: "awaiting_payment" }]);
  assert.deepEqual(await holds(), [{ account_id: winner.accountId, quantity: 1, released: false }]);
  assert.deepEqual(await send(orderPath, inputs.get(winner), winner), [200, { result: first }]);
  assert.deepEqual(await send(`${reviewPath}/${inputs.get(loser).key}`, undefined, loser), [404, { error: "missing" }]);
  t.diagnostic("VEN-051: both place_order calls waited concurrently, one order and one hold committed");

  const abandon = (shopper, id) => send(`${orderPath}/${id}/payment`, { result: "abandoned" }, shopper);
  const beforeDenial = await snapshot();
  assert.deepEqual(await abandon(loser, first.id), [404, { error: "missing" }]);
  assert.deepEqual(await snapshot(), beforeDenial);
  const cancellations = await Promise.all([abandon(winner, first.id), abandon(winner, first.id)]);
  assert.deepEqual(cancellations[0], cancellations[1]);
  assert.equal(cancellations[0][0], 200);
  assert.equal(cancellations[0][1].result.status, "abandoned");
  assert.deepEqual(await stock(), { on_hand: 1, held: 0, hold_count: 0, revision: held.revision + 1 });
  assert.deepEqual(await holds(), [{ account_id: winner.accountId, quantity: 1, released: true }]);

  const [recoveredStatus, { result: recovered }] = await review(loser);
  assert.equal(recoveredStatus, 200);
  assert.equal(recovered.lines[0].availability, "sufficient");
  const [placed, { result: second }] = await send(orderPath,
    { ...inputs.get(loser), review: recovered.review }, loser);
  assert.equal(placed, 200);
  assert.equal(second.status, "awaiting_payment");
  const secondHeld = await stock();
  assert.deepEqual(secondHeld, { on_hand: 1, held: 1, hold_count: 1, revision: held.revision + 2 });
  await as(null, "UPDATE souqak.shopper_orders SET held_until=now()-interval '1 second' WHERE id=$1", [second.id]);

  assert.deepEqual(await send(reviewPath, winner.choice), [401, { error: "signed_out" }]);
  assert.deepEqual(await stock(), secondHeld);
  const expiry = await Promise.all([review(winner), review(winner)]);
  assert.ok(expiry.some(([status, body]) => status === 200 && body.result.lines[0].availability === "sufficient"));
  const released = { on_hand: 1, held: 0, hold_count: 0, revision: secondHeld.revision + 1 };
  assert.deepEqual(await stock(), released);
  assert.deepEqual((await holds()).map(hold => hold.released), [true, true]);
  const [readStatus, { result: expired }] = await send(`${orderPath}/${second.id}`, undefined, loser);
  assert.equal(readStatus, 200);
  assert.deepEqual([expired.status, expired.payment.status], ["expired", "expired"]);
  const afterExpiry = await snapshot();
  assert.equal((await review(winner))[1].result.lines[0].availability, "sufficient");
  const [lateStatus, late] = await abandon(loser, second.id);
  assert.deepEqual([lateStatus, late.error, late.order.status], [409, "conflict", "expired"]);
  assert.deepEqual(await snapshot(), afterExpiry);
  t.diagnostic("VEN-052: abandonment replay and expiry replay each released one hold and advanced stock revision once");
});
