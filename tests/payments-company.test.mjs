// Every button of tools/test-payment-company.mjs against the real notice path, over real HTTP on this computer.
// Only the database is replaced: it writes down what it is told. tests/payments.mjs has the real one.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createPaymentNotices, lookUpPayments, signTestNotice, startPayment, testPaymentCompany } from "../lib/server/payments.ts";
import { createTestPaymentCompany } from "../tools/test-payment-company.mjs";

const key = "example-key", secret = "example-secret";
const id = "ord-261225-7k3m9qxt";
const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

/** The app and the company, each on its own port. `answers`: what the database says to the next notices. */
async function start(t, { lateMs = 100, answers = [], openMs = 720_000 } = {}) {
  const expiresAt = new Date(Date.now() + openMs).toISOString();
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const settled = [], replies = [], due = [];
  let started = null;
  const database = {
    async query(sql, values) {
      if (sql.includes("payment_started")) { started = { reference: values[2], url: values[3] }; return { rows: [{ answer: { outcome: "ok" } }] }; }
      if (sql.includes("next_payment_to_look_up")) return { rows: [{ answer: { outcome: "ok", payment: due.shift() ?? null } }] };
      assert.match(sql, /settle_payment/);
      settled.push(values);
      const next = answers.shift() ?? { outcome: "ok" };
      if (next instanceof Error) throw next;
      return { rows: [{ answer: next }] };
    },
  };
  let notices;
  const app = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const answer = await notices(new Request(`http://app${request.url}`, { method: "POST", headers: request.headers,
      body: Buffer.concat(chunks) }), request.url.split("/")[3]);
    replies.push(answer.status);
    response.writeHead(answer.status).end(await answer.text());
  });
  const origin = `http://127.0.0.1:${await listen(app)}`;
  const company = createTestPaymentCompany({ key, secret, lateMs, pauses: [10, 10] });
  const url = `http://127.0.0.1:${await company.listen()}`;
  t.after(async () => { await company.close(); app.closeAllConnections(); app.close(); });
  const payment = testPaymentCompany({ url, key, noticeSecret: secret }, origin);
  notices = createPaymentNotices(async () => ({ payment, database }));

  const person = { accountId: "person-a", query: async () => ({ rowCount: 1, rows: [{ answer: { outcome: "ok", payment: {
    paid: false, url: started?.url ?? null, amountMinor: 1501, currency: "SAR", method: "card", key: `order:${id}`,
    expiresAt } } }] }) };
  const pay = () => startPayment(person, id, { payment, database, origin });
  const { value } = await pay();
  const press = action => fetch(value.url, { method: "POST", redirect: "manual", body: new URLSearchParams({ action }) });
  return { company, payment, database, origin, url, expiresAt, page: value.url, pay, press, settled, replies, due,
    get reference() { return started.reference; } };
}

for (const [button, result, amount = 1501, times = 1] of [
  ["paid", "succeeded"], ["failed", "failed"], ["given-up", "abandoned"], ["twice", "succeeded", 1501, 2],
  ["wrong-amount", "succeeded", 1601], ["refund-refused", "succeeded"], ["refund-waits", "succeeded"],
]) {
  test(`button ${button}`, async t => {
    const shop = await start(t);
    const response = await shop.press(button);
    assert.deepEqual([response.status, response.headers.get("location")], [303, `${shop.origin}/checkout/payment/${id}`],
      "back to the shop, and the address says nothing about the payment");
    await shop.company.quiet();
    assert.equal(shop.settled.length, times);
    const [first, second] = shop.settled;
    assert.deepEqual([first[0], first[1], ...first.slice(3)], ["test", shop.reference, result, amount, "SAR"]);
    if (times === 2) assert.deepEqual(second, first, "the same event, so that it counts once");
    assert.deepEqual(shop.replies, Array(times).fill(200));
    assert.equal((await shop.payment.look(shop.reference)).eventId, first[2], "asked, it names the same event");
    await shop.press("failed");
    await shop.company.quiet();
    assert.equal(shop.settled.length, times, "a second press changes nothing");
  });
}

test("button late: open until the time is over, then paid", async t => {
  const shop = await start(t, { lateMs: 300 });
  assert.equal((await shop.press("late")).status, 303);
  assert.equal((await shop.payment.look(shop.reference)).result, "waiting");
  assert.deepEqual(shop.settled, []);
  await shop.company.quiet();
  assert.deepEqual(shop.settled.map(values => values[3]), ["succeeded"]);
});

test("a page that ran out takes no payment, and the company says so", async t => {
  const shop = await start(t, { openMs: 1_500 }); // The look below comes while the page is open, also on a busy computer.
  assert.equal((await shop.payment.look(shop.reference)).result, "waiting");
  for (let tries = 0; !shop.settled.length && tries < 100; tries++) await new Promise(resolve => { setTimeout(resolve, 20); });
  await shop.press("paid");
  await shop.company.quiet();
  assert.deepEqual(shop.settled.map(values => values[3]), ["abandoned"]);
});

test("button wrong-signature: refused, nothing is saved and the payment stays open", async t => {
  const shop = await start(t);
  const response = await shop.press("wrong-signature");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /HTTP 401/);
  assert.match(html, /value="paid"/);
  assert.deepEqual([shop.replies, shop.settled], [[401], []]);
  assert.equal((await shop.payment.look(shop.reference)).result, "waiting");
});

test("button card-refused: nothing ended, and another card still pays", async t => {
  const shop = await start(t);
  const html = await (await shop.press("card-refused")).text();
  assert.match(html, /HTTP 200/);
  assert.match(html, /value="paid"/);
  assert.deepEqual(shop.replies, [200]);
  await shop.press("paid");
  await shop.company.quiet();
  assert.deepEqual(shop.settled.map(values => values[3]), ["waiting", "succeeded"]);
});

test("button no-notice: only our own question finds the money", async t => {
  const shop = await start(t);
  await shop.press("no-notice");
  await shop.company.quiet();
  assert.deepEqual(shop.settled, []);
  shop.due.push({ reference: shop.reference });
  assert.deepEqual(await lookUpPayments(shop.payment, shop.database), { done: 1, unclear: 0 });
  assert.deepEqual(shop.settled.map(values => values[3]), ["succeeded"]);
});

test("a notice that was not saved comes again, with the same event", async t => {
  const shop = await start(t, { answers: [Error("down"), { outcome: "missing" }] });
  await shop.press("paid");
  await shop.company.quiet();
  assert.deepEqual(shop.replies, [503, 404, 200]);
  assert.equal(new Set(shop.settled.map(String)).size, 1);
});

test("a notice that somebody changed, or kept for later, is refused", async t => {
  const { payment, reference } = await start(t);
  const body = JSON.stringify({ event: "evt-1", payment: reference, status: "paid", amount: 1501, currency: "SAR" });
  const read = (raw, time, signature) => payment.readNotice(
    new Headers({ "x-test-payment-time": time, "x-test-payment-signature": signature }), new TextEncoder().encode(raw));
  const now = String(Date.now()), old = String(Date.now() - 6 * 60_000);
  assert.equal((await read(body, now, signTestNotice(secret, now, body))).result, "succeeded");
  assert.equal(await read(body.replace("1501", "1"), now, signTestNotice(secret, now, body)), null);
  assert.equal(await read(body, String(Number(now) + 1), signTestNotice(secret, now, body)), null, "the time is signed too");
  assert.equal(await read(body, old, signTestNotice(secret, old, body)), null);
  assert.equal(await payment.readNotice(new Headers(), new TextEncoder().encode(body)), null);
});

test("the same key never starts a second payment and never pays back twice", async t => {
  const shop = await start(t);
  const wanted = { purpose: "order", subjectId: id, amountMinor: 1501, currency: "SAR", method: "card", key: `order:${id}`,
    expiresAt: shop.expiresAt,
    returnUrl: `${shop.origin}/checkout/payment/${id}`, notifyUrl: `${shop.origin}/api/payments/test/notice` };
  assert.deepEqual(await shop.payment.start(wanted), { reference: shop.reference, url: shop.page });
  for (const other of [{ amountMinor: 1 }, { expiresAt: new Date(Date.now() + 60_000).toISOString() }])
    await assert.rejects(shop.payment.start({ ...wanted, ...other }), { code: 409 });

  const refund = (key, amountMinor, currency = "SAR") => shop.payment.refund({ reference: shop.reference, key, amountMinor, currency });
  await assert.rejects(refund("a", 1000), { code: 409 }, "not paid yet");
  await shop.press("paid");
  const first = await refund("a", 1000);
  assert.equal(first.state, "succeeded");
  assert.deepEqual(await refund("a", 1000), first);
  await assert.rejects(refund("a", 999), { code: 409 });
  await assert.rejects(refund("b", 502), { code: 409 }, "more than was paid");
  await assert.rejects(refund("b", 501, "USD"), { code: 400 }, "not the money that was paid");
  assert.equal((await refund("b", 501)).state, "succeeded");
});

test("a refused refund stays refused under its key, and a new key works", async t => {
  const shop = await start(t);
  await shop.press("refund-refused");
  const refund = key => shop.payment.refund({ reference: shop.reference, key, amountMinor: 1501, currency: "SAR" });
  const first = await refund("a");
  assert.equal(first.state, "failed");
  assert.deepEqual(await refund("a"), first);
  assert.equal((await refund("a:again-1")).state, "succeeded");
});

test("a company that is silent: every call ends within the 10 seconds of the contract", { timeout: 5_000 }, async t => {
  let asked = 0, ended = 0;
  const silent = createServer(() => { asked += 1; });
  t.after(() => { silent.closeAllConnections(); silent.close(); });
  const url = `http://127.0.0.1:${await listen(silent)}`;
  const payment = testPaymentCompany({ url, key, noticeSecret: secret }, "http://127.0.0.1:3000");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [payment.start({}), payment.look("pay_1"), payment.refund({ reference: "pay_1" }), payment.lookRefund("ref_1")]
    .map(call => assert.rejects(call, { name: "TimeoutError" }).then(() => { ended += 1; }));
  while (asked < calls.length) await new Promise(setImmediate);
  t.mock.timers.tick(9_999);
  await new Promise(setImmediate);
  assert.equal(ended, 0, "a slow company still has its time");
  t.mock.timers.tick(1);
  await Promise.all(calls);
});

test("the company answers only with the key, and never sends anything away from this computer", async t => {
  const shop = await start(t);
  const wrong = testPaymentCompany({ url: shop.url, key: "another-key", noticeSecret: secret }, shop.origin);
  await assert.rejects(wrong.look(shop.reference), { code: 401 });
  await assert.rejects(shop.payment.look("pay_unknown"), { code: 404 });
  await assert.rejects(shop.payment.start({ purpose: "order", subjectId: id, amountMinor: 1, currency: "SAR", method: "card",
    key: "other", expiresAt: shop.expiresAt, returnUrl: shop.origin, notifyUrl: "https://www.example.com/notice" }), { code: 400 });
});
