// Accept, decline, ship and track. A store works only on its own share of an order, the buyer only on
// an own order. The tables and the second check of every permission are in
// db/migrations/2026-12-25-fulfilment.sql. Parcels come from a SIMULATED shipping company.
import { permits, shopperPermits } from "../membership.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { listStoreOrders } from "./orders.ts";
import { isKey, isRevision, record, unexpected, wrong, type Errors, type FieldError } from "./own-records.ts";
import type { Member, Person } from "./request.ts";
import { failed, readJson, refuse as reply, send, stop, type Result } from "./route.ts";
import { simulatedShippingCompany, type ShippingCompany, type Step } from "./shipping.ts";

/** vendor: the store's part of a shopper order. supplier: a wholesale order. */
export type Side = "vendor" | "supplier";
/** The one list of states. The screens' words are in Stage. */
export type State = "new" | "accepted" | "shipped" | "completed" | "cancelled";
export const stages = ["new", "being_prepared", "ready_to_ship", "shipped", "completed", "cancelled"] as const;
export type Stage = typeof stages[number];

export type Parcel = {
  number: string;
  madeAt: string;
  shippedAt: string | null;
  lines: { line: number; quantity: number }[];
  steps: Step[];
  label?: Record<string, unknown>;
  simulated: true;
};

type Stored = Omit<Parcel, "steps" | "simulated" | "label">;
type Shared = { number: string; receivedAt: string | null; parcels: Stored[] };
type Row = Record<string, unknown>;

type Failure = "denied" | "missing" | "stale" | "state" | "conflict" | "unavailable" | "unconfirmed";
export type Answer<T> = Result<T, Failure>;

const refuse = (code: Failure) => ({ ok: false, code }) as const;
const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;

const isShopOrder = (id: unknown): id is string =>
  typeof id === "string" && /^ord-[0-9]{6}-[0-9a-hjkmnp-tv-z]{8}$/.test(id);
const isSupplyOrder = (id: unknown): id is string => typeof id === "string" && /^so-[0-9]{4}-[0-9]{5,}$/.test(id);
const isStoreId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);

/** Runs one `SELECT souqak.<function>(...) AS answer`. */
async function ask<T>(query: Query, sql: string, values: unknown[], pick: (answer: Row) => T): Promise<Answer<T>> {
  let answer: Row | undefined;
  try {
    answer = (await query(sql, values)).rows[0]?.answer as Row | undefined;
  } catch (error) {
    if (isCommitUnknown(error)) return refuse("unconfirmed");
    const dbError = error as { code?: unknown; schema?: unknown; table?: unknown; constraint?: unknown } | null;
    // Different orders lock different rows. The losing insert rolls back its transaction before reaching here.
    if (dbError?.code === "23505" && dbError.schema === "souqak" && dbError.table === "fulfilment_actions"
      && dbError.constraint === "fulfilment_actions_pkey") return refuse("conflict");
    // Only the code: the text of a database error can quote what a person typed.
    console.error("Fulfilment request failed", dbError?.code ?? "no code");
    return refuse("unavailable");
  }
  switch (answer?.outcome) {
    case "ok": return { ok: true, value: pick(answer) };
    case "invalid": return invalid(answer.errors as Errors);
    case "stale": return { ok: false, code: "stale", revision: String(answer.revision) };
    case "denied": case "missing": case "state": case "conflict": return refuse(answer.outcome);
    default: return refuse("unavailable");
  }
}

function withSteps(parcels: Stored[], receivedAt: string | null, company: ShippingCompany): Parcel[] {
  return parcels.map(parcel => ({ ...parcel, steps: company.steps(parcel, receivedAt), simulated: true }));
}

/** A seller's share, with the tracking steps and the label of each parcel. */
function sellerView(order: Shared & { shipTo?: Row; deliveryAddress?: string }, company: ShippingCompany) {
  const to = order.shipTo ?? { address: order.deliveryAddress };
  return { ...order, simulated: true, parcels: withSteps(order.parcels, order.receivedAt, company)
    .map(parcel => ({ ...parcel, label: company.label(parcel.number, order.number, to) })) };
}

const may = ({ accountId, merchantId, memberships }: Member, action: string) =>
  permits({ userId: accountId, merchantId }, memberships, action, merchantId);

const idOf = (side: Side) => side === "vendor" ? isShopOrder : isSupplyOrder;

export async function readSellerOrder(member: Member, side: Side, id: unknown,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  if (!may(member, `${side}.order.read`)) return refuse("denied");
  if (!idOf(side)(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_fulfilment($1,$2) AS answer", [side, id],
    answer => sellerView(answer.order as Shared, company));
}

// Which fields each step of a seller takes besides action, key and revision.
const fields = { accept: [], decline: ["reason"], pack: ["lines"], ship: ["lines"] } as const;

function readLines(value: unknown): { line: number; quantity: number }[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) return null;
  const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 1_000_000;
  const lines = value.map(record);
  return lines.every(line => line && !unexpected(line, ["line", "quantity"]).length
    && whole(line.line) && whole(line.quantity)) ? lines as { line: number; quantity: number }[] : null;
}

/** accept, decline, pack or ship, on the revision that the person saw. */
export async function changeSellerOrder(member: Member, side: Side, id: unknown, input: Row,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  const { action, key, revision } = input;
  if (typeof action !== "string" || !Object.hasOwn(fields, action)) return invalid({ action: wrong(action) });
  const step = action as keyof typeof fields;
  if (!may(member, `${side}.order.${step === "accept" || step === "decline" ? "accept" : "ship"}`)) {
    return refuse("denied");
  }
  if (!idOf(side)(id)) return refuse("missing");

  const errors: [string, FieldError][] = unexpected(input, ["action", "key", "revision", ...fields[step]]);
  if (!isKey(key)) errors.push(["key", wrong(key)]);
  if (!isRevision(revision)) errors.push(["revision", wrong(revision)]);
  const given: Row = {};
  if (step === "decline") {
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!reason) errors.push(["reason", "required"]);
    else if (reason.length > 500) errors.push(["reason", "too_long"]);
    given.reason = reason;
  }
  if (step === "pack" || step === "ship") {
    if (input.lines !== undefined) {
      const lines = readLines(input.lines);
      if (!lines) errors.push(["lines", "invalid"]);
      given.lines = lines;
    }
    given.number = company.number();
  }
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.fulfil($1,$2,$3,$4,$5,$6::jsonb) AS answer",
    [side, id, step, revision, key, JSON.stringify(given)], answer => sellerView(answer.order as Shared, company));
}

function supplyOrderFilters(input: Row, extra: readonly string[]) {
  const errors: [string, FieldError][] = unexpected(input, ["stage", "search", "from", "to", "product", ...extra]);
  const stage = input.stage ?? null;
  if (stage !== null && !(stages as readonly unknown[]).includes(stage)) errors.push(["stage", "invalid"]);
  const search = typeof input.search === "string" ? input.search.trim() || null : null;
  if (input.search !== undefined && typeof input.search !== "string") errors.push(["search", "invalid"]);
  if (search && search.length > 100) errors.push(["search", "too_long"]);
  const day = (name: "from" | "to") => {
    const value = input[name];
    if (value === undefined) return null;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000-")) {
      const date = new Date(value + "T00:00:00Z");
      if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
    }
    errors.push([name, "invalid"]);
    return null;
  };
  const from = day("from");
  const to = day("to");
  if (from && to && from > to) errors.push(["to", "invalid"]);
  const product = typeof input.product === "string" ? input.product.trim() || null : null;
  if (input.product !== undefined && typeof input.product !== "string") errors.push(["product", "invalid"]);
  if (product && product.length > 100) errors.push(["product", "too_long"]);
  return { errors, values: [stage, search, from, to, product] };
}

/** The supplier's wholesale orders: search, filter by stage, pages and a count for each stage. */
export async function listSupplyOrders(member: Member, input: Row): Promise<Answer<unknown>> {
  if (!may(member, "supplier.order.read")) return refuse("denied");
  const { errors, values } = supplyOrderFilters(input, ["page", "size"]);
  const number = (name: string, preset: number, most: number) => {
    const value = input[name] ?? String(preset);
    if (typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= most) return Number(value);
    errors.push([name, "invalid"]);
    return preset;
  };
  const page = number("page", 1, 100_000);
  const size = number("size", 10, 50);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.find_wholesale($1,$2,$3::date,$4::date,$5,$6,$7) AS answer",
    [...values, page, size],
    answer => answer.page);
}

export const supplyOrderExportPermission = "supplier.order.export";
export const supplyOrderExportFields = ["number", "trader-name", "total", "stage", "products", "quantity", "placed-at"] as const;
type ExportColumn = "order_number" | "trader_name" | "total_sar" | "status" | "products" | "quantity" | "placed_at";
type SupplyExport = { columns: ExportColumn[]; rows: Partial<Record<ExportColumn, string | number>>[]; tooMany?: true };

export async function exportSupplyOrders(member: Member, input: Row): Promise<Answer<SupplyExport>> {
  if (!may(member, supplyOrderExportPermission)) return refuse("denied");
  const { errors, values } = supplyOrderFilters(input, ["lang"]);
  const lang = input.lang ?? "en";
  if (lang !== "ar" && lang !== "en") errors.push(["lang", "invalid"]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.export_wholesale($1,$2,$3::date,$4::date,$5,$6) AS answer",
    [...values, lang], answer => answer as SupplyExport);
}

export function supplyOrdersCsv({ columns, rows }: SupplyExport): string {
  const cell = (value: string | number | undefined) => {
    if (typeof value === "number") return String(value);
    const text = (value ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ");
    const safe = /^\s*[=+@\-＝＋＠－]/u.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + [columns.join(","), ...rows.map(row => columns.map(column => cell(row[column])).join(","))].join("\r\n") + "\r\n";
}

/** The vendor's side of a wholesale order. */
export async function readPurchase(member: Member, id: unknown,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  if (!may(member, "vendor.order.read")) return refuse("denied");
  if (!isSupplyOrder(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_purchase($1) AS answer", [id],
    answer => purchaseView(answer.order as Shared, company));
}

function purchaseView(order: Shared, company: ShippingCompany) {
  return { ...order, simulated: true, parcels: withSteps(order.parcels, order.receivedAt, company) };
}

export async function receivePurchase(member: Member, id: unknown, input: Row,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  if (!may(member, "vendor.order.receive")) return refuse("denied");
  if (!isSupplyOrder(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["revision"]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.receive_purchase($1,$2) AS answer", [id, input.revision],
    answer => purchaseView(answer.order as Shared, company));
}

type Tracking = { id: string; number: string; stores: (Row & { receivedAt: string | null; parcels: Stored[] })[] };

function buyerView(answer: Row, company: ShippingCompany) {
  const order = answer.order as Tracking;
  return {
    ...order, simulated: true,
    // A driver has no account, so nobody can be reached from here.
    driverContact: "not_available",
    stores: order.stores.map(store => ({ ...store, parcels: withSteps(store.parcels, store.receivedAt, company) })),
  };
}

/** The parcels, steps and expected day of the own order. */
export async function readTracking(person: Person, id: unknown,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  if (!shopperPermits(person.accountId, "shopper.order.read")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_tracking($1) AS answer", [id], answer => buyerView(answer, company));
}

/** "Order received" for one store's part, once. A second click gets the same answer. */
export async function confirmReceived(person: Person, id: unknown, input: Row,
  company: ShippingCompany = simulatedShippingCompany): Promise<Answer<unknown>> {
  if (!shopperPermits(person.accountId, "shopper.order.receive")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["merchantId", "revision"]);
  if (!isStoreId(input.merchantId)) errors.push(["merchantId", wrong(input.merchantId)]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(person.query, "SELECT souqak.confirm_received($1,$2,$3) AS answer", [id, input.merchantId, input.revision],
    answer => buyerView(answer, company));
}

/** The way into every route here: our own site, a signed-in person, readable input. A read gets the
 * search of the address as its input. The work itself checks the permission. */
export function createFulfilmentDoor<Who extends { accountId: string }>(
  resolve: (headers: Headers) => Promise<Who | null>, origin: string,
) {
  return async (request: Request, methods: readonly ("GET" | "POST")[],
    work: (who: Who, input: Row, method: string) => Promise<Answer<unknown> | Awaited<ReturnType<typeof listStoreOrders>>>,
  ): Promise<Response> => {
    const stopped = stop(request, origin, methods);
    if (stopped) return stopped;
    try {
      const who = await resolve(request.headers);
      if (!who) return reply(401, "signed_out");
      let input: Row = Object.fromEntries(new URL(request.url).searchParams);
      let current: Who | null = who;
      if (request.method === "POST") {
        const body = await readJson(request);
        if (body instanceof Response) return body;
        input = body;
        // The body can arrive slowly. The person must still be signed in.
        current = await resolve(request.headers);
      }
      if (current?.accountId !== who.accountId) return reply(401, "signed_out");
      return send(await work(current, input, request.method) as Answer<unknown>);
    } catch (error) {
      return failed(error);
    }
  };
}

/** The answer of every route here while no database is configured. */
export const closed = () => reply(404, "missing");
