// How many orders a store received on each day. Server only.
// The database checks both rights again: db/migrations/2026-12-29-store-orders-by-day.sql.
import { permits } from "../membership.ts";
import { ask, refuse, type Answer } from "./orders.ts";
import type { Member } from "./request.ts";

/** The overview needs both, so its chart does too. */
const required = ["vendor.order.read", "vendor.catalog.read"];

/** `day` is a day in Riyadh, as 2026-12-29. */
export type OrderDay = { day: string; orders: number };

const riyadh = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" });
const dayLength = 86_400_000;

/** Paid orders on each of the last `length` days (1 to 92), today included, oldest first. Cancelled ones count too,
 * as they do in the store's list. */
export async function countOrdersByDay(member: Member, length: number, now = Date.now()): Promise<Answer<OrderDay[]>> {
  const { accountId, merchantId, memberships } = member;
  if (!required.every(name => permits({ userId: accountId, merchantId }, memberships, name, merchantId))) return refuse("denied");
  if (!Number.isInteger(length) || length < 1 || length > 92) return refuse("invalid");
  const today = riyadh.format(now);
  // Riyadh has no summer time, so whole days can be taken off.
  const first = new Date(Date.parse(today) - (length - 1) * dayLength).toISOString().slice(0, 10);
  return ask(member.query, "SELECT souqak.store_orders_by_day($1::date,$2::date) AS answer", [first, today], "days");
}
