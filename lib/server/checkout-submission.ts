// From the basket to one order. Server only.
//
// 1. reviewCheckout shows lines, prices and charges, with a fingerprint of all of it in `review`.
// 2. placeOrder sends that fingerprint back with a key the page made for this attempt. The database
//    checks everything again, holds the stock and starts the payment, all together or not at all.
// 3. payOrder ends the SIMULATED payment. With a payment company, payments.ts starts and ends it.
//    Only a success sells the pieces.
// When an answer is lost, readAttempt finds the order by its key. The same key never makes a second one.
import { shopperPermits } from "../membership.ts";
import { shortAddressRequired } from "./addresses.ts";
import { integrations } from "./integrations.ts";
import {
  ask, createOrderDoor, isOrderId, listOrders, readOrder, refuse,
  type Amounts, type Answer, type Line, type Order, type Refusal,
} from "./orders.ts";
import {
  isKey, isRevision, record, text, unexpected, wrong, type Errors, type FieldError,
} from "./own-records.ts";
import { withPaymentsLogin } from "./payments.ts";
import { app, type Person } from "./request.ts";
import { simulatedPayment, simulatedPaymentOpen } from "./simulated-payment.ts";

type Unknown<T> = { [K in keyof T]: T[K] | null };

/** A null amount is a price or a charge that is missing. Show it as missing, never as free. */
export type Review = Unknown<Amounts> & {
  currency: "SAR";
  delivery: string | null;
  /** The name of the payment company, or "simulated". Null: nobody can pay here. Say so and keep the button off,
   * placing and paying are refused. */
  payment: string | null;
  /** The fingerprint to send back. Null while this cannot be bought: see availability, coupon and shippingMinor. */
  review: string | null;
  /** Any outcome but ok says why the code does not work. below_minimum also carries the amounts. */
  coupon: null | { outcome: string; discountMinor?: number; minimumMinor?: number; basketMinor?: number;
    coupons?: { id: string; merchantId: string; code: string; kind: string; value: number; discountMinor: number }[] };
  deliveries: { service: string; shippingMinor: number | null; expectedOn: string | null; daysMin: number;
    daysMax: number; businessDays: boolean; orderBefore: string | null }[];
  stores: (Unknown<Amounts> & { merchantId: string; nameAr: string; nameEn: string; expectedOn: string | null;
    couponId: string | null; couponCode: string | null })[];
  lines: (Unknown<Omit<Line, "line" | "slug" | "productId" | "quantity">>
    & Pick<Line, "line" | "slug" | "productId" | "quantity"> & {
      merchantId: string;
      availability: "sufficient" | "insufficient" | "out-of-stock" | "unknown" | "unavailable" | "choose";
    })[];
};

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const optionPattern = /^v-[a-z0-9-]{1,80}$/;
const methods: ReadonlySet<unknown> = new Set(["card", "apple_pay", "google_pay", "paypal"]);

export type TickedLine = { slug: string; optionId: string | null };

/** One line is a product and, when it is sold in options, the chosen one. Null when one is unreadable. */
export function readLines(input: unknown): TickedLine[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > 200) return null;
  const lines = new Map<string, TickedLine>();
  for (const given of input) {
    const { slug, optionId = null, ...rest } = record(given) ?? {};
    if (typeof slug !== "string" || slug.length > 200 || !slugPattern.test(slug) || Object.keys(rest).length
      || (optionId !== null && (typeof optionId !== "string" || !optionPattern.test(optionId)))) return null;
    lines.set(`${slug}/${optionId ?? ""}`, { slug, optionId });
  }
  // The order of the ticks says nothing, so it must not make a repeated request look different.
  return [...lines].sort(([a], [b]) => a < b ? -1 : 1).map(([, line]) => line);
}

/** Checks what the page sent and keeps only what is known. `placing` is the final step, which needs all of it. */
function readChoice(input: Record<string, unknown>, placing: boolean):
  { choice: Record<string, unknown> } | { errors: Errors } {
  const { lines, delivery, coupon, method } = input;
  const errors = new Map(unexpected(input,
    ["lines", "delivery", "coupon", "address", "billing", "method", ...placing ? ["key", "review"] : []]));
  const choice: Record<string, unknown> = {};
  const need = (name: string) => { if (placing) errors.set(name, "required"); };

  // The ticked lines of the basket. Left out: all of them.
  if (lines !== undefined) {
    const ticked = readLines(lines);
    if (ticked) choice.lines = ticked;
    else errors.set("lines", "invalid");
  }
  if (delivery === undefined) need("delivery");
  else if (typeof delivery === "string" && delivery.length <= 40 && slugPattern.test(delivery)) choice.delivery = delivery;
  else errors.set("delivery", "invalid");

  // An empty box is no coupon.
  const code = text(coupon ?? "", 40);
  if ("value" in code) choice.coupon = code.value;
  else if (code.error !== "required") errors.set("coupon", code.error);

  // From the address book, in the version on the person's screen. Without billing the bill goes to address.
  for (const name of ["address", "billing"]) {
    if (input[name] === undefined) {
      if (name === "address") need(name);
      continue;
    }
    const chosen = record(input[name]);
    if (chosen && isKey(chosen.id) && isRevision(chosen.revision) && Object.keys(chosen).length === 2)
      choice[name] = { id: chosen.id, revision: chosen.revision };
    else errors.set(name, wrong(input[name]));
  }

  if (method === undefined) need("method");
  else if (methods.has(method)) choice.method = method;
  else errors.set("method", "invalid");
  if (placing) {
    if (!isKey(input.key)) errors.set("key", wrong(input.key));
    if (typeof input.review !== "string" || !/^[0-9a-f]{64}$/.test(input.review)) errors.set("review", wrong(input.review));
  }

  // It goes along with every choice, so that an address from before the setting is found too.
  if (shortAddressRequired()) choice.shortAddressRequired = true;
  return errors.size ? { errors: Object.fromEntries(errors) } : { choice };
}

const mayBuy = (person: Person) => shopperPermits(person.accountId, "shopper.checkout.submit");

// Gives back what others left unpaid, so that this person can buy it. The checkout does not depend on it.
const freeStock = (person: Person) => person.query("SELECT souqak.expire_unpaid_orders(20)").catch(() => {});

export async function reviewCheckout(person: Person, input: Record<string, unknown>): Promise<Answer<Review>> {
  if (!mayBuy(person)) return refuse("denied");
  const checked = readChoice(input, false);
  if ("errors" in checked) return refuse("invalid", checked);
  await freeStock(person);
  return ask(person.query, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(checked.choice)], "review");
}

export async function placeOrder(person: Person, input: Record<string, unknown>): Promise<Answer<Order>> {
  if (!mayBuy(person)) return refuse("denied");
  const checked = readChoice(input, true);
  if ("errors" in checked) return refuse("invalid", checked);
  await freeStock(person);
  return ask(person.query, "SELECT souqak.place_order($1::uuid,$2,$3::jsonb) AS answer",
    [input.key, input.review, JSON.stringify(checked.choice)], "order");
}

/** What became of one attempt. missing: nothing was saved, so the same key may be sent again. */
export async function readAttempt(person: Person, key: unknown): Promise<Answer<Order>> {
  if (!shopperPermits(person.accountId, "shopper.order.read")) return refuse("denied");
  if (!isKey(key)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_attempt($1::uuid) AS answer", [key], "order");
}

/** SIMULATED: `input.result` says how the payment ended. conflict: it had already ended otherwise, see `order`. */
export async function payOrder(person: Person, id: unknown, input: Record<string, unknown>): Promise<Answer<Order>> {
  if (!mayBuy(person)) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  const result = simulatedPayment.readResult(input);
  if (!result) return refuse("invalid", { errors: { result: wrong(input.result) } });
  return ask(person.query, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result], "order");
}

/** Who takes the payment on this server, see Review.payment. */
type Payer = () => Promise<string | null>;

/** The connected company. Null also without the payments login: then its payment could neither start nor end. */
const paymentCompany: Payer = async () => (await withPaymentsLogin(integrations().payment))?.payment.name ?? null;

/**
 * An order as its owner sees it. The database writes "simulated" on every new one, and the company only when the payment
 * starts. Before that the company is named here, or the page would show the simulated payment instead of going there.
 * A wrong payment setting never stops anybody from reading an order.
 */
export async function shownOrder(order: Order, payer: Payer = paymentCompany): Promise<Order> {
  if (order.status !== "awaiting_payment" || order.payment.provider !== "simulated") return order;
  const provider = await payer().catch(() => null) ?? "simulated";
  return { ...order, payment: { ...order.payment, provider } };
}

/** One handler for each route under app/api/shopper. */
export function createShopperOrders(resolve: (headers: Headers) => Promise<Person | null>, origin: string,
  payer: Payer = async () => null) {
  const enter = createOrderDoor(resolve, origin);
  const withPayer = async (review: Review): Promise<Review> => ({ ...review, payment: await payer() });
  const refused = async ({ order, review, ...rest }: Refusal): Promise<Refusal> => ({
    ...rest, ...(order && { order: await shownOrder(order, payer) }), ...(review && { review: await withPayer(review) }),
  });
  const shown = async (answer: Answer<Order>): Promise<Answer<Order>> =>
    answer.ok ? { ok: true, value: await shownOrder(answer.value, payer) } : refused(answer);
  return {
    review: (request: Request) => enter(request, "POST", async (person, input) => {
      const result = await reviewCheckout(person, input);
      return result.ok ? { ok: true, value: await withPayer(result.value) } : refused(result);
    }),
    attempt: (request: Request, key: string) => enter(request, "GET", async person => shown(await readAttempt(person, key))),
    place: (request: Request) => enter(request, "POST", async (person, input) => {
      if (!mayBuy(person)) return refuse("denied");
      // Before anything is saved: an order that nobody can pay would only hold stock.
      if (!await payer()) return refuse("payment_closed");
      return shown(await placeOrder(person, input));
    }),
    list: (request: Request) => enter(request, "GET", async (person, input) => {
      const result = await listOrders(person, input);
      if (!result.ok) return result;
      const orders = await Promise.all(result.value.orders.map(order => shownOrder(order, payer)));
      return { ok: true, value: { ...result.value, orders } };
    }),
    read: (request: Request, id: string) => enter(request, "GET", async person => shown(await readOrder(person, id))),
    // Here the shopper says how it ended, so it is closed beside a company.
    pay: (request: Request, id: string) => enter(request, "POST", async (person, input) => {
      if (!mayBuy(person)) return refuse("denied");
      return await payer() === "simulated" ? payOrder(person, id, input) : refuse("payment_closed");
    }),
  };
}

/** For the route files. Null without a database: they answer 404. */
export async function shopperOrders() {
  const site = await app();
  return site && createShopperOrders(headers => site.who.person(headers), site.origin, async () =>
    await paymentCompany() ?? (simulatedPaymentOpen(site.origin, process.env) ? "simulated" : null));
}
