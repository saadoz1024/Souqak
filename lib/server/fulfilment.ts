// Accept, decline, ship and track. A store works only on its own share of an order, the buyer only on
// an own order. The tables and the second check of every permission are in
// db/migrations/2026-12-25-fulfilment.sql and the delivery-company migration. `company` is the connected delivery
// company, or null while delivery is off: every order can still be read, but no new parcel can be made.
import { permits, shopperPermits } from "../membership.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { shownOrder, stages, type listStoreOrders, type listWaitingParcels } from "./orders.ts";
import { isKey, isRevision, record, unexpected, wrong, type Errors, type FieldError } from "./own-records.ts";
import type { Member, Person } from "./request.ts";
import { failed, readJson, refuse as reply, send, stop, type Result } from "./route.ts";
import { isTrial, isTrialCompany, type Asked, type Label, type ShipmentRequest, type ShippingCompany, type Step } from "./shipping.ts";

/** vendor: the store's part of a shopper order. supplier: a wholesale order. */
export type Side = "vendor" | "supplier";
/** The one list of states. The screens' words are `stages` in orders.ts. */
export type State = "new" | "accepted" | "shipped" | "completed" | "cancelled";

export type Parcel = {
  number: string;
  madeAt: string;
  shippedAt: string | null;
  lines: { line: number; quantity: number }[];
  steps: Step[];
  /** For a seller only: where it goes, without the buyer's phone. The company's own label: readParcelLabel. */
  label?: { simulated: boolean; number: string; order: string; to: Row };
  /** Invented: made before a real company was connected, or by the test version. */
  simulated: boolean;
};

type Stored = Omit<Parcel, "steps" | "simulated" | "label"> & { deliveredAt?: string | null };
type Shared = { number: string; receivedAt: string | null; parcels: Stored[] };
type Row = Record<string, unknown>;

/** delivery_off: a parcel must be made, and no delivery company is connected. unconfirmed: the database or the company
 * did not answer in time. The same request again never makes a second parcel or shipment. */
type Failure = "denied" | "missing" | "stale" | "state" | "conflict" | "delivery_off" | "unavailable" | "unconfirmed";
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
    // Only the code: the text of a database error can quote what a person typed.
    console.error("Fulfilment request failed", (error as { code?: unknown } | null)?.code ?? "no code");
    return refuse("unavailable");
  }
  switch (answer?.outcome) {
    // The last two: souqak.fulfil wants the company to be asked first.
    case "ok": case "shipment": case "look": return { ok: true, value: pick(answer) };
    case "invalid": return invalid(answer.errors as Errors);
    case "stale": return { ok: false, code: "stale", revision: String(answer.revision) };
    case "denied": case "missing": case "state": case "conflict": case "delivery_off": return refuse(answer.outcome);
    default: return refuse("unavailable");
  }
}

/** The buyer's "order received" also says that a parcel arrived, when the company never did. */
function withSteps(parcels: Stored[], receivedAt: string | null): Parcel[] {
  return parcels.map(parcel => {
    const arrived = parcel.deliveredAt ?? receivedAt;
    const steps: Step[] = [{ step: "label_created", at: parcel.madeAt }];
    if (parcel.shippedAt) steps.push({ step: "handed_over", at: parcel.shippedAt });
    if (parcel.shippedAt && arrived) steps.push({ step: "delivered", at: arrived });
    return { ...parcel, steps, simulated: isTrial(parcel.number) };
  });
}

/** A seller's share, with the tracking steps and the address of each parcel. A store's part names only pictures that
 * open, as every other read of it does. A wholesale order has none. The database leaves the buyer's phone out, and it is
 * taken out here again: a store never reads it. */
function sellerView(side: Side, stored: Row, company: ShippingCompany | null) {
  const order = (side === "vendor" ? shownOrder(stored) : stored) as Shared & { shipTo?: Row; deliveryAddress?: string };
  const { phone: _phone, ...to } = order.shipTo ?? { address: order.deliveryAddress };
  return { ...order, ...(order.shipTo && { shipTo: to }), shipping: !company ? "off" : isTrialCompany(company) ? "trial" : "on",
    parcels: withSteps(order.parcels, order.receivedAt).map(parcel => ({ ...parcel,
      label: { simulated: parcel.simulated, number: parcel.number, order: order.number, to } })) };
}

const may = ({ accountId, merchantId, memberships }: Member, action: string) =>
  permits({ userId: accountId, merchantId }, memberships, action, merchantId);

const idOf = (side: Side) => side === "vendor" ? isShopOrder : isSupplyOrder;

export async function readSellerOrder(member: Member, side: Side, id: unknown, company: ShippingCompany | null): Promise<Answer<unknown>> {
  if (!may(member, `${side}.order.read`)) return refuse("denied");
  if (!idOf(side)(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_fulfilment($1,$2) AS answer", [side, id],
    answer => sellerView(side, answer.order as Row, company));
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

/** The company's answer, or null when it gave none within `ms`: then nobody knows, and the same question comes again. */
async function answered<T>(ms: number, call: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DOMException("No answer in time", "TimeoutError")), ms); });
  try {
    return await Promise.race([call(), late]);
  } catch (error) {
    // Never the text: it can hold the buyer's address or phone.
    const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
    console.error("The delivery company gave no answer:", code ?? name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Tells the company that nobody needs these any more. What it does not confirm stays "unwanted" in the database. */
const giveUp = (member: Member, company: ShippingCompany, shipments: readonly Asked[], ms: number) =>
  Promise.all(shipments.map(async ({ key, reference }) => {
    const said = await answered(ms, () => company.cancel({ key, reference }));
    if (said) await ask(member.query, "SELECT souqak.end_shipment($1,$2,NULL) AS answer", [key, said], () => null);
  }));

/** accept, decline, pack or ship, on the revision that the person saw. `ms`: how long the company may take for one answer. */
export async function changeSellerOrder(member: Member, side: Side, id: unknown, input: Row,
  company: ShippingCompany | null, ms = 10_000): Promise<Answer<unknown>> {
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
  }
  if (errors.length) return invalid(Object.fromEntries(errors));
  const call = (shipment: Row) => ask(member.query, "SELECT souqak.fulfil($1,$2,$3,$4,$5,$6::jsonb) AS answer",
    [side, id, step, revision, key, JSON.stringify({ ...given, shipment })], answer => answer);
  const shown = (answer: Answer<Row>): Answer<unknown> =>
    answer.ok ? { ok: true, value: sellerView(side, answer.value.order as Row, company) } : answer;

  // The first call checks everything, and does it when the company is not needed. Otherwise the order is as it was.
  const first = await call({ company: company?.name ?? null });
  if (!first.ok || !company || first.value.outcome === "ok") return shown(first);

  if (first.value.outcome === "look") {
    const waiting = first.value.shipments as Asked[];
    const seen = await answered(ms, () => Promise.all(waiting.map(one => company.look(one))));
    if (!seen) return refuse("unconfirmed");
    // The company has one of them, so the goods are on their way to the buyer.
    if (seen.some(({ state }) => state !== "registered" && state !== "cancelled" && state !== "other")) return refuse("state");
    const declined = await call({ company: company.name, looked: true });
    if (declined.ok) await giveUp(member, company, waiting, ms);
    return shown(declined);
  }

  const wanted = first.value.shipment as ShipmentRequest;
  const made = await answered(ms, () => company.create(wanted));
  if (!made) return refuse("unconfirmed");
  const { number, reference } = made;
  const done = await call({ company: company.name, key: wanted.key, number, reference });
  // Refused for good: somebody changed the order meanwhile. After any other failure the same request finds it again.
  if (!done.ok && !["unavailable", "unconfirmed"].includes(done.code)) {
    const moved = await ask(member.query, "SELECT souqak.end_shipment($1,'unwanted',$2) AS answer", [wanted.key, reference],
      answer => answer.moved === true);
    if (moved.ok && moved.value) await giveUp(member, company, [{ key: wanted.key, reference }], ms);
  }
  return shown(done);
}

/** The company's own label for one parcel, to print. "missing" also for a parcel of another company or an old invented one. */
export async function readParcelLabel(member: Member, side: Side, id: unknown, number: unknown,
  company: ShippingCompany | null, ms = 10_000): Promise<Answer<Label>> {
  if (!may(member, `${side}.order.read`)) return refuse("denied");
  if (!idOf(side)(id) || typeof number !== "string" || !/^[!-~]{4,64}$/.test(number)) return refuse("missing");
  if (!company) return refuse("delivery_off");
  const found = await ask(member.query, "SELECT souqak.read_shipment($1,$2,$3,$4) AS answer", [side, id, number, company.name],
    answer => answer.shipment as Asked);
  if (!found.ok) return found;
  const label = await answered(ms, () => company.label(found.value));
  return label ? { ok: true, value: label } : refuse("unconfirmed");
}

/** The supplier's wholesale orders: search, filter by stage, pages and a count for each stage. */
export async function listSupplyOrders(member: Member, input: Row): Promise<Answer<unknown>> {
  if (!may(member, "supplier.order.read")) return refuse("denied");
  const errors: [string, FieldError][] = unexpected(input, ["stage", "search", "page", "size"]);
  const number = (name: string, preset: number, most: number) => {
    const value = input[name] ?? String(preset);
    if (typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= most) return Number(value);
    errors.push([name, "invalid"]);
    return preset;
  };
  const page = number("page", 1, 100_000);
  const size = number("size", 10, 50);
  const stage = input.stage ?? null;
  if (stage !== null && !(stages as readonly unknown[]).includes(stage)) errors.push(["stage", "invalid"]);
  const search = typeof input.search === "string" ? input.search.trim() || null : null;
  if (search && search.length > 100) errors.push(["search", "too_long"]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.list_wholesale($1,$2,$3,$4) AS answer", [stage, search, page, size],
    answer => answer.page);
}

/** The vendor's side of a wholesale order. */
export async function readPurchase(member: Member, id: unknown): Promise<Answer<unknown>> {
  if (!may(member, "vendor.order.read")) return refuse("denied");
  if (!isSupplyOrder(id)) return refuse("missing");
  return ask(member.query, "SELECT souqak.read_purchase($1) AS answer", [id], answer => {
    const order = answer.order as Shared;
    return { ...order, parcels: withSteps(order.parcels, order.receivedAt) };
  });
}

export async function receivePurchase(member: Member, id: unknown, input: Row): Promise<Answer<unknown>> {
  if (!may(member, "vendor.order.receive")) return refuse("denied");
  if (!isSupplyOrder(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["revision"]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(member.query, "SELECT souqak.receive_purchase($1,$2) AS answer", [id, input.revision],
    answer => answer.order);
}

type Tracking = { id: string; number: string; stores: (Row & { receivedAt: string | null; parcels: Stored[] })[] };

function buyerView(answer: Row) {
  const order = answer.order as Tracking;
  return {
    ...order,
    // A driver has no account, so nobody can be reached from here.
    driverContact: "not_available",
    stores: order.stores.map(store => ({ ...store, parcels: withSteps(store.parcels, store.receivedAt) })),
  };
}

/** The parcels, steps and expected day of the own order. */
export async function readTracking(person: Person, id: unknown): Promise<Answer<unknown>> {
  if (!shopperPermits(person.accountId, "shopper.order.read")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  return ask(person.query, "SELECT souqak.read_tracking($1) AS answer", [id], buyerView);
}

/** "Order received" for one store's part, once. A second click gets the same answer. */
export async function confirmReceived(person: Person, id: unknown, input: Row): Promise<Answer<unknown>> {
  if (!shopperPermits(person.accountId, "shopper.order.receive")) return refuse("denied");
  if (!isShopOrder(id)) return refuse("missing");
  const errors: [string, FieldError][] = unexpected(input, ["merchantId", "revision"]);
  if (!isStoreId(input.merchantId)) errors.push(["merchantId", wrong(input.merchantId)]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  return ask(person.query, "SELECT souqak.confirm_received($1,$2,$3) AS answer", [id, input.merchantId, input.revision],
    buyerView);
}

/** The way into every route here: our own site, a signed-in person, readable input. A read gets the
 * search of the address as its input. The work itself checks the permission. */
export function createFulfilmentDoor<Who extends { accountId: string }>(
  resolve: (headers: Headers) => Promise<Who | null>, origin: string,
) {
  return async (request: Request, methods: readonly ("GET" | "POST")[],
    work: (who: Who, input: Row, method: string) => Promise<Answer<unknown> | Awaited<ReturnType<typeof listStoreOrders | typeof listWaitingParcels>>>,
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
