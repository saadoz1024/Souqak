// The order list of a store with search, a period and a number for every tab. Server only.
// The second check of the permission is in the migration "store-orders" (db/migrations).
import { permits } from "../membership.ts";
import { inProgress, periods, stages, type Stage } from "../vendor-orders.ts";
import { ask, refuse, type Answer, type StoreOrder } from "./orders.ts";
import { unexpected, type Errors, type FieldError } from "./own-records.ts";
import type { Member } from "./request.ts";

export type ListedOrder = StoreOrder & { stage: Stage };
type Counts = Partial<Record<Stage, number>>;
export type StoreOrderPage = {
  page: number;
  size: number;
  total: number;
  /** The first and the last day of the period in Riyadh, null for all time. An export takes the same days. */
  from: string | null;
  to: string | null;
  /** Of what is searched, whatever tab is open. A stage without orders is not in it. */
  counts: Counts;
  /** Of the whole store. */
  all: Counts;
  orders: ListedOrder[];
};

/** Newest first. `stage`: one stage, or "in_progress" for everything between new and completed. `days`: today and the days before it. */
export async function searchStoreOrders(member: Member, input: Record<string, unknown>): Promise<Answer<StoreOrderPage>> {
  const { accountId, merchantId, memberships } = member;
  if (!permits({ userId: accountId, merchantId }, memberships, "vendor.order.read", merchantId)) return refuse("denied");

  const errors: [string, FieldError][] = unexpected(input, ["stage", "search", "days", "page", "size"]);
  const number = (name: string, preset: number, most: number) => {
    const value = input[name] ?? String(preset);
    if (typeof value === "string" && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= most) return Number(value);
    errors.push([name, "invalid"]);
    return preset;
  };
  const page = number("page", 1, 100_000), size = number("size", 10, 50);
  const { stage = null, search = null, days = null } = input;
  if (stage !== null && stage !== "in_progress" && !(stages as readonly unknown[]).includes(stage)) errors.push(["stage", "invalid"]);
  if (days !== null && !(periods as readonly unknown[]).includes(days)) errors.push(["days", "invalid"]);
  // PostgreSQL keeps no zero character, and half of a sign cannot be sent.
  if (search !== null && (typeof search !== "string" || /[\0\p{Cs}]/u.test(search))) errors.push(["search", "invalid"]);
  else if (search !== null && (search as string).length > 100) errors.push(["search", "too_long"]);
  if (errors.length) return refuse("invalid", { errors: Object.fromEntries(errors) as Errors });

  return ask(member.query, "SELECT souqak.search_store_orders($1::text[],$2,$3,$4,$5) AS answer",
    [stage === null ? null : stage === "in_progress" ? [...inProgress] : [stage], search, days === null ? null : Number(days), page, size], "page");
}
