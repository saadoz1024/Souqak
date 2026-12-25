// Payments through a company, without a database: what is refused before, and what reaches the database.
// tests/payments-company.test.mjs plays every button of the test company, tests/payments.mjs has the database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as noticeRoute } from "../app/api/payments/[provider]/notice/route.ts";
import { POST as startRoute } from "../app/api/shopper/orders/[id]/payment/start/route.ts";
import type { Notice, Payment, PaymentStart, Refund } from "../lib/server/integrations.ts";
import { createPaymentNotices, createPaymentStart, lookUpPayments, sendRefunds, startPayment, testPaymentCompany,
  type OpenPayments, type PaymentsDatabase } from "../lib/server/payments.ts";
import type { Person } from "../lib/server/request.ts";

const origin = "http://127.0.0.1:3000";
const id = "ord-261225-7k3m9qxt";
const paid: Notice = { reference: "pay-1", result: "succeeded", amountMinor: 1501, currency: "SAR", eventId: "evt-1" };
const nobody = () => { throw Error("Not used"); };

type Call = [name: string, ...values: unknown[]];
/** A payments login whose database gives these answers in turn, or fails. */
function database(...answers: unknown[]) {
  const calls: Call[] = [];
  const db: PaymentsDatabase = {
    async query(sql, values = []) {
      calls.push([/souqak\.(\w+)/.exec(sql)![1]!, ...values]);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return { rows: [{ answer }] };
    },
  };
  return { db, calls };
}
const company = (parts: Partial<Payment>): Payment =>
  ({ name: "acme", start: nobody, readNotice: nobody, look: nobody, refund: nobody, ...parts });
const post = (body: BodyInit = "{}") => new Request("http://app:3000/api/payments/acme/notice", { method: "POST", body });
const said = async (response: Response) => [response.status, await response.json()];
const notices = (payment: Payment, db: PaymentsDatabase) => createPaymentNotices(async () => ({ payment, database: db }));
const down: OpenPayments = async () => { throw Object.assign(Error("Database unavailable"), { code: "ECONNREFUSED" }); };

test("a notice is saved before the company hears yes", async t => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const payment = company({ readNotice: async () => paid });
  for (const [answer, status, body] of [
    [{ outcome: "ok" }, 200, { result: { outcome: "ok" } }],
    [{ outcome: "conflict" }, 200, { result: { outcome: "conflict" } }],
    [{ outcome: "mismatch" }, 200, { result: { outcome: "mismatch" } }],
    [{ outcome: "missing" }, 404, { error: "missing" }],
    [{ outcome: "invalid" }, 503, { error: "unavailable" }],
    [{ outcome: "reused" }, 503, { error: "unavailable" }],
    [undefined, 503, { error: "unavailable" }],
    [Error("down"), 503, { error: "unavailable" }],
    // Saved or not, nobody knows. The company sends it again, and the event counts once.
    [Object.assign(Error("lost"), { code: "COMMIT_UNKNOWN" }), 503, { error: "unavailable" }],
  ] as const) {
    const { db, calls } = database(answer);
    assert.deepEqual(await said(await notices(payment, db)(post(), "acme")), [status, body]);
    assert.deepEqual(calls, [["settle_payment", "acme", "pay-1", "evt-1", "succeeded", 1501, "SAR"]]);
  }
});

test("nothing reaches the database from another company, a wrong signature or an unclear notice", async t => {
  t.mock.method(console, "error", () => {});
  const warned = t.mock.method(console, "warn", () => {});
  const { db, calls } = database();
  const ask = async (read: Payment["readNotice"], provider = "acme", body?: BodyInit) =>
    said(await notices(company({ readNotice: read }), db)(post(body), provider));
  assert.deepEqual(await ask(nobody, "test"), [404, { error: "missing" }]);
  assert.deepEqual(await ask(async () => null), [401, { error: "signature" }]);
  assert.deepEqual(warned.mock.calls.map(call => call.arguments), [["Payment notice of acme: wrong signature"]], "nothing from the request");
  assert.deepEqual(await ask(nobody, "acme", "x".repeat(65_537)), [413, { error: "too_large" }]);
  for (const wrong of [{ amountMinor: 15.01 }, { amountMinor: -1 }, { currency: "sar" }, { eventId: "" }, { reference: "" },
    { result: "yes" }]) {
    assert.deepEqual(await ask(async () => ({ ...paid, ...wrong }) as Notice), [503, { error: "unavailable" }], JSON.stringify(wrong));
  }
  assert.deepEqual(calls, []);
});

test("the company hears yes about a payment that is still open", async () => {
  const { db, calls } = database({ outcome: "waiting" });
  const payment = company({ readNotice: async () => ({ ...paid, result: "waiting" }) });
  assert.deepEqual(await said(await notices(payment, db)(post(), "acme")), [200, { result: { outcome: "waiting" } }]);
  assert.deepEqual(calls, [["settle_payment", "acme", "pay-1", "evt-1", "waiting", 1501, "SAR"]]);
});

test("the company gets the exact bytes, because the signature is over them", async () => {
  const sent = new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x20, 0xff, 0x7d]);
  let raw: Uint8Array | undefined;
  await notices(company({ readNotice: async (_, bytes) => { raw = bytes; return null; } }), database().db)(post(sent), "acme");
  assert.deepEqual([...raw!], [...sent]);
});

test("without a company or a payments login the address does not exist, and a wrong setting is only a delay", async t => {
  const logged = t.mock.method(console, "error", () => {});
  for (const name of Object.keys(process.env)) if (name.startsWith("SOUQAK_")) delete process.env[name];
  const ask = async () => said(await noticeRoute(post(), { params: Promise.resolve({ provider: "test" }) }));
  assert.deepEqual(await ask(), [404, { error: "missing" }]);
  // The company sends it again, and by then the settings are whole and the database is back.
  process.env.SOUQAK_PAYMENT = "test";
  try {
    assert.deepEqual(await ask(), [503, { error: "unavailable" }]);
  } finally {
    delete process.env.SOUQAK_PAYMENT;
  }
  assert.deepEqual(await said(await createPaymentNotices(down)(post(), "acme")), [503, { error: "unavailable" }]);
  assert.equal(logged.mock.calls.at(-1)!.arguments.at(-1), "ECONNREFUSED");
});

/** A signed-in shopper whose database gives this answer. */
function shopper(answer: unknown) {
  const calls: Call[] = [];
  const person: Person = {
    accountId: "person-a",
    query: async (sql, values = []) => {
      calls.push([/souqak\.(\w+)/.exec(sql)![1]!, ...values]);
      return { rows: [{ answer }], rowCount: 1 };
    },
    transaction: nobody,
  };
  return { person, calls };
}
const expiresAt = "2026-12-25T10:12:00.000Z";
const begun = { outcome: "ok", payment: { paid: false, url: null, amountMinor: 1501, currency: "SAR", method: "card",
  key: `order:${id}`, expiresAt } };
const page = "http://127.0.0.1:4010/pay/pay-1";

test("a payment starts with the amount of the database, and its page is kept before the shopper gets it", async () => {
  const { person, calls } = shopper(begun);
  const { db, calls: kept } = database({ outcome: "ok" });
  const started: PaymentStart[] = [];
  const payment = company({ start: async wanted => { started.push(wanted); return { reference: "pay-1", url: page }; } });
  // Whatever a caller adds, the shopper comes back to our own page: "//other.example" would be another site.
  const parts = { payment, database: db, origin, returnPath: "//other.example" };
  assert.deepEqual(await startPayment(person, id, parts), { ok: true, value: { url: page } });
  assert.deepEqual(calls, [["begin_payment", id, "acme"]]);
  assert.deepEqual(started, [{ purpose: "order", subjectId: id, amountMinor: 1501, currency: "SAR", method: "card",
    key: `order:${id}`, expiresAt, returnUrl: `${origin}/checkout/payment/${id}`, notifyUrl: `${origin}/api/payments/acme/notice` }]);
  assert.deepEqual(kept, [["payment_started", id, "acme", "pay-1", page]]);
});

test("no second payment is started, and the page is not given while nobody knows it", async t => {
  t.mock.method(console, "error", () => {});
  const start = (answer: unknown, payment: Payment, ...answers: unknown[]) =>
    startPayment(shopper(answer).person, id, { payment, database: database(...answers).db, origin });
  const url = { ...begun, payment: { ...begun.payment, url: page } };
  assert.deepEqual(await start(url, company({})), { ok: true, value: { url: page } }, "asked again");
  const free = { outcome: "ok", payment: { paid: true, url: null } };
  assert.deepEqual(await start(free, company({})), { ok: true, value: { url: null } }, "nothing to pay");
  const over = await start({ outcome: "conflict", order: { id } }, company({}));
  assert.deepEqual(over, { ok: false, code: "conflict", order: { id } });
  const unavailable = { ok: false, code: "unavailable" };
  assert.deepEqual(await start(begun, company({ start: async () => { throw Error("no answer"); } })), unavailable);
  const works = company({ start: async () => ({ reference: "pay-2", url: page }) });
  assert.deepEqual(await start(begun, works, { outcome: "conflict" }), unavailable);
  assert.deepEqual(await start(begun, works, Error("down")), unavailable);
  assert.deepEqual(await startPayment(shopper(begun).person, "ORD-1", { payment: works, database: database().db, origin }),
    { ok: false, code: "missing" });
});

test("the address that starts a payment gives the page to the signed-in person, and only to our own pages", async t => {
  t.mock.method(console, "error", () => {});
  const { person, calls } = shopper(begun);
  const { db, calls: kept } = database({ outcome: "ok" });
  const payment = company({ start: async () => ({ reference: "pay-1", url: page }) });
  const ask = async (open: OpenPayments, who: Person | null = person, from = origin) =>
    said(await createPaymentStart(async () => who, origin, open)(new Request(`${origin}/api/shopper/orders/${id}/payment/start`, {
      method: "POST", headers: { host: new URL(origin).host, origin: from, "content-type": "application/json" }, body: "{}" }), id));
  assert.deepEqual(await ask(nobody, null), [401, { error: "signed_out" }]);
  assert.deepEqual(await ask(nobody, person, "http://other.example"), [403, { error: "denied" }]);
  assert.deepEqual(await ask(async () => null), [503, { error: "payment_closed" }]);
  assert.deepEqual(await ask(down), [503, { error: "unavailable" }]);
  assert.deepEqual([calls, kept], [[], []]);
  assert.deepEqual(await ask(async () => ({ payment, database: db })), [200, { result: { url: page } }]);
  assert.deepEqual([calls, kept], [[["begin_payment", id, "acme"]], [["payment_started", id, "acme", "pay-1", page]]]);
  // The route itself, without a database.
  assert.deepEqual(await said(await startRoute(post(), { params: Promise.resolve({ id }) })), [404, { error: "missing" }]);
});

test("a look-up settles what the company says, and one unclear answer does not stop the next", async t => {
  const warned = t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const due = (reference: string) => ({ outcome: "ok", payment: { reference } });
  const { db, calls } = database(due("pay-0"), due("pay-9"), due("pay-1"), { outcome: "ok" }, due("pay-2"),
    { outcome: "waiting" }, { outcome: "ok", payment: null });
  const payment = company({ look: async reference => {
    if (reference === "pay-0") throw Error("no answer");
    if (reference === "pay-9") return paid; // about another payment
    return reference === "pay-1" ? paid : { ...paid, reference, result: "waiting" };
  } });
  assert.deepEqual(await lookUpPayments(payment, db), { done: 2, unclear: 2 });
  const next = ["next_payment_to_look_up", "acme"];
  assert.deepEqual(calls, [next, next, next, ["settle_payment", "acme", "pay-1", "evt-1", "succeeded", 1501, "SAR"], next,
    ["settle_payment", "acme", "pay-2", "evt-1", "waiting", 1501, "SAR"], next]);
  assert.equal(warned.mock.callCount(), 0, "a payment that is still open is nothing to warn about");
});

test("refunds go out one by one with their own key, and one without an answer keeps its turn", async t => {
  const logged = t.mock.method(console, "error", () => {});
  const refunds = [1, 2, 3].map(n => ({ key: `refund:${n}`, reference: "pay-1", amountMinor: n, currency: "USD" }));
  const due = (n: number) => ({ outcome: "ok", refund: refunds[n] ?? null });
  const ok = { outcome: "ok" };
  const { db, calls } = database(due(0), ok, due(1), due(2), ok, due(3));
  const payment = company({ refund: async (wanted): Promise<Refund> => {
    calls.push(["the company", wanted]);
    if (wanted.key === "refund:2") throw new DOMException("no answer in time", "TimeoutError");
    return { reference: `ref-${wanted.key}`, state: wanted.key === "refund:3" ? "failed" : "succeeded" };
  } });
  assert.deepEqual(await sendRefunds(payment, db, 5), { done: 2, unclear: 1 });
  // Nothing is taken before the one before it is done: its next turn would come while it still waits here.
  const next = ["next_refund", "acme"];
  assert.deepEqual(calls, [next, ["the company", refunds[0]], ["settle_refund", "refund:1", "ref-refund:1", "succeeded"],
    next, ["the company", refunds[1]], next, ["the company", refunds[2]], ["settle_refund", "refund:3", "ref-refund:3", "failed"], next]);
  assert.equal(logged.mock.calls[0]!.arguments.at(-1), "TimeoutError", "not the number 23");

  const more = database(due(0), ok, due(1));
  assert.deepEqual(await sendRefunds(payment, more.db, 1), { done: 1, unclear: 0 });
  assert.equal(more.calls.length, 2, "no more than it was asked for");
});

test("a refund that the company has answered is only asked about, never sent again", async t => {
  t.mock.method(console, "error", () => {});
  const due = (refundReference: string) => ({ outcome: "ok",
    refund: { key: `refund:${refundReference}`, reference: "pay-1", amountMinor: 1, currency: "SAR", refundReference } });
  const none = { outcome: "ok", refund: null };
  const { db, calls } = database(due("ref-1"), { outcome: "ok" }, due("ref-2"), none);
  // refund() of this company fails the test. For ref-2 it answers about another refund.
  const asks = { ...company({}), lookRefund: async (): Promise<Refund> => ({ reference: "ref-1", state: "waiting" }) };
  assert.deepEqual(await sendRefunds(asks, db), { done: 1, unclear: 1 });
  const next = ["next_refund", "acme"];
  assert.deepEqual(calls, [next, ["settle_refund", "refund:ref-1", "ref-1", "waiting"], next, next]);
  // A company that cannot be asked: the refund waits, and staff see it after a day.
  const silent = database(due("ref-1"), none);
  assert.deepEqual(await sendRefunds(company({}), silent.db), { done: 0, unclear: 1 });
  assert.deepEqual(silent.calls, [next, next]);
});

test("a company that never answers holds up neither the worker nor a shopper", { timeout: 5_000 }, async t => {
  const logged = t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const silence = () => new Promise<never>(() => {});
  const silent = { ...company({ start: silence, look: silence, refund: silence }), lookRefund: silence };
  const due = (refundReference: string | null) => ({ outcome: "ok",
    refund: { key: "refund:1", reference: "pay-1", amountMinor: 1, currency: "SAR", refundReference } });
  const none = { outcome: "ok" };
  const work = [
    sendRefunds(silent, database(due(null), due("ref-1"), none).db),
    lookUpPayments(silent, database({ outcome: "ok", payment: { reference: "pay-1" } }, none).db),
    startPayment(shopper(begun).person, id, { payment: silent, database: database().db, origin }),
  ];
  for (let turn = 0; turn < 2; turn++) {
    await new Promise(resolve => { setImmediate(resolve); });
    t.mock.timers.tick(30_000);
  }
  assert.deepEqual(await Promise.all(work), [{ done: 0, unclear: 2 }, { done: 0, unclear: 1 }, { ok: false, code: "unavailable" }]);
  assert.deepEqual(logged.mock.calls.map(call => call.arguments.at(-1)), Array(4).fill("TimeoutError"));
});

test("the test company works only for an app and a company on this computer", () => {
  const settings = { url: "http://127.0.0.1:4010", key: "example-key", noticeSecret: "example-secret" };
  for (const here of [origin, "http://localhost:3000"]) assert.equal(testPaymentCompany(settings, here).name, "test");
  assert.ok(testPaymentCompany({ ...settings, url: "http://payments:4010/" }, origin), "a neighbour in Compose");
  for (const there of [undefined, "", "https://www.example.com", "https://localhost", "http://10.0.0.5:3000", "http://localhost.example.com"])
    assert.throws(() => testPaymentCompany(settings, there), { code: "SOUQAK_PAYMENT" }, String(there));
  for (const url of ["https://example.com", "http://example.com:4010", "http://10.0.0.5:4010", "http://user:word@localhost", "x"])
    assert.throws(() => testPaymentCompany({ ...settings, url }, origin),
      (error: Error & { code?: string }) => error.code === "SOUQAK_PAYMENT_URL" && !error.message.includes(url), url);
  process.env.SOUQAK_PREVIEW_MODE = "hostinger";
  try {
    assert.throws(() => testPaymentCompany(settings, origin), { code: "SOUQAK_PAYMENT" }, "a preview");
  } finally {
    delete process.env.SOUQAK_PREVIEW_MODE;
  }
});
