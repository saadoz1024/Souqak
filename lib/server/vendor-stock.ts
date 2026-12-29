// What a vendor reads about its stock, and the number from which it calls a product low (VEN-054). Server only.
// The words, the limits and the shape of the answers are those of the supplier (supplier-stock.ts). The second check of
// every right is in db/migrations/2026-12-29-vendor-stock.sql.
import { permits } from "../membership.ts";
import type { StockState } from "../supplier-inventory.ts";
import { call, createRoute, invalid, refuse, type Resolve, type Result } from "./own-records.ts";
import type { Member } from "./request.ts";
import { thresholdErrors, type StockList, type Threshold } from "./supplier-stock.ts";

type Actor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;
const may = ({ accountId, merchantId, memberships }: Actor, right: string) =>
  permits({ userId: accountId, merchantId }, memberships, right, merchantId);
/** Both rights of the vendor home. The database also asks for the right to read stock numbers, which no membership names. */
const mayRead = (actor: Actor) => may(actor, "vendor.order.read") && may(actor, "vendor.catalog.read");

/** Whether the page offers the change. The database asks again when it is made. */
export const maySaveVendorThreshold = (actor: Actor) => may(actor, "vendor.stock.write");

/** `page` and `size` are whole numbers from 1. `stock` "" is every state. */
export async function listVendorStock(actor: Actor,
  { search, stock, page, size }: { search: string; stock: StockState | ""; page: number; size: number }): Promise<Result<StockList>> {
  if (!mayRead(actor)) return refuse("denied");
  return call(actor.query, "SELECT souqak.list_vendor_stock($1,$2,$3::integer,$4::integer) AS answer",
    [search || null, stock || null, page, size],
    ({ threshold, items, total, page: at, size: most, counts }) => ({ threshold, items, total, page: at, size: most, counts }) as StockList);
}

export async function readVendorThreshold(actor: Actor): Promise<Result<Threshold>> {
  if (!mayRead(actor)) return refuse("denied");
  return call(actor.query, "SELECT souqak.read_vendor_threshold() AS answer", [], answer => answer.threshold as Threshold);
}

/** { units, revision }: a whole number, or null to call nothing low any more, and the revision the person was looking at. */
export async function saveVendorThreshold(actor: Actor, input: Record<string, unknown>): Promise<Result<Threshold>> {
  if (!maySaveVendorThreshold(actor)) return refuse("denied");
  const errors = thresholdErrors(input);
  if (Object.keys(errors).length) return invalid(errors);
  return call(actor.query, "SELECT souqak.save_vendor_threshold($1::bigint,$2::bigint) AS answer", [input.units, input.revision],
    answer => answer.threshold as Threshold);
}

/** GET the threshold, POST a new one. */
export const createVendorThreshold = (resolve: Resolve<Member>, origin: string) => createRoute<Member>(resolve, origin, {
  read: async (member, search) => search.size ? invalid({ search: "not_supported" }) : readVendorThreshold(member),
  write: saveVendorThreshold,
});
