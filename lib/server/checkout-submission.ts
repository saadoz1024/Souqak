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
  type Amounts, type Answer, type Errors, type FieldError, type Line, type Order,
} from "./orders.ts";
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
const keyPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const methods: ReadonlySet<unknown> = new Set(["card", "apple_pay", "google_pay", "paypal"]);
// Used until the address book is joined. After that the page sends addressId and the database copies the address.
const addressLimits = { name: 120, phone: 16, address: 500, city: 100, region: 100, postalCode: 12, country: 60 };
const addressNeeds: ReadonlySet<string> = new Set(["name", "phone", "address"]);

function text(value: unknown, limit: number): string | FieldError | undefined {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return undefined;
  if (typeof value !== "string" || /[\p{Cc}\p{Cs}\uFFFD]/u.test(value.replace(/\r?\n/g, " "))) return "invalid";
  return value.trim().length > limit ? "too_long" : value.trim();
}

/** Checks what the page sent and keeps only what is known. `placing` is the final step, which needs all of it. */
function readChoice(input: Record<string, unknown>, placing: boolean):
  { choice: Record<string, unknown> } | { errors: Errors } {
  const { slugs, delivery, coupon, addressId, shipTo, method, key, review, ...unknown } = input;
  const errors = new Map<string, FieldError>(Object.keys(unknown).map(name => [name, "not_supported"]));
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

  const code = text(coupon, 40);
  if (code === "invalid" || code === "too_long") errors.set("coupon", code);
  else if (code) choice.coupon = code;

  if (addressId !== undefined) {
    if (typeof addressId === "string" && addressId.length <= 80 && slugPattern.test(addressId)) choice.addressId = addressId;
    else errors.set("addressId", "invalid");
  } else if (shipTo === undefined) need("shipTo");
  else if (!shipTo || typeof shipTo !== "object" || Array.isArray(shipTo)) errors.set("shipTo", "invalid");
  else {
    const given = shipTo as Record<string, unknown>;
    const address: Record<string, string> = {};
    for (const name of Object.keys(given)) if (!Object.hasOwn(addressLimits, name)) errors.set(`shipTo.${name}`, "not_supported");
    for (const [name, limit] of Object.entries(addressLimits)) {
      const value = text(given[name], limit);
      if (value === undefined) { if (addressNeeds.has(name)) errors.set(`shipTo.${name}`, "required"); }
      else if (value === "invalid" || value === "too_long") errors.set(`shipTo.${name}`, value);
      else address[name] = value;
    }
    if (address.phone && !/^\+[1-9][0-9]{7,14}$/.test(address.phone)) errors.set("shipTo.phone", "invalid");
    choice.shipTo = address;
  }

  if (method === undefined) need("method");
  else if (methods.has(method)) choice.method = method;
  else errors.set("method", "invalid");
  if (placing) {
    if (typeof key !== "string" || !keyPattern.test(key)) errors.set("key", key === undefined ? "required" : "invalid");
    if (typeof review !== "string" || !/^[0-9a-f]{64}$/.test(review)) errors.set("review", review ? "invalid" : "required");
  } else for (const [name, value] of Object.entries({ key, review })) if (value !== undefined) errors.set(name, "not_supported");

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
  if (typeof key !== "string" || !keyPattern.test(key)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_attempt($1::uuid) AS answer", [key], "order");
}

/** SIMULATED: `input.result` says how the payment ended. conflict: it had already ended otherwise, see `order`. */
export async function payOrder(person: Person, id: unknown, input: Record<string, unknown>): Promise<Answer<Order>> {
  if (!mayBuy(person)) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  const result = simulatedPayment.readResult(input);
  if (!result) return refuse("invalid", { errors: { result: input.result === undefined ? "required" : "invalid" } });
  return ask(person.query, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result], "order");
}

/** One handler for each route under app/api/shopper. */
export function createShopperOrders(resolve: (headers: Headers) => Promise<Person | null>, origin: string) {
  const enter = createOrderDoor(resolve, origin);
  return {
    review: (request: Request) => enter(request, reviewCheckout),
    attempt: (request: Request, key: string) => enter(request, person => readAttempt(person, key)),
    place: (request: Request) => enter(request, placeOrder),
    list: (request: Request) => enter(request, listOrders),
    read: (request: Request, id: string) => enter(request, person => readOrder(person, id)),
    pay: (request: Request, id: string) => enter(request, (person, input) => payOrder(person, id, input)),
  };
}

/** For the route files. Null without a database: they answer 404. */
export async function shopperOrders() {
  const site = await app();
  return site && createShopperOrders(headers => site.who.person(headers), site.origin);
}
