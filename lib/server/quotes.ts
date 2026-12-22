// Quotes between a vendor and a supplier. Server only.
// The states and the tables are described in db/migrations/2026-12-24-quotes.sql.
import { permits } from "../membership.ts";
import { isCommitUnknown } from "./db.ts";
import type { Member } from "./request.ts";
import { calculateQuoteLines } from "./supplier-quote.ts";

type Side = "vendor" | "supplier";

// The database checks the same names again.
const rights: Record<Side, Record<string, readonly string[]>> = {
  vendor: {
    draft: ["vendor.quote.request"],
    send: ["vendor.quote.request"],
    delete: ["vendor.quote.request"],
    accept: ["vendor.quote.accept"],
    decline: ["vendor.quote.decline"],
  },
  supplier: {
    draft: ["supplier.quote.write"],
    send: ["supplier.quote.write", "supplier.quote.send"],
    delete: ["supplier.quote.write"],
    decline: ["supplier.quote.decline"],
  },
};

type FieldError = "required" | "invalid" | "not_supported" | "not_found" | "duplicate" | "too_long"
  | "too_many" | "too_large" | "below_minimum" | "above_subtotal" | "in_past";
type Errors = Map<string, FieldError>;

const refusals = {
  denied: 403,
  missing: 404,
  // Somebody changed the quote since this person loaded it. `revision` names the current state.
  stale: 409,
  // The vendor's request was sent, so it cannot be edited or deleted any more.
  sent: 409,
  // Still a draft, so there is nothing to decline.
  draft: 409,
  // Accepted or declined.
  closed: 409,
  no_offer: 409,
  expired: 409,
  // The other store is closed, or the supplier left the directory before the request was sent.
  partner_inactive: 409,
  // The same click key came with different content.
  key_used: 409,
  unavailable: 503,
  // Saved or not, nobody knows. The person looks first, and may then repeat the same click key.
  unconfirmed: 503,
} as const;
type Refusal = keyof typeof refusals;

type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: "invalid"; fields: Record<string, FieldError> }
  | { ok: false; code: Refusal; revision?: string };

/** In a request the prices are the ones on the supplier's page that day: a guide, not an offer. */
type Line = {
  productId: string; optionId: string | null; nameAr: string; nameEn: string;
  quantity: number; unitPriceMinor: number | null; totalMinor: number | null;
};
type Version = {
  version: number; sentAt: string | null; notes: string; currency: "SAR"; lines: Line[]; totalMinor: number | null;
};
type VendorRequest = Version & { wantedBy: string | null; deliveryAddress: string };
/** The last day of an offer is a day in Riyadh. Every time is UTC. */
type Offer = Version & {
  validUntil: string | null; deliveryDaysMin: number | null; deliveryDaysMax: number | null;
  subtotalMinor: number | null; discountMinor: number | null; shippingMinor: number | null;
};
type Partner = { id: string; name: { ar: string; en: string }; city: { ar: string; en: string } | null };
type Status = "draft" | "requested" | "offered" | "expired" | "accepted" | "declined";
type Quote = {
  id: string; number: string; status: Status; revision: string; startedBy: Side; partner: Partner | null;
  createdAt: string; closedAt: string | null; closedBy: Side | null; orderId: string | null;
  request: VendorRequest | null;
  /** From new to old. Only the first can be accepted. */
  offers: Offer[];
  /** What this side has not sent yet. */
  draft: VendorRequest | Offer | null;
  history: { at: string; side: Side; action: string; version: number; actor: string | null }[];
};

const statuses: readonly string[] = ["draft", "requested", "offered", "expired", "accepted", "declined"];
const lineLimit = 100;
const quantityLimit = 1_000_000;

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const isKey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
const isMinor = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isDays = (value: unknown): value is number => isMinor(value) && value <= 365;
const isRiyal = (value: unknown): value is "SAR" => value === "SAR";
const isMonth = (value: unknown): value is string =>
  typeof value === "string" && /^2[0-9]{3}-(?:0[1-9]|1[0-2])$/.test(value);
const isStatusList = (value: unknown): value is string =>
  typeof value === "string" && value.split(",").every(status => statuses.includes(status));
const isPage = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,3}$/.test(value);
const isSize = (value: unknown): value is string => isPage(value) && Number(value) <= 50;
function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^2[0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const time = Date.parse(value);
  // 30 February would otherwise pass as a day in March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** Reads one object of the input and notes an error code for each field that is wrong. */
function form(input: object, known: readonly string[], errors: Errors, prefix = "") {
  // A Map, so that a key such as __proto__ is an unknown field like any other.
  const given = new Map<string, unknown>(Object.entries(input));
  for (const key of given.keys()) if (!known.includes(key)) errors.set(prefix + key, "not_supported");

  function read<T>(key: string, needed: boolean, fits: (value: unknown) => value is T): T | null {
    const value = given.get(key);
    // A missing field, null and an empty box all mean: not filled in.
    if (value === undefined || value === null || value === "") {
      if (needed) errors.set(prefix + key, "required");
      return null;
    }
    if (fits(value)) return value;
    errors.set(prefix + key, "invalid");
    return null;
  }

  function text(key: string, limit: number): string {
    const value = given.get(key) ?? "";
    // Line breaks are fine. Other control characters and broken text are not.
    if (typeof value !== "string" || /[\p{Cc}\p{Cs}\uFFFD]/u.test(value.replace(/[\t\n\r]/g, ""))) {
      errors.set(prefix + key, "invalid");
      return "";
    }
    const clean = value.replace(/\r\n?/g, "\n").trim();
    if (clean.length > limit) errors.set(prefix + key, "too_long");
    return clean;
  }

  return { given, read, text };
}

type NewLine = { productId: string; quantity: number; unitPriceMinor: number | null };

function readLines(input: unknown, price: "none" | "optional" | "needed", errors: Errors): NewLine[] | null {
  if (input === undefined || input === null || (Array.isArray(input) && !input.length)) errors.set("lines", "required");
  else if (!Array.isArray(input)) errors.set("lines", "invalid");
  else if (input.length > lineLimit) errors.set("lines", "too_many");
  else {
    const wrong: Errors = new Map();
    const lines: NewLine[] = [];
    for (const [index, line] of input.entries()) {
      const prefix = `lines.${index}.`;
      if (!isObject(line)) {
        wrong.set(`lines.${index}`, "invalid");
        continue;
      }
      const { given, read } = form(line,
        ["productId", "optionId", "quantity", ...(price === "none" ? [] : ["unitPriceMinor"])], wrong, prefix);
      const productId = read("productId", true, isId);
      const quantity = read("quantity", true, isMinor);
      const unitPriceMinor = read("unitPriceMinor", price === "needed", isMinor);
      // Sizes and colours do not exist yet.
      if ((given.get("optionId") ?? null) !== null) wrong.set(prefix + "optionId", "not_supported");
      if (quantity === 0) wrong.set(prefix + "quantity", "invalid");
      if (quantity !== null && quantity > quantityLimit) wrong.set(prefix + "quantity", "too_large");
      if (lines.some(other => other.productId === productId)) wrong.set(prefix + "productId", "duplicate");
      if (productId !== null && quantity !== null) lines.push({ productId, quantity, unitPriceMinor });
    }
    if (!wrong.size) return lines;
    for (const [field, code] of wrong) errors.set(field, code);
  }
  return null;
}

/** A draft may still miss what sending needs, but nothing in it may be wrong. */
function readRequest(input: object, errors: Errors) {
  const { given, read, text } = form(input, ["lines", "wantedBy", "deliveryAddress", "notes"], errors);
  return {
    lines: readLines(given.get("lines"), "none", errors),
    wantedBy: read("wantedBy", false, isDate),
    deliveryAddress: text("deliveryAddress", 500),
    notes: text("notes", 2000),
  };
}

function readOffer(input: object, send: boolean, errors: Errors) {
  const { given, read, text } = form(input, ["lines", "currency", "discountMinor", "shippingMinor", "validUntil",
    "deliveryDaysMin", "deliveryDaysMax", "notes"], errors);
  const lines = readLines(given.get("lines"), send ? "needed" : "optional", errors);
  read("currency", true, isRiyal);
  const discountMinor = read("discountMinor", false, isMinor) ?? 0;
  // Zero means free delivery. An empty box means the supplier forgot it.
  const shippingMinor = read("shippingMinor", send, isMinor);
  const deliveryDaysMin = read("deliveryDaysMin", send, isDays);
  const deliveryDaysMax = read("deliveryDaysMax", send, isDays);
  if (deliveryDaysMax !== null && deliveryDaysMax < Math.max(deliveryDaysMin ?? 0, 1))
    errors.set("deliveryDaysMax", "below_minimum");
  const offer = {
    validUntil: read("validUntil", send, isDate), deliveryDaysMin, deliveryDaysMax, notes: text("notes", 2000),
    discountMinor, shippingMinor,
  };
  if (!lines) return offer;

  // While prices are missing, only the priced lines have a total and the offer has none.
  const calculated = calculateQuoteLines(lines.flatMap(({ quantity, unitPriceMinor }, index) =>
    unitPriceMinor === null ? [] : [{ id: String(index), quantity, unitPriceHalalas: unitPriceMinor }]));
  if (calculated.status !== "calculated") {
    errors.set("lines", "too_large");
    return offer;
  }
  const totals = new Map(calculated.lines.map(line => [line.id, line.lineTotalHalalas]));
  const subtotalMinor = totals.size === lines.length ? calculated.totalHalalas : null;
  if (subtotalMinor !== null && discountMinor > subtotalMinor) errors.set("discountMinor", "above_subtotal");
  const totalMinor = subtotalMinor === null || shippingMinor === null ? null
    : subtotalMinor - discountMinor + shippingMinor;
  if (totalMinor !== null && !Number.isSafeInteger(totalMinor)) errors.set("shippingMinor", "too_large");
  return {
    ...offer, subtotalMinor, totalMinor,
    lines: lines.map((line, index) => ({ ...line, totalMinor: totals.get(String(index)) ?? null })),
  };
}

/** The guide total of a request. Worked out when shown, with the calculation of the offers. */
function withGuideTotals<T extends Version>(request: T): T {
  const calculated = calculateQuoteLines(request.lines.map(({ quantity, unitPriceMinor }, index) =>
    ({ id: String(index), quantity, unitPriceHalalas: unitPriceMinor })));
  if (calculated.status !== "calculated") return { ...request, totalMinor: null };
  return {
    ...request, totalMinor: calculated.totalHalalas,
    lines: request.lines.map((line, index) => ({ ...line, totalMinor: calculated.lines[index]?.lineTotalHalalas ?? null })),
  };
}

function present(stored: unknown): Quote | null {
  const quote = stored as Quote | null;
  return quote && {
    ...quote,
    request: quote.request && withGuideTotals(quote.request),
    draft: quote.draft?.version === 0 ? withGuideTotals(quote.draft) : quote.draft,
  };
}

const refuse = (code: Refusal) => ({ ok: false, code }) as const;
// fromEntries makes own properties, so no field name can reach the prototype.
const invalid = (errors: Errors) =>
  ({ ok: false, code: "invalid", fields: Object.fromEntries(errors) }) as const;
const may = (member: Member, needed: readonly string[]) => needed.every(right =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, right, member.merchantId));

async function ask<T>(member: Member, call: string, values: unknown[],
  pick: (answer: Record<string, unknown>) => T): Promise<Result<T>> {
  let answer: Record<string, unknown> | undefined;
  try {
    const { rows } = await member.query(`SELECT ${call} AS answer`, values);
    answer = rows[0]?.answer as typeof answer;
  } catch (error) {
    // The detail stays out of the answer: it can quote what somebody wrote.
    return refuse(isCommitUnknown(error) ? "unconfirmed" : "unavailable");
  }
  const outcome = answer?.outcome;
  if (!answer || typeof outcome !== "string") return refuse("unavailable");
  if (outcome === "ok") return { ok: true, value: pick(answer) };
  if (outcome === "invalid") return { ok: false, code: outcome, fields: answer.fields as Record<string, FieldError> };
  if (!Object.hasOwn(refusals, outcome)) return refuse("unavailable");
  return {
    ok: false, code: outcome as Refusal,
    ...(typeof answer.revision === "string" && { revision: answer.revision }),
  };
}

/** Every step of both sides. Without an id it starts a new quote.
 * `revision` is the state the person was looking at, `key` belongs to their one click. */
export async function changeQuote(member: Member, side: Side, id: string | null, input: object):
  Promise<Result<{ quote: Quote | null }>> {
  const errors: Errors = new Map();
  const contentName = side === "vendor" ? "request" : "offer";
  const partnerName = side === "vendor" ? "supplierId" : "traderId";
  const { given, read } = form(input,
    ["action", "key", contentName, id === null ? partnerName : "revision"], errors);
  const action = read("action", true, (value): value is string =>
    typeof value === "string" && Object.hasOwn(rights[side], value)
    && (id !== null || value === "draft" || value === "send"));
  const key = read("key", true, isKey);
  const revision = id === null ? null : read("revision", true, isRevision);
  const partnerId = id === null ? read(partnerName, true, isId) : null;
  let content = null;
  if (action === "draft" || action === "send") {
    const fields = read(contentName, true, isObject);
    if (fields) content = side === "vendor" ? readRequest(fields, errors) : readOffer(fields, action === "send", errors);
  } else if (action !== null && given.has(contentName)) errors.set(contentName, "not_supported");
  if (action === null || errors.size) return invalid(errors);

  if (!may(member, rights[side][action] ?? [])) return refuse("denied");
  if (id !== null && !isId(id)) return refuse("missing");
  return ask(member, "sourcing.change_quote($1,$2,$3,$4::bigint,$5::uuid,$6,$7::jsonb)",
    [side, action, id, revision, key, partnerId, content && JSON.stringify(content)],
    answer => ({ quote: present(answer.quote) }));
}

export async function readQuote(member: Member, side: Side, id: string): Promise<Result<{ quote: Quote | null }>> {
  if (!may(member, [`${side}.quote.read`])) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return ask(member, "sourcing.read_quote($1,$2)", [side, id], answer => ({ quote: present(answer.quote) }));
}

function readFilter(params: URLSearchParams, known: readonly string[], errors: Errors) {
  const { read, text } = form(Object.fromEntries(params), [...known, "page", "size"], errors);
  const status = read("status", false, isStatusList);
  const month = read("month", false, isMonth);
  const category = read("category", false, isId);
  const search = text("search", 100);
  return {
    page: Number(read("page", false, isPage) ?? 1), size: Number(read("size", false, isSize) ?? 10),
    ...(status && { status: status.split(",") }), ...(month && { month }), ...(category && { category }),
    ...(search && { search }),
  };
}

type Shown = Promise<Result<Record<string, unknown>>>;

async function list(member: Member, needed: string, params: URLSearchParams, known: readonly string[],
  call: string, values: unknown[]): Shown {
  const errors: Errors = new Map();
  const wanted = readFilter(params, known, errors);
  if (errors.size) return invalid(errors);
  if (!may(member, [needed])) return refuse("denied");
  return ask(member, call, [...values, JSON.stringify(wanted)],
    ({ outcome: _, ...answer }) => ({ ...answer, page: wanted.page, size: wanted.size }));
}

/** Filters: status (one or several, joined by commas), month in Riyadh (YYYY-MM), search, page, size. */
export const listQuotes = (member: Member, side: Side, params: URLSearchParams): Shown =>
  list(member, `${side}.quote.read`, params, ["status", "month", "search"], "sourcing.list_quotes($1,$2::jsonb)", [side]);

/** What a quote can hold. A vendor names the supplier by its ID in the public directory. */
export const listProducts = (member: Member, side: Side, supplierId: string | null, params: URLSearchParams): Shown =>
  list(member, side === "vendor" ? "vendor.quote.request" : "supplier.quote.write", params, ["category", "search"],
    "sourcing.list_products($1,$2,$3::jsonb)", [side, supplierId]);

/** The stores a supplier may start a quote for. */
export const listTraders = (member: Member, params: URLSearchParams): Shown =>
  list(member, "supplier.quote.write", params, ["search"], "sourcing.list_traders($1::jsonb)", []);

const headers = { "Cache-Control": "no-store" };
const bodyLimit = 65536;

async function readJson(request: Request): Promise<object | "not_json" | "too_large"> {
  const reader = request.body?.getReader();
  if (!reader) return "not_json";
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > bodyLimit) {
        void reader.cancel().catch(() => {});
        return "too_large";
      }
      chunks.push(value);
    }
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return isObject(input) ? input : "not_json";
  } catch {
    return "not_json";
  }
}

function reply(result: Result<Record<string, unknown>>, status = 200) {
  if (result.ok) return Response.json({ result: result.value }, { status, headers });
  if (result.code === "invalid")
    return Response.json({ error: result.code, fields: result.fields }, { status: 400, headers });
  return Response.json({ error: result.code, ...(result.revision && { revision: result.revision }) },
    { status: refusals[result.code], headers });
}

/** `resolve` answers who is asking, from the checked session. `origin` comes from the settings,
 * never from a request header. */
export function createQuotes(resolve: (headers: Headers) => Promise<Member | null>, origin: string) {
  const { host } = new URL(origin);

  async function serve(request: Request, store: string, show: (member: Member, params: URLSearchParams) => Shown,
    change?: (member: Member, input: object) => Shown, saved?: number): Promise<Response> {
    const failure = (status: number, error: string, extra?: Record<string, string>) =>
      Response.json({ error }, { status, headers: { ...headers, ...extra } });
    const write = request.method === "POST" && change !== undefined;
    if (!write && request.method !== "GET") return failure(405, "method", { Allow: change ? "GET, POST" : "GET" });
    const sent = request.headers.get("origin");
    if (request.headers.get("host") !== host || ((write || sent !== null) && sent !== origin)) return failure(403, "denied");

    try {
      const member = await resolve(request.headers);
      if (!member) return failure(401, "signed_out");
      if (member.merchantId !== store) return failure(403, "denied");
      const params = new URL(request.url).searchParams;
      if (!write) return reply(await show(member, params));
      if (params.size) return failure(400, "invalid");
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415, "not_json");
      const input = await readJson(request);
      if (typeof input === "string") return failure(input === "too_large" ? 413 : 400, input);
      // A slow upload gives time to sign out or to lose a permission.
      const current = await resolve(request.headers);
      if (!current) return failure(401, "signed_out");
      if (current.accountId !== member.accountId || current.merchantId !== store) return failure(403, "denied");
      return reply(await change(current, input), saved);
    } catch {
      return failure(503, "unavailable");
    }
  }

  return {
    quotes: (request: Request, side: Side, store: string) => serve(request, store,
      (member, params) => listQuotes(member, side, params),
      (member, input) => changeQuote(member, side, null, input), 201),
    quote: (request: Request, side: Side, store: string, id: string) => serve(request, store,
      member => readQuote(member, side, id),
      (member, input) => changeQuote(member, side, id, input)),
    products: (request: Request, side: Side, store: string, supplierId: string | null) => serve(request, store,
      (member, params) => listProducts(member, side, supplierId, params)),
    traders: (request: Request, store: string) => serve(request, store,
      (member, params) => listTraders(member, params)),
  };
}
