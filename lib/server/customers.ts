// The customers of one store, from its own orders. Server only.
// The id of a customer belongs to this store alone. A store never gets the account's id, a phone,
// an email or a picture: see db/migrations/2026-12-25-reports.sql. Closed until SOUQAK_CUSTOMER_LISTS is on.
import { closed } from "./access-switches.ts";
import { call, createRoute, invalid, refuse, text, unexpected, wrong, isRevision, type Errors,
  type FieldError, type Result, type Route } from "./own-records.ts";
import { may, readPaging, readSearch, type Actor } from "./reports.ts";

type Resolve = (headers: Headers) => Actor | null | Promise<Actor | null>;

export type CustomerState = "active" | "inactive";
export type Customer = {
  id: string;
  name: string;
  city: string | null;
  since: string;
  lastOrderAt: string;
  orders: number;
  spentMinor: number;
  /** `active`: the last order is young enough (a setting, 90 days). */
  state: CustomerState;
  blocked: boolean;
};
export type CustomerList = {
  page: number;
  size: number;
  currency: "SAR";
  total: number;
  /** The tabs, with the search and the city but whatever tab is chosen. */
  counts: { all: number; active: number; inactive: number; blocked: number };
  /** Of the whole store. `ordersPerCustomer` is null without a customer. */
  figures: { all: number; active: number; newThisMonth: number; ordersPerCustomer: number | null };
  cities: string[];
  items: Customer[];
};
export type CustomerDetail = Customer & {
  currency: "SAR";
  blockReason: string | null;
  /** For the next change. */
  revision: string;
  phone: "hidden";
  email: "hidden";
  picture: "hidden";
  orderTotal: number;
  page: number;
  size: number;
  orderList: { id: string; number: string; status: string; placedAt: string; totalMinor: number }[];
};
export type Blocked = { id: string; blocked: boolean; revision: string };

export const isCustomerId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

/** The choices of the list, also of its export. */
export function readFilter(input: Record<string, unknown>):
  { filter: Record<string, string> } | { errors: Errors } {
  const filter: Record<string, string> = {};
  const errors: [string, FieldError][] = [];
  for (const [name, limit] of [["search", 100], ["city", 100]] as const) {
    if (input[name] === undefined || input[name] === "") continue;
    const read = text(input[name], limit);
    if ("error" in read) errors.push([name, read.error]);
    else filter[name] = read.value;
  }
  if (input.state !== undefined && input.state !== "") {
    if (input.state === "active" || input.state === "inactive" || input.state === "blocked") filter.state = input.state;
    else errors.push(["state", "invalid"]);
  }
  return errors.length ? { errors: Object.fromEntries(errors) } : { filter };
}

export async function listCustomers(actor: Actor, input: Record<string, unknown>): Promise<Result<CustomerList>> {
  const off = closed("customers");
  if (off) return off;
  if (!may(actor, "vendor.customer.read")) return refuse("denied");
  const filter = readFilter(input);
  const paging = readPaging(input);
  if ("errors" in filter || "errors" in paging)
    return invalid({ ...("errors" in filter && filter.errors), ...("errors" in paging && paging.errors) });
  return call(actor.query, "SELECT souqak.report_customers($1::jsonb) AS answer",
    [JSON.stringify({ ...filter.filter, ...paging })], answer => answer.customers as CustomerList);
}

export async function readCustomer(actor: Actor, id: unknown,
  input: Record<string, unknown>): Promise<Result<CustomerDetail>> {
  const off = closed("customers");
  if (off) return off;
  if (!may(actor, "vendor.customer.read")) return refuse("denied");
  if (!isCustomerId(id)) return refuse("missing");
  const paging = readPaging(input);
  if ("errors" in paging) return invalid(paging.errors);
  return call(actor.query, "SELECT souqak.report_customer($1,$2,$3) AS answer",
    [id, paging.page, paging.size], answer => answer.customer as CustomerDetail);
}

/** `{ action: "block", reason, revision }` or `{ action: "unblock", revision }`. */
export async function setBlock(actor: Actor, id: unknown, input: Record<string, unknown>): Promise<Result<Blocked>> {
  const off = closed("customers");
  if (off) return off;
  if (!may(actor, "vendor.customer.block")) return refuse("denied");
  if (!isCustomerId(id)) return refuse("missing");
  const blocked = input.action === "block";
  const errors: [string, FieldError][] = unexpected(input, ["action", "revision", ...(blocked ? ["reason"] : [])]);
  if (input.action !== "block" && input.action !== "unblock") errors.push(["action", wrong(input.action)]);
  if (!isRevision(input.revision)) errors.push(["revision", wrong(input.revision)]);
  let reason: string | null = null;
  if (blocked) {
    const read = text(input.reason, 500, true);
    if ("error" in read) errors.push(["reason", read.error]);
    else reason = read.value;
  }
  if (errors.length) return invalid(Object.fromEntries(errors));
  return call(actor.query, "SELECT souqak.set_customer_block($1,$2,$3,$4) AS answer",
    [id, blocked, reason, input.revision], answer => answer.customer as Blocked);
}

export function createCustomerList(resolve: Resolve, origin: string): Route {
  return createRoute(resolve, origin, {
    async read(actor, search) {
      const read = readSearch(search, ["search", "city", "state", "page", "size"]);
      return "errors" in read ? invalid(read.errors) : listCustomers(actor, read.values);
    },
  });
}

export function createCustomer(resolve: Resolve, origin: string): Route {
  return createRoute(resolve, origin, {
    async read(actor, search, id) {
      const read = readSearch(search, ["page", "size"]);
      return "errors" in read ? invalid(read.errors) : readCustomer(actor, id, read.values);
    },
    write: (actor, input, id) => setBlock(actor, id, input),
  });
}
