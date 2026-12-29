// The one order record: what a shopper and a store may read of it. Server only.
// The tables and the second check of every permission are in db/migrations/2026-12-24-16-orders.sql.
import { permits, shopperPermits } from "../membership.ts";
import type { Review } from "./checkout-submission.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { unexpected, type Errors, type FieldError } from "./own-records.ts";
import type { Member, Person } from "./request.ts";
import { answer, failed, readJson, refuse as reply, stop } from "./route.ts";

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
    provider: "simulated";
    method: PaymentMethod;
    status: "processing" | "succeeded" | "failed" | "abandoned" | "expired";
  };
  currency: "SAR";
  stores: (Amounts & {
    merchantId: string;
    nameAr: string;
    nameEn: string;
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
  currency: "SAR";
  steps: Step[];
  lines: Line[];
};

export type Page<T> = { orders: T[]; total: number; page: number; size: number };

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

/** Calls one database function. `name` is the part of its answer that the caller wants. */
export async function ask<T>(query: Query, sql: string, values: unknown[], name: string): Promise<Answer<T>> {
  let answer: Record<string, unknown> | undefined;
  try {
    answer = (await query(sql, values)).rows[0]?.answer as typeof answer;
  } catch (error) {
    // Only the code: the message of a database error can quote what the person typed.
    console.error("Order request failed", (error as { code?: unknown } | null)?.code ?? "no code");
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
  const { outcome, ...rest } = answer ?? {};
  if (outcome === "ok") return { ok: true, value: rest[name] as T };
  return typeof outcome === "string" && Object.hasOwn(statuses, outcome)
    ? refuse(outcome as Refusal["code"], rest) : refuse("unavailable");
}

function readPage(input: Record<string, unknown>): { values: [unknown, number, number] } | { errors: Errors } {
  const errors: [string, FieldError][] = unexpected(input, ["status", "page", "size"]);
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

/** The paid parts of one store, newest first. The routes belong to the pieces for shipping and the store pages. */
export async function listStoreOrders(member: Member, input: Record<string, unknown>): Promise<Answer<Page<StoreOrder>>> {
  if (!mayReadStore(member)) return refuse("denied");
  const checked = readPage(input);
  if ("errors" in checked) return refuse("invalid", checked);
  return ask(member.query, "SELECT souqak.list_store_orders($1,$2,$3) AS answer", checked.values, "page");
}

/** The states a store searches by. processing: accepted or shipped. */
export const orderStates = ["new", "processing", "completed", "cancelled"] as const;
export type OrderState = typeof orderStates[number];
/** Days in Riyadh, today included. */
const periodDays: Readonly<Record<string, number | null>> = { "7d": 7, "30d": 30, "90d": 90, all: null };
/** The counts follow the period and the search, whatever state is chosen. */
export type FoundOrders = Page<Pick<StoreOrder, "id" | "number" | "status" | "placedAt" | "totalMinor" | "lines">> & { counts: Record<"all" | OrderState, number> };
/** What the vendor's home may show of one order: the store's own part, and nothing about the customer. The fields are chosen in
 * db/migrations/2026-12-29-vendor-order-details.sql. */
export type StoreOrderDetails = Omit<Amounts, "savingsMinor"> & {
  id: string;
  number: string;
  status: StoreOrder["status"];
  placedAt: string;
  currency: "SAR";
  /** amountMinor: the unit price times the quantity. The discount belongs to the order. */
  lines: Pick<Line, "line" | "nameAr" | "nameEn" | "optionAr" | "optionEn" | "quantity" | "unitPriceMinor" | "amountMinor">[];
};

/** find_store_orders answers with store_order_view, which also says where the order goes and how it was paid. Only what the list shows
 * leaves the database. */
const foundList = `SELECT jsonb_set(answer, '{page,orders}', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', one->'id', 'number', one->'number',
    'status', one->'status', 'placedAt', one->'placedAt', 'totalMinor', one->'totalMinor', 'lines', one->'lines') ORDER BY place), '[]')
  FROM jsonb_array_elements(answer->'page'->'orders') WITH ORDINALITY AS row(one, place))) AS answer
  FROM (SELECT souqak.find_store_orders($1,$2,$3::date,$4,$5) AS answer OFFSET 0) found`;

/** Finds paid parts of one store by order number or product name, period and state. Without a period: all time.
 * For the vendor's home, which needs the right to the products too. */
export async function findStoreOrders(member: Member, input: Record<string, unknown>, now = Date.now()): Promise<Answer<FoundOrders>> {
  return find(member, input, now, [], foundList);
}

/** The same list with the order that is open over it. `opened` is null for every order that this store has no paid part of,
 * whatever the reason. One statement reads both, so the row and the details can never tell different things, and a right that
 * is gone by then refuses both. */
export async function openStoreOrder(member: Member, input: Record<string, unknown>, id: unknown, now = Date.now()):
Promise<Answer<FoundOrders & { opened: StoreOrderDetails | null }>> {
  return find(member, input, now, [isOrderId(id) ? id : null], `WITH seen AS MATERIALIZED
    (SELECT (${foundList}) AS list, souqak.read_store_order_details($6) AS details)
    SELECT CASE WHEN list->>'outcome' = 'ok' AND details->>'outcome' <> 'denied'
    THEN jsonb_set(list, '{page,opened}', coalesce(details->'order', 'null')) ELSE '{"outcome": "denied"}' END AS answer FROM seen`);
}

async function find<T extends FoundOrders>(member: Member, input: Record<string, unknown>, now: number, more: unknown[], sql: string): Promise<Answer<T>> {
  if (!mayReadStore(member) || !permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships,
    "vendor.catalog.read", member.merchantId)) return refuse("denied");
  const { search: typed = "", period = "all", status = null, ...rest } = input;
  const paged = readPage(rest);
  const errors: Errors = "errors" in paged ? { ...paged.errors } : {};
  if (status !== null && !(orderStates as readonly unknown[]).includes(status)) errors.status = "invalid";
  if (typeof period !== "string" || !Object.hasOwn(periodDays, period)) errors.period = "invalid";
  // PostgreSQL text cannot hold a NUL.
  if (typeof typed !== "string" || typed.includes("\0")) errors.search = "invalid";
  else if (typed.trim().length > 100) errors.search = "too_long";
  if ("errors" in paged || Object.keys(errors).length) return refuse("invalid", { errors });
  const days = periodDays[period as string] ?? null;
  // Riyadh is three hours ahead of UTC all year.
  const from = days === null ? null : new Date(now + 3 * 3_600_000 - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const [, page, size] = paged.values;
  return ask(member.query, sql, [status, (typed as string).trim() || null, from, page, size, ...more], "page");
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
