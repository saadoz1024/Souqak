// Payments through a payment company. Server only.
//
// 1. startPayment asks the company for its pay page and sends the shopper there. We never see a card.
// 2. The company tells the server how it ended, in a signed notice: /api/payments/{provider}/notice.
//    Only that, or our own question to the company (lookUpPayments), ends a payment.
// 3. The page the shopper comes back to, /checkout/payment/{order}, only reads the order. Nothing in its
//    address is believed.
// 4. When money goes back in our ledger (cancel, return, dispute, late payment), the database puts a refund
//    in a queue in the same transaction, and sendRefunds asks the company for it.
//
// Two logins. What a shopper may ask runs as that person (sq_app). What decides about money runs as
// sq_payments: guests and shoppers share sq_app, so it may not call settle_payment, payment_started or a refund.
import { createHmac, timingSafeEqual } from "node:crypto";
import { shopperPermits } from "../membership.ts";
import type { Notice, Payment, PaymentStart, PaymentTestSettings, Refund, RefundRequest } from "./integrations.ts";
import { ask, createOrderDoor, isOrderId, refuse, type Answer } from "./orders.ts";
import type { Person } from "./request.ts";
import { answer as reply, refuse as refuseRequest } from "./route.ts";
import { simulatedPaymentOpen } from "./simulated-payment.ts";

/** One statement in its own transaction, as a login of sq_payments. Resolves only after COMMIT. */
export type PaymentsDatabase = Readonly<{
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}>;

/**
 * Null: no payments login is connected, so nobody can pay through a company.
 * AFTER C0: replace by the function of worker-db.ts (T1.2a), which reads SOUQAK_PAYMENTS_DATABASE_URL.
 */
export const paymentsDatabase = async (): Promise<PaymentsDatabase | null> => null;

/** Opens what one request needs. Null: nobody can pay through a company here. Rejects while a setting is wrong. */
export type OpenPayments = () => Promise<Readonly<{ payment: Payment; database: PaymentsDatabase }> | null>;

/** For the route files, which take the company from readIntegrations(). */
export async function withPaymentsLogin(payment: Payment | null): ReturnType<OpenPayments> {
  const database = payment && await paymentsDatabase();
  return payment && database ? { payment, database } : null;
}

// Never the text: it can quote an address, a key or what a person typed.
const why = (error: unknown) => {
  const { code, cause, name } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown }; name?: unknown };
  // The code of a time limit is only the number 23.
  return name === "TimeoutError" ? name : code ?? cause?.code ?? name ?? "no code";
};

async function decide(database: PaymentsDatabase, call: string, values: unknown[]): Promise<Record<string, unknown>> {
  const said = (await database.query(`SELECT souqak.${call} AS answer`, values)).rows[0]?.answer;
  if (!said || typeof said !== "object") throw new Error("The database gave no answer");
  return said as Record<string, unknown>;
}

/**
 * Every call to a company goes through here. An adapter that never ends must not hold the worker or a shopper, and 2 minutes
 * after its turn another worker may take the same item. Given up is no answer: the same key is asked again later.
 */
const answerMs = 30_000;
async function inTime<T>(call: T): Promise<Awaited<T>> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<never>((_, reject) => {
    limit = setTimeout(() => reject(new DOMException("No answer in time", "TimeoutError")), answerMs);
  });
  try {
    return await Promise.race([call, over]);
  } finally {
    clearTimeout(limit);
  }
}

// ---------------------------------------------------------------- Starting

/** The company's page takes no payment after `expiresAt`. It is a few minutes before the order ends. */
type LimitedStart = PaymentStart & Readonly<{ expiresAt: string }>;
type Begun = { paid: boolean; url: string | null }
  & Pick<LimitedStart, "amountMinor" | "currency" | "method" | "key" | "expiresAt">;

/**
 * Where the shopper pays for an own order. `url` null: there was nothing to pay and the order is paid.
 * Asked again, it gives the same page. After "unavailable" the shopper may simply try again: the company gets
 * the same key and never starts a second payment. conflict: the order is over, see `order`.
 */
export async function startPayment(person: Person, id: unknown, parts: Readonly<{
  payment: Payment; database: PaymentsDatabase; origin: string;
}>): Promise<Answer<{ url: string | null }>> {
  const { payment, database, origin } = parts;
  if (!shopperPermits(person.accountId, "shopper.checkout.submit")) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  const begun = await ask<Begun>(person.query, "SELECT souqak.begin_payment($1,$2) AS answer", [id, payment.name], "payment");
  if (!begun.ok) return begun;
  const { paid, url, amountMinor, currency, method, key, expiresAt } = begun.value;
  if (paid || url) return { ok: true, value: { url } };
  try {
    const wanted: LimitedStart = {
      purpose: "order", subjectId: id, amountMinor, currency, method, key, expiresAt,
      // From the checked number, never from what a browser sent: "//other.example" is another site.
      returnUrl: new URL(`/checkout/payment/${id}`, origin).href,
      notifyUrl: new URL(`/api/payments/${payment.name}/notice`, origin).href,
    };
    const started = await inTime(payment.start(wanted));
    // Kept before the shopper goes there. A notice about a reference that nobody knows would be refused.
    const kept = await decide(database, "payment_started($1,$2,$3,$4)", [id, payment.name, started.reference, started.url]);
    if (kept.outcome !== "ok") throw Object.assign(new Error("The payment was not kept"), { code: kept.outcome });
    return { ok: true, value: { url: started.url } };
  } catch (error) {
    console.error("A payment could not start:", why(error));
    return refuse("unavailable");
  }
}

/** POST /api/shopper/orders/{id}/payment/start answers { url }, see startPayment. It reads nothing from the body. */
export function createPaymentStart(resolve: (headers: Headers) => Promise<Person | null>, origin: string, open: OpenPayments) {
  const enter = createOrderDoor(resolve, origin);
  return (request: Request, id: string): Promise<Response> => enter(request, "POST", async person => {
    const parts = await open();
    return parts ? startPayment(person, id, { ...parts, origin }) : refuse("payment_closed");
  });
}

// ---------------------------------------------------------------- Ending

const results: ReadonlySet<unknown> = new Set(["succeeded", "failed", "abandoned", "waiting"]);
const isName = (value: unknown): value is string => typeof value === "string" && value.length >= 1 && value.length <= 200;

/** Throws when a company's answer cannot be understood. That never means "not paid". */
function checkNotice(notice: Notice): Notice {
  if (!isName(notice.reference) || !isName(notice.eventId) || !results.has(notice.result)
    || !Number.isSafeInteger(notice.amountMinor) || notice.amountMinor < 0 || !/^[A-Z]{3}$/.test(notice.currency))
    throw new Error("Unclear answer of the payment company");
  return notice;
}

/**
 * What the database made of it.
 * ok: the order ended this way. waiting: not decided yet, nothing ended. missing: no such payment.
 * conflict: the order had ended otherwise. Money that came too late is written down and goes back.
 * mismatch: another amount or currency than ours. Nothing was sold, and staff have to look.
 */
export type Outcome = "ok" | "waiting" | "missing" | "conflict" | "mismatch";
const outcomes: ReadonlySet<unknown> = new Set(["ok", "waiting", "missing", "conflict", "mismatch"]);

/**
 * The only way to end a payment. The database compares amount and currency and counts each event once.
 * The first end is the end: the order is over and its stock is free. So whoever connects a company says "failed" and
 * "abandoned" only when this payment can no longer succeed. A refused card while another one can still be
 * tried is "waiting", and a page that ran out is "abandoned".
 */
export async function settle(database: PaymentsDatabase, company: string, notice: Notice): Promise<Outcome> {
  const { reference, eventId, result, amountMinor, currency } = checkNotice(notice);
  const { outcome } = await decide(database, "settle_payment($1,$2,$3,$4,$5,$6)",
    [company, reference, eventId, result, amountMinor, currency]);
  if (!outcomes.has(outcome)) throw Object.assign(new Error("The payment was not settled"), { code: outcome });
  if (outcome !== "ok" && outcome !== "waiting") console.warn(`Payment notice of ${company}: ${outcome}`);
  return outcome as Outcome;
}

const noticeLimit = 65_536;

/** The body byte for byte, because the signature is over exactly these bytes. Null when it is too large. */
async function readRaw(request: Request): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > noticeLimit) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The address a company calls. No session and no check of our own origin: the signature says who is asking.
 * 200 only after the notice was saved. Everything else makes the company send it again, and that does no harm.
 */
export function createPaymentNotices(open: OpenPayments) {
  return async (request: Request, provider: string): Promise<Response> => {
    try {
      const parts = await open();
      if (!parts || provider !== parts.payment.name) return refuseRequest(404, "missing");
      const { payment, database } = parts;
      const raw = await readRaw(request);
      if (!raw) return refuseRequest(413, "too_large");
      const notice = await payment.readNotice(request.headers, raw);
      if (!notice) {
        // Nothing from the request. Many of these lines: SOUQAK_PAYMENT_NOTICE_SECRET is not the company's.
        console.warn(`Payment notice of ${payment.name}: wrong signature`);
        return refuseRequest(401, "signature");
      }
      const outcome = await settle(database, payment.name, notice);
      return outcome === "missing" ? refuseRequest(404, "missing") : reply({ outcome });
    } catch (error) {
      console.error("A payment notice was not saved:", why(error));
      return refuseRequest(503, "unavailable");
    }
  };
}

// ---------------------------------------------------------------- For the worker (T1.8)

type Done = Readonly<{ done: number; unclear: number }>;

/**
 * One after the other, and each is taken only when the one before is done: 2 minutes later another worker may
 * take it again. One that fails does not stop the rest: its turn comes again after a longer pause.
 */
async function each<T>(most: number, take: () => Promise<T | null>, work: (item: T) => Promise<void>,
  what: string): Promise<Done> {
  let done = 0, unclear = 0;
  while (done + unclear < most) {
    const item = await take();
    if (!item) break;
    try {
      await work(item);
      done++;
    } catch (error) {
      unclear++;
      console.error(`${what}:`, why(error));
    }
  }
  return { done, unclear };
}

/** Asks the company about payments that nobody told us the end of. This also finds money that came too late. */
export async function lookUpPayments(payment: Payment, database: PaymentsDatabase, batch = 20): Promise<Done> {
  const take = async () =>
    (await decide(database, "next_payment_to_look_up($1)", [payment.name])).payment as { reference: string } | null;
  return each(batch, take, async ({ reference }) => {
    const notice = await inTime(payment.look(reference));
    if (notice.reference !== reference) throw new Error("The company answered about another payment");
    await settle(database, payment.name, notice);
  }, "A payment could not be looked up");
}

/**
 * The money can be another one than ours: what staff send back when the company named another amount.
 * `refundReference` is the company's name for the refund, once it has answered.
 */
type DueRefund = RefundRequest & Readonly<{ currency: string; refundReference: string | null }>;
/** How a refund stands, by the name that refund() gave. Never sends one. */
type RefundLook = Readonly<{ lookRefund(reference: string): Promise<Refund> }>;

/**
 * Sends the refunds that are due. Without an answer the company gets the same key again, so it pays back once. After its
 * first answer a refund is only asked about. A company that cannot be asked leaves it waiting, and staff see it.
 */
export async function sendRefunds(payment: Payment & Partial<RefundLook>, database: PaymentsDatabase, batch = 20): Promise<Done> {
  const take = async () => (await decide(database, "next_refund($1)", [payment.name])).refund as DueRefund | null;
  return each(batch, take, async ({ refundReference, ...refund }) => {
    const said = await inTime(refundReference ? payment.lookRefund?.(refundReference) : payment.refund(refund));
    if (!said || !isName(said.reference) || !["succeeded", "failed", "waiting"].includes(said.state)
      || (refundReference && said.reference !== refundReference)) throw new Error("Unclear answer of the payment company");
    const { outcome } = await decide(database, "settle_refund($1,$2,$3)", [refund.key, said.reference, said.state]);
    if (outcome !== "ok") throw Object.assign(new Error("The refund was not kept"), { code: outcome });
  }, "A refund was not sent");
}

// ---------------------------------------------------------------- The test company

const wrongSetting = (setting: string, problem: string) =>
  Object.assign(new Error(`${setting} ${problem}`), { code: setting });

// This computer, or a neighbour in Compose such as "payments". A real server has a dot in its name.
const near = /^http:\/\/(?:127\.0\.0\.1|\[::1\]|[a-z][a-z0-9-]*)(?::\d{2,5})?$/;
const payPage = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{2,5})?\/pay\/[a-z0-9_-]{1,100}$/;
const noticeAgeMs = 5 * 60_000;
const statuses = new Map<unknown, Notice["result"]>([
  ["paid", "succeeded"], ["declined", "failed"], ["cancelled", "abandoned"], ["open", "waiting"],
]);
const refundStates = new Map<unknown, Refund["state"]>([["refunded", "succeeded"], ["refused", "failed"], ["pending", "waiting"]]);

/** The signature of the test company: over the time and the body, so that an old notice cannot be sent again later. */
export const signTestNotice = (secret: string, time: string, raw: Uint8Array | string) =>
  createHmac("sha256", secret).update(`${time}.`).update(raw).digest("hex");

/**
 * tools/test-payment-company.mjs. No card and no money. Whoever pays there says how it ended, so it never works
 * for an app that others can reach: the same rule as for the simulated payment.
 */
export function testPaymentCompany(settings: PaymentTestSettings, origin: string | undefined, now = Date.now): Payment & RefundLook {
  const rule = { SOUQAK_SIMULATED_PAYMENT: "1", SOUQAK_PREVIEW_MODE: process.env.SOUQAK_PREVIEW_MODE };
  if (!simulatedPaymentOpen(origin ?? "", rule)) {
    throw wrongSetting("SOUQAK_PAYMENT", "can be test only while the app itself is served from this computer");
  }
  const base = settings.url.replace(/\/$/, "");
  if (!near.test(base)) throw wrongSetting("SOUQAK_PAYMENT_URL", "must be an http address of this computer");

  async function call(path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${settings.key}`, ...(body && { "Content-Type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw Object.assign(new Error("The test payment company refused"), { code: response.status });
    return JSON.parse(text) as Record<string, unknown>;
  }
  const read = (told: Record<string, unknown>): Notice => checkNotice({
    reference: told.payment as string, eventId: told.event as string, result: statuses.get(told.status)!,
    amountMinor: told.amount as number, currency: told.currency as string,
  });
  const readRefund = ({ refund, status }: Record<string, unknown>): Refund => {
    const state = refundStates.get(status);
    if (!isName(refund) || !state) throw new Error("Unclear answer of the payment company");
    return { reference: refund, state };
  };

  return Object.freeze({
    name: "test",
    async start({ subjectId, amountMinor, currency, method, returnUrl, notifyUrl, key, expiresAt }: PaymentStart & Partial<LimitedStart>) {
      const { payment, page } = await call("/v1/payments", { key, amount: amountMinor, currency, method,
        description: subjectId, return_url: returnUrl, notify_url: notifyUrl, expires_at: expiresAt });
      if (!isName(payment) || typeof page !== "string" || !payPage.test(page)) {
        throw new Error("Unclear answer of the payment company");
      }
      return { reference: payment, url: page };
    },
    async readNotice(headers: Headers, raw: Uint8Array) {
      const time = headers.get("x-test-payment-time") ?? "";
      const signature = Buffer.from(headers.get("x-test-payment-signature") ?? "");
      const expected = Buffer.from(signTestNotice(settings.noticeSecret, time, raw));
      if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
      if (!/^\d{13}$/.test(time) || Math.abs(now() - Number(time)) > noticeAgeMs) return null;
      return read(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
    },
    look: async (reference: string) => read(await call(`/v1/payments/${encodeURIComponent(reference)}`)),
    refund: async ({ reference, amountMinor, currency, key }: RefundRequest & Partial<DueRefund>) => readRefund(
      await call(`/v1/payments/${encodeURIComponent(reference)}/refunds`, { key, amount: amountMinor, currency })),
    lookRefund: async (reference: string) => readRefund(await call(`/v1/refunds/${encodeURIComponent(reference)}`)),
  });
}
