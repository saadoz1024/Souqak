// The one order record: what a shopper and a store may read of it. Server only.
// The tables and the second check of every permission are in db/migrations/2026-12-24-orders.sql.
import { permits, shopperPermits } from "../membership.ts";
import type { Review } from "./checkout-submission.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import type { Member, Person } from "./request.ts";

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

export type FieldError = "required" | "invalid" | "too_long" | "not_supported";
export type Errors = Record<string, FieldError>;

export type Refusal = {
  ok: false;
  /**
   * changed: not what the person saw, `review` holds what it is now.
   * open: an earlier order still waits for its payment, it is in `order`.
   * unconfirmed: saved or not, nobody knows. Read the order or the attempt again. Never pay twice,
   * and never show it as done.
   */
  code: "denied" | "missing" | "invalid" | "empty" | "changed" | "open" | "conflict" | "unavailable" | "unconfirmed";
  errors?: Errors;
  order?: Order;
  review?: Review;
};
export type Answer<T> = { ok: true; value: T } | Refusal;

const statuses: Record<Refusal["code"], number> = {
  denied: 403, missing: 404, invalid: 400, empty: 409, changed: 409, open: 409, conflict: 409,
  unavailable: 503, unconfirmed: 503,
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
  const errors: [string, FieldError][] = Object.keys(input)
    .filter(key => !["status", "page", "size"].includes(key)).map(key => [key, "not_supported"]);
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

export async function readStoreOrder(member: Member, id: unknown): Promise<Answer<StoreOrder>> {
  if (!mayReadStore(member)) return refuse("denied");
  if (!isOrderId(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_store_order($1) AS answer", [id], "order");
}

const headers = { "Cache-Control": "no-store" };
const bodyLimit = 65_536;
export const closed = (status: number) => new Response(null, { status, headers });

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      length += part.value.length;
      if (length > bodyLimit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(part.value);
    }
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function reply(answer: Answer<unknown>) {
  if (answer.ok) return Response.json({ result: answer.value }, { headers });
  const { code, errors, order, review } = answer;
  return Response.json({ error: code, fields: errors, order, review }, { status: statuses[code], headers });
}

type Work = (person: Person, input: Record<string, unknown>) => Promise<Answer<unknown>>;

/** The way into every order route: the right site, a signed-in person, readable input. The work
 * itself checks the permission. `origin` comes from the settings, never from a request header. */
export function createOrderDoor(resolve: (headers: Headers) => Promise<Person | null>, origin: string) {
  const { host } = new URL(origin);
  return async (request: Request, work: Work): Promise<Response> => {
    const write = request.method === "POST";
    const sent = request.headers.get("origin");
    if (request.headers.get("host") !== host || ((write || sent !== null) && sent !== origin)) return closed(403);
    try {
      const person = await resolve(request.headers);
      if (!person) return closed(401);
      if (!write) return reply(await work(person, Object.fromEntries(new URL(request.url).searchParams)));
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return closed(415);
      const input = await readJson(request);
      return input ? reply(await work(person, input)) : closed(400);
    } catch {
      return closed(503);
    }
  };
}
