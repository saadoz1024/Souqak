// The one order record: what a shopper and a store may read of it. Server only.
// The tables and the second check of every permission are in db/migrations/2026-12-24-16-orders.sql.
import { permits, shopperPermits } from "../membership.ts";
import { shownLogo, shownPicture } from "../product-picture.ts";
import type { Review } from "./checkout-submission.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { unexpected, type Errors, type FieldError } from "./own-records.ts";
import type { Member, Person } from "./request.ts";
import { answer, failed, readJson, refuse as reply, stop } from "./route.ts";
import { isTrial } from "./shipping.ts";

/** Whole halalas. savings is what the lines already cost less than before. It is not taken off again. */
export type Amounts = {
  itemsMinor: number;
  savingsMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
};

/** Numbered from 1 inside each store. */
export type Line = {
  line: number;
  productId: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  /** The size or colour that was bought. Null for a product without options. */
  optionId: string | null;
  optionAr: string | null;
  optionEn: string | null;
  /** The picture of today. Null when there is none, and once the product left the shop. */
  image: string | null;
  quantity: number;
  unitPriceMinor: number;
  originalPriceMinor: number;
  amountMinor: number;
  discountMinor: number;
};

/** new: waits for the store. accepted: being packed. completed: received. */
export type PartStatus = "unpaid" | "new" | "accepted" | "shipped" | "completed" | "cancelled";
type Step = { status: PartStatus; at: string };

export type ShipTo = { name: string; phone: string; [field: string]: unknown };
export type PaymentMethod = "card" | "apple_pay" | "google_pay" | "paypal";

export type Order = Amounts & {
  id: string;
  number: string;
  /** Before the payment, how that went. After it, the part that is furthest behind. */
  status: "awaiting_payment" | "payment_failed" | "abandoned" | "expired" | Exclude<PartStatus, "unpaid">;
  placedAt: string;
  paidAt: string | null;
  heldUntil: string;
  revision: string;
  delivery: string;
  shipTo: ShipTo;
  /** For the invoice. A store never sees it. */
  billTo: ShipTo;
  couponCode: string | null;
  payment: {
    /** The payment company, "simulated", or "none" when there was nothing to pay. See also shownOrder. */
    provider: string;
    method: PaymentMethod;
    status: "processing" | "succeeded" | "failed" | "abandoned" | "expired";
  };
  currency: "SAR";
  stores: (Amounts & {
    merchantId: string;
    nameAr: string;
    nameEn: string;
    /** Souqak approved the store's application. */
    verified: boolean;
    /** Null without a logo, and while the pages of the stores are closed. */
    logo: string | null;
    status: PartStatus;
    expectedOn: string;
    receivedAt: string | null;
    revision: string;
    steps: Step[];
    lines: Line[];
  })[];
};

/** One store's own part. It names no other store and never the total of the whole order. */
export type StoreOrder = Amounts & {
  id: string;
  number: string;
  status: Exclude<PartStatus, "unpaid">;
  placedAt: string;
  expectedOn: string;
  receivedAt: string | null;
  revision: string;
  delivery: string;
  /** Without the phone, until the owner decides. */
  shipTo: Omit<ShipTo, "phone">;
  couponCode: string | null;
  paymentMethod: PaymentMethod;
  /** The payment was a test: no money came in. */
  paymentSimulated: boolean;
  currency: "SAR";
  steps: Step[];
  /** The SKU of today, to find the goods on the shelf. A shopper never gets it. */
  lines: (Line & { sku: string | null })[];
};

/** The words of the screens for a seller's share. ready_to_ship: accepted, and every piece is in a parcel that waits. */
export const stages = ["new", "being_prepared", "ready_to_ship", "shipped", "completed", "cancelled"] as const;
export type Stage = typeof stages[number];

export type Page<T> = { orders: T[]; total: number; page: number; size: number };
export type StorePage = Page<StoreOrder & { stage: Stage }> & { counts: Partial<Record<Stage, number>> };

export type Refusal = {
  ok: false;
  /**
   * changed: not what the person saw, `review` holds what it is now.
   * stale, missing: `field` names the chosen address that changed or is gone.
   * open: an earlier order still waits for its payment, it is in `order`.
   * cannot_order: a store in it does not take this person's orders. Never say that they are blocked.
   * payment_closed: nobody can pay on this server, so nothing is ordered and no stock is held.
   * unconfirmed: saved or not, nobody knows. Read the order or the attempt again. Never pay twice,
   * and never show it as done.
   */
  code: "denied" | "missing" | "stale" | "invalid" | "empty" | "changed" | "open" | "conflict" | "cannot_order" | "unavailable" | "unconfirmed" | "payment_closed";
  errors?: Errors;
  field?: string;
  revision?: string;
  order?: Order;
  review?: Review;
};
export type Answer<T> = { ok: true; value: T } | Refusal;

const statuses: Record<Refusal["code"], number> = {
  denied: 403, missing: 404, invalid: 400, stale: 409, empty: 409, changed: 409, open: 409, conflict: 409,
  cannot_order: 409,
  unavailable: 503, unconfirmed: 503, payment_closed: 503,
};
const partStatuses: ReadonlySet<unknown> = new Set(["new", "accepted", "shipped", "completed", "cancelled"]);

export const refuse = (code: Refusal["code"], extra?: Omit<Refusal, "ok" | "code">): Refusal => ({ ok: false, code, ...extra });
export const isOrderId = (id: unknown): id is string =>
  typeof id === "string" && /^ord-[0-9]{6}-[0-9a-hjkmnp-tv-z]{8}$/.test(id);

type Row = Record<string, unknown>;

/** An order, or one store's part of it, as the database answers it: here with the pictures that a page can show. */
export function shownOrder(order: Row): Row {
  const lines = (part: Row) => (part.lines as Line[]).map(line => ({ ...line, image: line.image && shownPicture(line.image) }));
  // An order without any part has `stores: null`. It is still an order, and must not close the whole list.
  if (!("stores" in order)) return { ...order, lines: lines(order) };
  return { ...order, stores: ((order.stores ?? []) as Row[]).map(({ logoFileId, ...store }) =>
    ({ ...store, logo: shownLogo(logoFileId as string | null), lines: lines(store) })) };
}

/** Calls one database function. `name` is the part of its answer that the caller wants. */
export async function ask<T>(query: Query, sql: string, values: unknown[], name: string): Promise<Answer<T>> {
  let answer: Row | undefined;
  try {
    answer = (await query(sql, values)).rows[0]?.answer as typeof answer;
  } catch (error) {
    // Only the code: the message of a database error can quote what the person typed.
    console.error("Order request failed", (error as { code?: unknown } | null)?.code ?? "no code");
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
  const { outcome, ...rest } = answer ?? {};
  // A refusal can hold an order too: the one that still waits for its payment.
  if (rest.order) rest.order = shownOrder(rest.order as Row);
  const page = rest.page as { orders?: Row[] } | undefined;
  if (page?.orders) page.orders = page.orders.map(shownOrder);
  if (outcome === "ok") return { ok: true, value: rest[name] as T };
  return typeof outcome === "string" && Object.hasOwn(statuses, outcome)
    ? refuse(outcome as Refusal["code"], rest) : refuse("unavailable");
}

function readPage(input: Record<string, unknown>, more: string[] = ["status"]): { values: [unknown, number, number] } | { errors: Errors } {
  const errors: [string, FieldError][] = unexpected(input, ["page", "size", ...more]);
  const number = (key: string, preset: number, most: number) => {
    const value = input[key] ?? String(preset);
    if (typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= most) return Number(value);
    errors.push([key, "invalid"]);
    return preset;
  };
  const page = number("page", 1, 100_000);
  const size = number("size", 10, 50);
  const status = input.status ?? null;
  if (status !== null && !partStatuses.has(status)) errors.push(["status", "invalid"]);
  return errors.length ? { errors: Object.fromEntries(errors) } : { values: [status, page, size] };
}

/** The person's own orders, newest first. Attempts that were never paid are not in the list. */
export async function listOrders(person: Person, input: Record<string, unknown>): Promise<Answer<Page<Order>>> {
  if (!shopperPermits(person.accountId, "shopper.order.read")) return refuse("denied");
  const checked = readPage(input);
  if ("errors" in checked) return refuse("invalid", checked);
  return ask(person.query, "SELECT souqak.list_orders($1,$2,$3) AS answer", checked.values, "page");
}

/** Somebody else's order and one that never existed give the same answer. */
export async function readOrder(person: Person, id: unknown): Promise<Answer<Order>> {
  if (!shopperPermits(person.accountId, "shopper.order.read")) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_order($1) AS answer", [id], "order");
}

const mayReadStore = ({ accountId, merchantId, memberships }: Member) =>
  permits({ userId: accountId, merchantId }, memberships, "vendor.order.read", merchantId);

const isProduct = (id: unknown) => id === null || typeof id === "string" && id.length > 0 && id.length <= 200;

/**
 * The paid parts of one store, newest first, by `status`, `stage` and `product` (its id). `counts` follow the status and
 * the product, not the stage. The routes belong to the pieces for shipping and the store pages.
 */
export async function listStoreOrders(member: Member, input: Record<string, unknown>): Promise<Answer<StorePage>> {
  if (!mayReadStore(member)) return refuse("denied");
  const checked = readPage(input, ["status", "stage", "product"]);
  const { stage = null, product = null } = input;
  const errors: Errors = "errors" in checked ? checked.errors : {};
  if (stage !== null && !(stages as readonly unknown[]).includes(stage)) errors.stage = "invalid";
  if (!isProduct(product)) errors.product = "invalid";
  if ("errors" in checked || Object.keys(errors).length) return refuse("invalid", { errors });
  return ask(member.query, "SELECT souqak.list_store_orders($1,$2,$3,$4,$5) AS answer", [...checked.values, stage, product], "page");
}

/** One waybill to print. `lines` is everything in the parcel. `to` never holds a phone number. */
export type WaitingParcel = {
  orderId: string;
  order: string;
  placedAt: string;
  number: string;
  madeAt: string;
  /** Invented, so it is not valid for shipping. */
  simulated: boolean;
  lines: (Pick<Line, "productId" | "nameAr" | "nameEn" | "optionAr" | "optionEn" | "quantity">)[];
  /** The store as the buyer saw it in the order. */
  from: { nameAr: string; nameEn: string };
  to: { name: string; address: string; district: string | null; city: string; postalCode: string | null; country: string; shortAddress: string | null };
};

/** The parcels of one store that are packed and not shipped, oldest first. `product`: only those with this product in them. */
export async function listWaitingParcels(member: Member, input: Record<string, unknown>):
  Promise<Answer<{ parcels: WaitingParcel[]; total: number; page: number; size: number }>> {
  if (!mayReadStore(member)) return refuse("denied");
  const checked = readPage(input, ["product"]);
  const { product = null } = input;
  const errors: Errors = "errors" in checked ? checked.errors : {};
  if (!isProduct(product)) errors.product = "invalid";
  if ("errors" in checked || Object.keys(errors).length) return refuse("invalid", { errors });
  const [, page, size] = checked.values;
  const result = await ask<{ parcels: Omit<WaitingParcel, "simulated">[]; total: number; page: number; size: number }>(
    member.query, "SELECT souqak.list_waiting_parcels($1,$2,$3) AS answer", [product, page, size], "page");
  if (!result.ok) return result;
  return { ok: true, value: { ...result.value, parcels: result.value.parcels.map(parcel => ({ ...parcel, simulated: isTrial(parcel.number) })) } };
}

export async function readStoreOrder(member: Member, id: unknown): Promise<Answer<StoreOrder>> {
  if (!mayReadStore(member)) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_store_order($1) AS answer", [id], "order");
}

function send(result: Answer<unknown>): Response {
  if (result.ok) return answer(result.value);
  const { code, errors, field, revision, order, review } = result;
  return reply(statuses[code], code, { fields: errors, field, revision, order, review });
}

type Work = (person: Person, input: Record<string, unknown>) => Promise<Answer<unknown>>;

/** The way into every order route: our own site, a signed-in person, readable input. The work itself
 * checks the permission. A read gets the search of the address as its input. */
export function createOrderDoor(resolve: (headers: Headers) => Promise<Person | null>, origin: string) {
  return async (request: Request, method: "GET" | "POST", work: Work): Promise<Response> => {
    const stopped = stop(request, origin, [method]);
    if (stopped) return stopped;
    try {
      const person = await resolve(request.headers);
      if (!person) return reply(401, "signed_out");
      if (method === "GET") return send(await work(person, Object.fromEntries(new URL(request.url).searchParams)));
      const input = await readJson(request);
      if (input instanceof Response) return input;
      // The body can arrive slowly. The person must still be signed in.
      const current = await resolve(request.headers);
      return current?.accountId === person.accountId ? send(await work(current, input)) : reply(401, "signed_out");
    } catch (error) {
      return failed(error);
    }
  };
}

/** The answer of every order route while no database is configured. */
export const closed = () => reply(404, "missing");
