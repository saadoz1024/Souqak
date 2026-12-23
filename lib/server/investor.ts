// What an investor sees of stores that agreed, and the enquiries between them. Server only.
// Information and introductions only: no money, no advice. Consent, plan and permission are checked
// again in db/migrations/2026-12-26-investors.sql, which also counts nothing on its own.
import { closed } from "./access-switches.ts";
import { toCsv } from "./exports.ts";
import { call, createRoute, invalid, isKey, isRevision, record, refuse, text, unexpected, wrong,
  type Errors, type FieldError, type Result, type Route } from "./own-records.ts";
import type { Query } from "./db.ts";
import { messagesOpen } from "./messages.ts";
import { createRead, may, readPaging, readPeriod, readSearch, type Actor } from "./reports.ts";
import { failed, send } from "./route.ts";

type Resolve = (headers: Headers) => Actor | null | Promise<Actor | null>;

export type Group = "sales" | "growth" | "orders" | "products";
/** `closed` by the store, `locked` by the plan of the investor. */
export type Access = Record<Group, "open" | "closed" | "locked">;
/** Zero is zero. `null` always comes with why. A sum adds up only the weeks that are shown themselves:
 *  `weeksLeftOut` is how many had too few orders, and is absent when there was none. */
export type Measure = { value: number | null; weeksLeftOut?: number; reason?: "closed" | "locked" | "no_data"
  | "no_period_before" | "not_counted" | "too_few_stores" | "too_few_orders" };
export type Consent = Record<Group, boolean> & { revision: string; agreedAt: string | null };
export type Card = { store: string; name: { ar: string; en: string }; city: string | null; categories: string[] };
export type Summary = Card & { access: Access; salesMinor: Measure; salesGrowthPercent: Measure; orders: Measure;
  ordersGrowthPercent: Measure; averageOrderMinor: Measure; newCustomers: Measure; repurchasePercent: Measure;
  returnPercent: Measure };
export type Details = {
  /** Whole weeks that are over, Sunday to Saturday. Never a single day. */
  weeks: { from: string; to: string; salesMinor: Measure; orders: Measure; salesGrowthPercent: Measure }[];
  /** The weeks that end in the month. It hides what they hide: `weeksLeftOut`. */
  months: { month: string; from: string; to: string; salesMinor: Measure }[];
  /** Only products with enough orders in at least one week. */
  products: { value: { productId: string; nameAr: string; nameEn: string; image: string | null; sold: Measure;
    totalMinor: Measure; salesGrowthPercent: Measure }[] | null; reason?: "closed" | "locked" };
};
/** `from` and `to` are the last 1, 4 or 13 whole weeks for 7, 30 or 90 days. There are no free dates. */
export type StoreView = Summary & Details & { from: string; to: string; currency: "SAR"; chat: string;
  watched: boolean };
export type Comparison = { from: string; to: string; currency: "SAR";
  stores: ((Summary & Details & { available: true }) | { store: string; available: false })[];
  market: Record<"salesMinor" | "salesGrowthPercent" | "orders" | "ordersGrowthPercent" | "averageOrderMinor"
    | "newCustomers" | "repurchasePercent" | "returnPercent", Measure> };
export type StoreList = { page: number; size: number; currency: "SAR"; total: number;
  /** `weeksLeftOut`: of all stores in `totalSalesMinor` together. */
  totalSalesMinor: number | null; weeksLeftOut: number; averageGrowthPercent: number | null; categories: string[]; cities: string[];
  stores: (Card & { watched: boolean; access: Access; salesMinor: Measure; salesGrowthPercent: Measure;
    orders: Measure })[] };

const interests = ["partnership", "growth", "operating", "other"];
const states = ["new", "read", "answered", "declined", "withdrawn"];
const groups: Group[] = ["sales", "growth", "orders", "products"];
const storeId = (value: unknown): value is string => typeof value === "string" && value.length <= 128
  && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const isUuid = isKey;

/** Only 7, 30 or 90 days. With free dates two periods could be subtracted. */
function readFixedPeriod({ days, ...rest }: Record<string, unknown>): ReturnType<typeof readPeriod> {
  const errors = unexpected(rest, []);
  return errors.length ? { errors: Object.fromEntries(errors) } : readPeriod({ days });
}

// ---------------------------------------------------------------- The store: consent

export async function readConsent(actor: Actor): Promise<Result<Consent>> {
  if (!may(actor, "vendor.investment.read") && !may(actor, "vendor.investment.consent")) return refuse("denied");
  return call(actor.query, "SELECT souqak.read_investor_consent() AS answer", [],
    found => found.consent as Consent);
}

/** All four groups and the revision read before. All false withdraws. */
export async function setConsent(actor: Actor, input: Record<string, unknown>): Promise<Result<Consent>> {
  const errors: [string, FieldError][] = unexpected(input, [...groups, "revision"]);
  for (const name of groups)
    if (typeof input[name] !== "boolean") errors.push([name, wrong(input[name])]);
  if (input.revision !== "0" && !isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length) return invalid(Object.fromEntries(errors));
  if (!may(actor, "vendor.investment.consent")) return refuse("denied");
  return call(actor.query, "SELECT souqak.set_investor_consent($1::jsonb) AS answer", [JSON.stringify(input)],
    found => found.consent as Consent);
}

/** For the "invest in this store" button, open to everybody. */
export async function takesInvestors(guest: Query, store: unknown): Promise<Result<{ takesInvestors: boolean }>> {
  const off = closed("stores");
  if (off) return off;
  if (!storeId(store)) return { ok: true, value: { takesInvestors: false } };
  const { rows } = await guest("SELECT souqak.takes_investors($1) AS answer", [store]);
  return { ok: true, value: { takesInvestors: rows[0]?.answer === true } };
}

export async function sendTakesInvestors(guest: Query, store: unknown): Promise<Response> {
  try {
    return send(await takesInvestors(guest, store));
  } catch (error) {
    return failed(error);
  }
}

// ---------------------------------------------------------------- The investor: figures

const sorts = ["name", "newest", "sales", "growth"];

export async function investorStores(actor: Actor, input: Record<string, unknown>): Promise<Result<StoreList>> {
  const off = closed("investors");
  if (off) return off;
  if (!may(actor, "investor.store.read")) return refuse("denied");
  const paging = readPaging(input);
  const errors: [string, FieldError][] = "errors" in paging ? Object.entries(paging.errors) : [];
  const wanted: Record<string, unknown> = {};
  for (const name of ["search", "category", "city"]) {
    if (input[name] === undefined) continue;
    const read = text(input[name], 100);
    if ("error" in read) errors.push([name, read.error]);
    else wanted[name] = read.value;
  }
  if (input.watched !== undefined) {
    if (input.watched !== "1") errors.push(["watched", "invalid"]);
    else wanted.watched = "1";
  }
  if (input.sort !== undefined) {
    if (!sorts.includes(input.sort as string)) errors.push(["sort", "invalid"]);
    else wanted.sort = input.sort;
  }
  if (errors.length || "errors" in paging) return invalid(Object.fromEntries(errors));
  return call(actor.query, "SELECT souqak.investor_stores($1::jsonb) AS answer",
    [JSON.stringify({ ...wanted, ...paging })], found => found.list as StoreList);
}

export async function investorStore(actor: Actor, id: unknown,
  input: Record<string, unknown>): Promise<Result<StoreView>> {
  const off = closed("investors");
  if (off) return off;
  if (!may(actor, "investor.store.read")) return refuse("denied");
  if (!storeId(id)) return refuse("missing");
  const checked = readFixedPeriod(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor.query, "SELECT souqak.investor_store($1,$2::jsonb) AS answer",
    [id, JSON.stringify(checked.period)], found => found.store as StoreView);
}

/** `stores` is two to four ids with a comma between them. */
function readComparison(input: Record<string, unknown>):
  { wanted: Record<string, unknown> } | { errors: Errors } {
  const { stores, ...rest } = input;
  const checked = readFixedPeriod(rest);
  const chosen = typeof stores === "string" ? stores.split(",") : stores;
  const good = Array.isArray(chosen) && chosen.length >= 2 && chosen.length <= 4 && chosen.every(storeId)
    && new Set(chosen).size === chosen.length;
  if ("errors" in checked || !good)
    return { errors: { ...("errors" in checked && checked.errors), ...(!good && { stores: wrong(stores) }) } };
  return { wanted: { ...checked.period, stores: chosen } };
}

export async function compareStores(actor: Actor, input: Record<string, unknown>): Promise<Result<Comparison>> {
  const off = closed("investors");
  if (off) return off;
  if (!may(actor, "investor.compare")) return refuse("denied");
  const checked = readComparison(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor.query, "SELECT souqak.investor_compare($1::jsonb) AS answer",
    [JSON.stringify(checked.wanted)], found => found.comparison as Comparison);
}

// ---------------------------------------------------------------- The report

type Language = "ar" | "en";
const measures: [keyof Comparison["market"], { ar: string; en: string }, boolean?][] = [
  ["salesMinor", { ar: "المبيعات (ر.س)", en: "Sales (SAR)" }, true],
  ["salesGrowthPercent", { ar: "نمو المبيعات ٪", en: "Sales growth %" }],
  ["orders", { ar: "الطلبات", en: "Orders" }],
  ["ordersGrowthPercent", { ar: "نمو الطلبات ٪", en: "Orders growth %" }],
  ["averageOrderMinor", { ar: "متوسط الطلب (ر.س)", en: "Average order (SAR)" }, true],
  ["newCustomers", { ar: "عملاء جدد", en: "New customers" }],
  ["repurchasePercent", { ar: "عملاء طلبوا أكثر من مرة ٪", en: "Customers with a second order %" }],
  ["returnPercent", { ar: "الإرجاع ٪", en: "Returns %" }],
];
const reasons: Record<string, { ar: string; en: string }> = {
  closed: { ar: "غير متاح من المتجر", en: "Not shared by the store" },
  locked: { ar: "غير متاح في الباقة", en: "Not in the plan" },
  no_data: { ar: "لا توجد بيانات", en: "No data" },
  no_period_before: { ar: "لا توجد فترة سابقة", en: "No period before" },
  not_counted: { ar: "لا يُحسب بعد", en: "Not counted yet" },
  too_few_stores: { ar: "عدد المتاجر غير كافٍ", en: "Too few stores" },
  too_few_orders: { ar: "عدد الطلبات غير كافٍ", en: "Too few orders" },
  not_available: { ar: "غير متاح", en: "Not available" },
};

const cell = (measure: Measure, money: boolean | undefined, language: Language) =>
  measure.value === null ? reasons[measure.reason!]![language]
    : money ? (measure.value / 100).toFixed(2) : measure.value;

// What the sums and the growth do not hold. Empty when the store or the plan keeps the figure closed.
const leftOut: [keyof Comparison["market"], { ar: string; en: string }][] = [
  ["salesMinor", { ar: "أسابيع غير محسوبة في المبيعات (طلبات قليلة)", en: "Weeks left out of sales (too few orders)" }],
  ["orders", { ar: "أسابيع غير محسوبة في الطلبات (طلبات قليلة)", en: "Weeks left out of orders (too few orders)" }],
  ["salesGrowthPercent", { ar: "أسابيع غير محسوبة في النمو", en: "Weeks left out of growth" }],
];

/** One line per measure, one column per store and one for the market. */
export function reportCsv(found: Comparison, language: Language): string {
  const title = { ar: "المقياس", en: "Measure" };
  type Row = { name: string; cell: (measures: Comparison["market"]) => string | number; market: boolean };
  const rows: Row[] = [
    ...measures.map(([key, name, money]) =>
      ({ name: name[language], cell: (of: Comparison["market"]) => cell(of[key], money, language), market: true })),
    ...leftOut.map(([key, name]) => ({ name: name[language], market: false,
      cell: (of: Comparison["market"]) => of[key].value === null ? "" : of[key].weeksLeftOut ?? 0 })),
  ];
  const columns = [
    { title, value: (row: Row) => row.name },
    ...found.stores.map(store => ({
      title: store.available ? store.name : reasons.not_available!,
      value: (row: Row) => store.available ? row.cell(store) : reasons.not_available![language],
    })),
    { title: { ar: "متوسط السوق (تقريبي)", en: "Market average (rounded)" },
      value: (row: Row) => row.market ? row.cell(found.market) : "" },
    { title: { ar: "من", en: "From" }, value: () => found.from },
    { title: { ar: "إلى", en: "To" }, value: () => found.to },
  ];
  return toCsv(columns, rows, language);
}

export type Report = { filename: string; csv: string };

export async function exportReport(actor: Actor, input: Record<string, unknown>): Promise<Result<Report>> {
  const off = closed("investors");
  if (off) return off;
  if (!may(actor, "investor.report.export")) return refuse("denied");
  const { language = "ar", ...rest } = input;
  if (language !== "ar" && language !== "en") return invalid({ language: "invalid" });
  const checked = readComparison(rest);
  if ("errors" in checked) return invalid(checked.errors);
  const answered = await call(actor.query, "SELECT souqak.investor_export($1::jsonb) AS answer",
    [JSON.stringify(checked.wanted)], found => found.comparison as Comparison);
  if (!answered.ok) return answered;
  return { ok: true, value: { filename: `comparison-${answered.value.to}.csv`,
    csv: reportCsv(answered.value, language) } };
}

// ---------------------------------------------------------------- Enquiries

export type Enquiry = { id: string; interest: string; amount: string; goal: string; message: string;
  state: string; revision: string; createdAt: string; chat: string;
  history: { state: string; at: string; actor: string | null }[];
  store?: { id: string; name: { ar: string; en: string } };
  investor?: { id: string; name: { ar: string; en: string } } };
export type Enquiries = { page: number; size: number; total: number; all: number; investors: number;
  items: Enquiry[] };

/** An enquiry is a message and opens a chat, so none is sent while messages are off. Those that were sent before can
 *  still be read, declined and withdrawn. */
export async function sendEnquiry(actor: Actor, input: Record<string, unknown>): Promise<Result<Enquiry>> {
  if (!messagesOpen(process.env)) return refuse("messages_closed");
  const errors: [string, FieldError][] = unexpected(input,
    ["store", "key", "interest", "amount", "goal", "message"]);
  if (!storeId(input.store)) errors.push(["store", wrong(input.store)]);
  if (!isKey(input.key)) errors.push(["key", wrong(input.key)]);
  if (!interests.includes(input.interest as string)) errors.push(["interest", wrong(input.interest)]);
  const words: Record<string, string> = {};
  for (const [name, limit, lines] of [["amount", 100, false], ["goal", 300, false], ["message", 2000, true]] as const) {
    const read = text(input[name], limit, lines);
    if ("error" in read) errors.push([name, read.error]);
    else words[name] = read.value;
  }
  if (errors.length) return invalid(Object.fromEntries(errors));
  if (!may(actor, "investor.enquiry.write")) return refuse("denied");
  return call(actor.query, "SELECT souqak.send_enquiry($1,$2::uuid,$3::jsonb) AS answer",
    [input.store, input.key, JSON.stringify({ interest: input.interest, ...words })],
    found => found.enquiry as Enquiry);
}

/** The investor's own enquiries, or those a store received. */
export async function listEnquiries(actor: Actor, forStore: boolean,
  input: Record<string, unknown>): Promise<Result<Enquiries>> {
  if (!may(actor, forStore ? "vendor.investment.read" : "investor.enquiry.write")) return refuse("denied");
  const paging = readPaging(input);
  const errors: [string, FieldError][] = "errors" in paging ? Object.entries(paging.errors) : [];
  if (input.state !== undefined && !states.includes(input.state as string)) errors.push(["state", "invalid"]);
  if (input.interest !== undefined && !interests.includes(input.interest as string))
    errors.push(["interest", "invalid"]);
  if (errors.length || "errors" in paging) return invalid(Object.fromEntries(errors));
  return call(actor.query, "SELECT souqak.list_enquiries($1,$2::jsonb) AS answer",
    [forStore, JSON.stringify({ state: input.state, interest: input.interest, ...paging })],
    found => found.enquiries as Enquiries);
}

const stepRights = { open: "vendor.investment.read", decline: "vendor.investment.answer",
  withdraw: "investor.enquiry.write" };

/** `open` marks a new one as read. The others need the revision that the person saw. */
export async function stepEnquiry(actor: Actor, id: unknown, input: Record<string, unknown>,
  allowed: readonly (keyof typeof stepRights)[]): Promise<Result<Enquiry>> {
  const step = allowed.find(name => name === input.action);
  const errors: [string, FieldError][] = unexpected(input, ["action", "revision"]);
  if (!step) errors.push(["action", wrong(input.action)]);
  else if (step !== "open" && !isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  if (errors.length || !step) return invalid(Object.fromEntries(errors));
  if (!may(actor, stepRights[step])) return refuse("denied");
  if (!isUuid(id)) return refuse("missing");
  return call(actor.query, "SELECT souqak.step_enquiry($1::uuid,$2,$3) AS answer",
    [id, step, input.revision ?? null], found => found.enquiry as Enquiry);
}

/** For opening a notice of a new enquiry. */
export async function readEnquiry(actor: Actor, id: unknown): Promise<Result<Enquiry>> {
  if (!may(actor, "vendor.investment.read")) return refuse("denied");
  if (!isUuid(id)) return refuse("missing");
  return call(actor.query, "SELECT souqak.read_enquiry($1) AS answer", [id], found => found.enquiry as Enquiry);
}

// ---------------------------------------------------------------- Routes

export const createConsent = (resolve: Resolve, origin: string) => createRoute(resolve, origin, {
  async read(actor, search) {
    const read = readSearch(search, []);
    return "errors" in read ? invalid(read.errors) : readConsent(actor);
  },
  write: (actor, input) => setConsent(actor, record(input)!),
});
export const createInvestorStores = (resolve: Resolve, origin: string) => createRead(resolve, origin,
  ["search", "category", "city", "watched", "sort", "page", "size"], investorStores);
export const createInvestorStore = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["days"], (actor, values, id) => investorStore(actor, id, values));
export const createComparison = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["stores", "days"], compareStores);
// A POST, so that it comes from our own pages only and no link can start it.
export const createReportExport = (resolve: Resolve, origin: string): Route =>
  createRoute(resolve, origin, { write: exportReport });
export const createInvestorEnquiries = (resolve: Resolve, origin: string) => createRoute(resolve, origin, {
  async read(actor, search) {
    const read = readSearch(search, ["state", "interest", "page", "size"]);
    return "errors" in read ? invalid(read.errors) : listEnquiries(actor, false, read.values);
  },
  write: sendEnquiry,
});
export const createStoreEnquiries = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["state", "interest", "page", "size"],
    (actor, values) => listEnquiries(actor, true, values));
export const createStoreEnquiryStep = (resolve: Resolve, origin: string) => createRoute(resolve, origin, {
  write: (actor, input, id) => stepEnquiry(actor, id, input, ["open", "decline"]),
});
export const createInvestorEnquiryStep = (resolve: Resolve, origin: string) => createRoute(resolve, origin, {
  write: (actor, input, id) => stepEnquiry(actor, id, input, ["withdraw"]),
});
