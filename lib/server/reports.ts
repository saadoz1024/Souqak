// Sales figures and statistics, all counted from the order record. Server only.
// What counts and the second check of every permission are in db/migrations/2026-12-25-reports.sql.
import { permits } from "../membership.ts";
import { call, createRoute, invalid, refuse, unexpected, type Errors, type FieldError, type Result,
  type Route } from "./own-records.ts";
import type { Member } from "./request.ts";

export type Actor = Member;
type Resolve = (headers: Headers) => Actor | null | Promise<Actor | null>;

/** Null when the person holds no such right in the store of the request. */
export const may = ({ accountId, merchantId, memberships }: Actor, action: string) =>
  permits({ userId: accountId, merchantId }, memberships, action, merchantId);

/** `changePercent` is null when the period before had nothing: never 0 or 100. */
type Change = { changePercent: number | null };
export type StoreFigures = {
  /** Days in Riyadh, both included. The period before is as long and ends the day before `from`. */
  from: string;
  to: string;
  currency: "SAR";
  sales: Change & { minor: number; previousMinor: number };
  orders: Change & { count: number; previousCount: number };
  /** Null when there is no order. */
  averageOrder: Change & { minor: number | null; previousMinor: number | null };
  ordersToday: number;
  days: { day: string; salesMinor: number; orders: number }[];
  /** Orders of this period, and of all time, by state. */
  states: Record<"new" | "accepted" | "shipped" | "completed" | "cancelled", number>;
  allStates: StoreFigures["states"];
  /** Openings of the store page, not people. */
  storeVisits: number;
};
export type BestSeller = { productId: string; nameAr: string; nameEn: string; sold: number; totalMinor: number };
export type BestSellers = { from: string; to: string; currency: "SAR"; page: number; size: number; total: number;
  products: BestSeller[] };
export type ProductFigures = {
  productId: string;
  nameAr: string;
  nameEn: string;
  from: string;
  to: string;
  currency: "SAR";
  orders: number;
  sold: number;
  totalMinor: number;
  /** Sizes and colours. Empty for a product without them. */
  options: { optionId: string; optionAr: string; optionEn: string; sold: number; totalMinor: number }[];
  periods: Record<"7" | "30" | "90", { orders: number; sold: number; totalMinor: number }>;
  /** Openings of the product page, not people. */
  visits: number;
};

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (value: string) => dayPattern.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value + "T00:00:00Z").toISOString().startsWith(value);

/** `days` (7, 30 or 90), or `from` and `to`. 30 days when nothing is chosen. */
export function readPeriod(input: Record<string, unknown>): { period: Record<string, unknown> } | { errors: Errors } {
  const { days, from, to } = input as Record<string, string | undefined>;
  if (from === undefined && to === undefined) {
    if (days === undefined) return { period: { days: 30 } };
    return ["7", "30", "90"].includes(days) ? { period: { days: Number(days) } } : { errors: { days: "invalid" } };
  }
  const errors: [string, FieldError][] = [];
  if (days !== undefined) errors.push(["days", "not_supported"]);
  for (const [name, value] of [["from", from], ["to", to]] as const)
    if (value === undefined || !isDay(value)) errors.push([name, value === undefined ? "required" : "invalid"]);
  return errors.length ? { errors: Object.fromEntries(errors) } : { period: { from, to } };
}

/** `page` and `size` of a list, as an address carries them. */
export function readPaging(input: Record<string, unknown>): { page: number; size: number } | { errors: Errors } {
  const { page = "1", size = "10" } = input as Record<string, string>;
  const errors: [string, FieldError][] = [];
  if (!/^[1-9]\d{0,5}$/.test(page)) errors.push(["page", "invalid"]);
  if (!/^([1-9]|[1-4]\d|50)$/.test(size)) errors.push(["size", "invalid"]);
  return errors.length ? { errors: Object.fromEntries(errors) }
    : { page: Number(page), size: Number(size) };
}

/** The search part of an address. A field given twice is refused, an empty one is "not chosen". */
export function readSearch(search: URLSearchParams, expected: readonly string[]):
  { values: Record<string, string> } | { errors: Errors } {
  const values: Record<string, string> = {};
  const errors: [string, FieldError][] = [];
  for (const name of new Set(search.keys())) {
    const given = search.getAll(name);
    if (given.length > 1) errors.push([name, "invalid"]);
    else if (given[0]) values[name] = given[0];
  }
  errors.push(...unexpected(values, expected));
  return errors.length ? { errors: Object.fromEntries(errors) } : { values };
}

export async function storeFigures(actor: Actor, input: Record<string, unknown>): Promise<Result<StoreFigures>> {
  if (!may(actor, "vendor.report.read")) return refuse("denied");
  const checked = readPeriod(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor.query, "SELECT souqak.report_store_figures($1::jsonb) AS answer",
    [JSON.stringify(checked.period)], answer => answer.figures as StoreFigures);
}

export async function bestSellers(actor: Actor, input: Record<string, unknown>): Promise<Result<BestSellers>> {
  if (!may(actor, "vendor.report.read")) return refuse("denied");
  const period = readPeriod(input);
  const paging = readPaging(input);
  if ("errors" in period || "errors" in paging)
    return invalid({ ...("errors" in period && period.errors), ...("errors" in paging && paging.errors) });
  return call(actor.query, "SELECT souqak.report_best_sellers($1::jsonb) AS answer",
    [JSON.stringify({ ...period.period, ...paging })], answer => answer.bestSellers as BestSellers);
}

const productId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function productFigures(actor: Actor, id: unknown,
  input: Record<string, unknown>): Promise<Result<ProductFigures>> {
  if (!may(actor, "vendor.report.read")) return refuse("denied");
  if (typeof id !== "string" || id.length > 128 || !productId.test(id)) return refuse("missing");
  const checked = readPeriod(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(actor.query, "SELECT souqak.report_product($1,$2::jsonb) AS answer",
    [id, JSON.stringify(checked.period)], answer => answer.product as ProductFigures);
}

/** Products have no digital kind yet, which is a later piece. So there is nothing to show, and nothing
 * is made up. */
export async function digitalSales(actor: Actor): Promise<Result<{ available: false }>> {
  return may(actor, "vendor.report.read") ? { ok: true, value: { available: false } } : refuse("denied");
}

type Work = (actor: Actor, values: Record<string, unknown>, id?: string) => Promise<Result<object>>;

/** A GET route of a store. `fields` are the names that the address may carry. */
export function createRead(resolve: Resolve, origin: string, fields: readonly string[], work: Work): Route {
  return createRoute(resolve, origin, {
    async read(actor, search, id) {
      const read = readSearch(search, fields);
      return "errors" in read ? invalid(read.errors) : work(actor, read.values, id);
    },
  });
}

export const createStoreFigures = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["days", "from", "to"], storeFigures);
export const createBestSellers = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["days", "from", "to", "page", "size"], bestSellers);
export const createProductFigures = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, ["days", "from", "to"], (actor, values, id) => productFigures(actor, id, values));
export const createDigitalSales = (resolve: Resolve, origin: string) =>
  createRead(resolve, origin, [], digitalSales);
