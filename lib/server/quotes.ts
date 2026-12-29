// Quotes between a vendor and a supplier. Server only.
// The states and the tables are described in db/migrations/2026-12-24-19-quotes.sql.
import { permits } from "../membership.ts";
import { isOpen } from "./access-switches.ts";
import { isCommitUnknown } from "./db.ts";
import type { Member } from "./request.ts";
import { failed, readJson, refuse as answerRefusal, send, stop, type Result as Answered } from "./route.ts";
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

/** route.ts answers 403 for denied, 404 for missing, 503 for unavailable and unconfirmed, and 409 for
 * every other code. `stale` carries the revision of the current state. `sent` is a request that can no
 * longer be edited, `draft` has nothing to decline yet, `closed` was accepted or declined,
 * `partner_inactive` is a closed store or a supplier that left the directory, and `key_used` is the same
 * click key with different content. On accept, `out_of_stock` is an option with too little stock and
 * `option_gone` one that the supplier no longer has. */
const refusals = ["denied", "missing", "stale", "sent", "draft", "closed", "no_offer", "expired",
  "partner_inactive", "key_used", "out_of_stock", "option_gone", "unavailable", "unconfirmed"] as const;
type Refusal = typeof refusals[number];

type Result<T> = Answered<T, Refusal>;

/** In a request the prices are the ones on the supplier's page that day: a guide, not an offer. */
type Line = {
  productId: string; optionId: string | null; nameAr: string; nameEn: string;
  quantity: number; unitPriceMinor: number | null; totalMinor: number | null;
  /** The words of the option. Only on a line that has one. */
  optionAr?: string; optionEn?: string;
};
type Version = {
  version: number; sentAt: string | null; notes: string; currency: "SAR"; lines: Line[]; totalMinor: number | null;
  /** The supplier's files of this version, as piece 7 shows a file. Empty in a request. */
  files: unknown[];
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
// The same as the purpose 'quote-attachment' of piece 7.
const fileLimit = 10;

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const isKey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const isRevision = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
const isFileIds = (value: unknown): value is string[] => Array.isArray(value)
  && value.every(id => typeof id === "string" && /^f-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
  && new Set(value).size === value.length && value.length <= fileLimit;
const isYes = (value: unknown): value is "yes" => value === "yes";
const isQuantity = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= quantityLimit;
const isSavedRevision = (value: unknown): value is string =>
  typeof value === "string" && /^(?:0|[1-9][0-9]{0,17})$/.test(value);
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

type NewLine = { productId: string; optionId?: string; quantity: number; unitPriceMinor: number | null };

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
      const { read } = form(line,
        ["productId", "optionId", "quantity", ...(price === "none" ? [] : ["unitPriceMinor"])], wrong, prefix);
      const productId = read("productId", true, isId);
      const optionId = read("optionId", false, isId) ?? undefined;
      const quantity = read("quantity", true, isMinor);
      const unitPriceMinor = read("unitPriceMinor", price === "needed", isMinor);
      if (quantity === 0) wrong.set(prefix + "quantity", "invalid");
      if (quantity !== null && quantity > quantityLimit) wrong.set(prefix + "quantity", "too_large");
      if (lines.some(other => other.productId === productId && other.optionId === optionId))
        wrong.set(prefix + "productId", "duplicate");
      if (productId !== null && quantity !== null) lines.push({ productId, ...(optionId && { optionId }), quantity, unitPriceMinor });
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
    "deliveryDaysMin", "deliveryDaysMax", "notes", "attachmentIds"], errors);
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
    // Drafts that this person uploaded. Files that are at the version already stay without being named.
    attachmentIds: read("attachmentIds", false, isFileIds) ?? [],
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
  ({ ok: false, code: "invalid", errors: Object.fromEntries(errors) }) as const;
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
  if (outcome === "invalid") return { ok: false, code: outcome, errors: answer.fields as Record<string, FieldError> };
  if (!(refusals as readonly string[]).includes(outcome)) return refuse("unavailable");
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
  const result = await ask(member, "sourcing.change_quote($1,$2,$3,$4::bigint,$5::uuid,$6,$7::jsonb)",
    [side, action, id, revision, key, partnerId, content && JSON.stringify(content)],
    answer => ({ quote: present(answer.quote) }));
  if (side === "vendor" || may(member, ["supplier.quote.read"])) return result;
  // The database answers every change with the whole quote. The right to write shows none of it (Head, 29 December 2026).
  if (result.ok) return { ok: true, value: { quote: null } };
  return "errors" in result ? result : refuse(result.code);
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
  const available = read("available", false, isYes);
  const search = text("search", 100);
  return {
    page: Number(read("page", false, isPage) ?? 1), size: Number(read("size", false, isSize) ?? 10),
    ...(status && { status: status.split(",") }), ...(month && { month }), ...(category && { category }), ...(available && { available }),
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

/** What a quote can hold. A vendor names the supplier by its ID in the public directory, and gets no
 * picture while SOUQAK_SUPPLIER_PICTURES is off. */
export async function listProducts(member: Member, side: Side, supplierId: string | null, params: URLSearchParams): Shown {
  const found = await list(member, side === "vendor" ? "vendor.quote.request" : "supplier.quote.write", params, ["category", "search", "available"],
    "sourcing.list_products($1,$2,$3::jsonb)", [side, supplierId]);
  if (!found.ok || side === "supplier" || isOpen("supplierPictures")) return found;
  const products = (found.value.products as Record<string, unknown>[]).map(product => ({ ...product, pictureId: null }));
  return { ok: true, value: { ...found.value, products } };
}

type Minimum = Promise<Result<{ quantity: number; revision: string }>>;
const minimumOf = ({ quantity, revision }: Record<string, unknown>) =>
  ({ quantity: quantity as number, revision: revision as string });

/** The minimum order on the supplier's product form. The database also asks for the right to publish
 * when the product is published or waiting. `revision` is "0" when none was ever saved. */
export async function setMinimum(member: Member, productId: string, input: object): Minimum {
  const errors: Errors = new Map();
  const { read } = form(input, ["quantity", "revision"], errors);
  const quantity = read("quantity", true, isQuantity);
  const revision = read("revision", true, isSavedRevision);
  if (errors.size) return invalid(errors);
  if (!may(member, ["supplier.catalog.write"])) return refuse("denied");
  if (!isId(productId)) return refuse("missing");
  return ask(member, "sourcing.set_minimum($1,$2,$3::bigint)", [productId, quantity, revision], minimumOf);
}

export async function readMinimum(member: Member, productId: string): Minimum {
  if (!may(member, ["supplier.catalog.read"])) return refuse("denied");
  if (!isId(productId)) return refuse("missing");
  return ask(member, "sourcing.read_minimum($1)", [productId], minimumOf);
}

/** The stores a supplier may start a quote for. */
export const listTraders = (member: Member, params: URLSearchParams): Shown =>
  list(member, "supplier.quote.write", params, ["search"], "sourcing.list_traders($1::jsonb)", []);

/** `resolve` answers who is asking, from the checked session. `origin` comes from the settings,
 * never from a request header. */
export function createQuotes(resolve: (headers: Headers) => Promise<Member | null>, origin: string) {
  async function serve(request: Request, store: string, show: (member: Member, params: URLSearchParams) => Shown,
    change?: (member: Member, input: object) => Shown, saved?: number): Promise<Response> {
    const stopped = stop(request, origin, change ? ["GET", "POST"] : ["GET"]);
    if (stopped) return stopped;
    try {
      const member = await resolve(request.headers);
      if (!member) return answerRefusal(401, "signed_out");
      if (member.merchantId !== store) return answerRefusal(403, "denied");
      const params = new URL(request.url).searchParams;
      if (request.method === "GET" || !change) return send(await show(member, params));
      if (params.size) return answerRefusal(400, "invalid");
      const input = await readJson(request);
      if (input instanceof Response) return input;
      // A slow upload gives time to sign out or to lose a permission.
      const current = await resolve(request.headers);
      if (!current) return answerRefusal(401, "signed_out");
      if (current.accountId !== member.accountId || current.merchantId !== store) return answerRefusal(403, "denied");
      return send(await change(current, input), saved);
    } catch (error) {
      return failed(error);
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
    minimum: (request: Request, store: string, productId: string) => serve(request, store,
      member => readMinimum(member, productId),
      (member, input) => setMinimum(member, productId, input)),
    traders: (request: Request, store: string) => serve(request, store,
      (member, params) => listTraders(member, params)),
  };
}
