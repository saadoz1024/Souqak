// From the basket to one order, and its SIMULATED payment. Server only.
//
// 1. reviewCheckout shows lines, prices and charges, with a fingerprint of all of it in `review`.
// 2. placeOrder sends that fingerprint back with a key the page made for this attempt. The database
//    checks everything again, holds the stock and starts the payment, all together or not at all.
// 3. payOrder ends the payment. Only a success sells the pieces.
// When an answer is lost, readAttempt finds the order by its key. The same key never makes a second one.
import { shopperPermits } from "../membership.ts";
import {
  ask, createOrderDoor, isOrderId, listOrders, readOrder, refuse,
  type Amounts, type Answer, type Line, type Order,
} from "./orders.ts";
import {
  isKey, isRevision, record, text, unexpected, wrong, type Errors, type FieldError,
} from "./own-records.ts";
import { app, type Person } from "./request.ts";
import { simulatedPayment } from "./simulated-payment.ts";

type Unknown<T> = { [K in keyof T]: T[K] | null };

/** A null amount is a price or a charge that is missing. Show it as missing, never as free. */
export type Review = Unknown<Amounts> & {
  currency: "SAR";
  delivery: string | null;
  /** The fingerprint to send back. Null while this cannot be bought: see availability, coupon and shippingMinor. */
  review: string | null;
  /** Any outcome but ok says why the code does not work. below_minimum also carries the amounts. */
  coupon: null | { outcome: string; discountMinor?: number; minimumMinor?: number; basketMinor?: number;
    coupons?: { id: string; merchantId: string; code: string; kind: string; value: number; discountMinor: number }[] };
  deliveries: { service: string; shippingMinor: number | null; expectedOn: string | null; daysMin: number;
    daysMax: number; businessDays: boolean; orderBefore: string | null }[];
  stores: (Unknown<Amounts> & { merchantId: string; nameAr: string; nameEn: string; expectedOn: string | null;
    couponId: string | null; couponCode: string | null })[];
  lines: (Unknown<Omit<Line, "line" | "slug" | "productId" | "quantity" | "optionAr" | "optionEn">>
    & Pick<Line, "line" | "slug" | "productId" | "quantity"> & {
      merchantId: string;
      availability: "sufficient" | "insufficient" | "out-of-stock" | "unknown" | "unavailable";
    })[];
};

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const methods: ReadonlySet<unknown> = new Set(["card", "apple_pay", "google_pay", "paypal"]);

/** Checks what the page sent and keeps only what is known. `placing` is the final step, which needs all of it. */
function readChoice(input: Record<string, unknown>, placing: boolean):
  { choice: Record<string, unknown> } | { errors: Errors } {
  const { slugs, delivery, coupon, method } = input;
  const errors = new Map(unexpected(input,
    ["slugs", "delivery", "coupon", "address", "billing", "method", ...placing ? ["key", "review"] : []]));
  const choice: Record<string, unknown> = {};
  const need = (name: string) => { if (placing) errors.set(name, "required"); };

  if (slugs !== undefined) {
    if (Array.isArray(slugs) && slugs.length > 0 && slugs.length <= 200
      && slugs.every(slug => typeof slug === "string" && slug.length <= 200 && slugPattern.test(slug)))
      // The order of the ticks says nothing, so it must not make a repeated request look different.
      choice.slugs = [...new Set(slugs)].sort();
    else errors.set("slugs", "invalid");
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

/** One handler for each route under app/api/shopper. */
export function createShopperOrders(resolve: (headers: Headers) => Promise<Person | null>, origin: string) {
  const enter = createOrderDoor(resolve, origin);
  return {
    review: (request: Request) => enter(request, "POST", reviewCheckout),
    attempt: (request: Request, key: string) => enter(request, "GET", person => readAttempt(person, key)),
    place: (request: Request) => enter(request, "POST", placeOrder),
    list: (request: Request) => enter(request, "GET", listOrders),
    read: (request: Request, id: string) => enter(request, "GET", person => readOrder(person, id)),
    pay: (request: Request, id: string) => enter(request, "POST", (person, input) => payOrder(person, id, input)),
  };
}

/** For the route files. Null without a database: they answer 404. */
export async function shopperOrders() {
  const site = await app();
  return site && createShopperOrders(headers => site.who.person(headers), site.origin);
}
