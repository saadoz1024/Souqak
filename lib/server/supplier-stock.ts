// What a supplier reads about its stock (S009), and the number from which it calls a product low. Server only.
// The tables and the second check of every right are in db/migrations/2026-12-29-save-supplier-stock-threshold.sql.
import { permits } from "../membership.ts";
import { thresholdLimit, type StockChoice, type StockFigures, type StockState } from "../supplier-inventory.ts";
import { call, createRoute, invalid, refuse, unexpected, wrong, type Errors, type Resolve, type Result } from "./own-records.ts";
import type { ListedProduct } from "./products.ts";
import type { Member } from "./request.ts";

/** `units` is null while the business has set none. `revision` is "0" until the first save. */
export type Threshold = { units: number | null; revision: string };
export type StockList = {
  /** Null: nothing is called low. */
  threshold: number | null;
  /** Newest first, without archived products. */
  items: (ListedProduct & { state: StockState })[];
  total: number;
  /** The last page, when the one asked for is no longer there. */
  page: number;
  size: number;
  counts: StockFigures;
};

type Actor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;
const may = ({ accountId, merchantId, memberships }: Actor, right: string) =>
  permits({ userId: accountId, merchantId }, memberships, right, merchantId);

/** Whether the page offers the change. The database asks again when it is made. */
export const maySaveThreshold = (actor: Actor) => may(actor, "supplier.stock.write");

/** `address` is what readInventory() of lib/supplier-inventory.ts made of the address. */
export async function listSupplierStock(actor: Actor,
  address: { search: string; stock: StockChoice | ""; page: string; size: string }): Promise<Result<StockList>> {
  if (!may(actor, "supplier.catalog.read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.list_supplier_stock($1,$2,$3::integer,$4::integer) AS answer",
    [address.search || null, address.stock || null, address.page, address.size],
    ({ threshold, items, total, page, size, counts }) => ({ threshold, items, total, page, size, counts }) as StockList);
}

export async function readThreshold(actor: Actor): Promise<Result<Threshold>> {
  if (!may(actor, "supplier.catalog.read")) return refuse("denied");
  return call(actor.query, "SELECT souqak.read_stock_threshold() AS answer", [], answer => answer.threshold as Threshold);
}

/** What is wrong with { units, revision }. A vendor's number has the same rules (lib/server/vendor-stock.ts). */
export function thresholdErrors(input: Record<string, unknown>): Errors {
  const { units, revision } = input;
  const errors: Errors = Object.fromEntries(unexpected(input, ["units", "revision"]));
  if (units !== null && !(Number.isInteger(units) && (units as number) >= 1 && (units as number) <= thresholdLimit)) errors.units = wrong(units);
  if (typeof revision !== "string" || !/^(0|[1-9][0-9]{0,17})$/.test(revision)) errors.revision = wrong(revision);
  return errors;
}

/** { units, revision }: a whole number, or null to call nothing low any more, and the revision the person was looking at. */
export async function saveThreshold(actor: Actor, input: Record<string, unknown>): Promise<Result<Threshold>> {
  if (!maySaveThreshold(actor)) return refuse("denied");
  const errors = thresholdErrors(input);
  if (Object.keys(errors).length) return invalid(errors);
  return call(actor.query, "SELECT souqak.save_stock_threshold($1::bigint,$2::bigint) AS answer", [input.units, input.revision],
    answer => answer.threshold as Threshold);
}

/** GET the threshold, POST a new one. */
export const createThreshold = (resolve: Resolve<Member>, origin: string) => createRoute<Member>(resolve, origin, {
  read: async (member, search) => search.size ? invalid({ search: "not_supported" }) : readThreshold(member),
  write: saveThreshold,
});
