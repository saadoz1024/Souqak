// The products a vendor has chosen in its list (VEN-016). Choosing changes nothing, and nothing is stored. Server only.
// The second check of every right is in db/migrations/2026-12-30-chosen-vendor-products.sql.
import { createHash } from "node:crypto";
import { permits } from "../membership.ts";
import { call, refuse, type Result } from "./own-records.ts";
import { firstDay, type Actor } from "./products.ts";

export type ProductChoice = {
  /** Stands for this person, this store and the rights held now. A choice made under another one is over. */
  holder: string;
  /** Those of the numbers that are products of this store. `shown`: the list has it with this search, status and period. */
  items: { number: number; shown: boolean }[];
};

/** `search`, `status` and `period` are those that findProducts() has accepted. */
export async function readProductChoice(actor: Actor, numbers: readonly number[],
  { search, status, period }: { search: string; status: string; period: string }, now = Date.now()): Promise<Result<ProductChoice>> {
  const { accountId, merchantId, memberships, query } = actor;
  if (!["vendor.order.read", "vendor.catalog.read"].every(right => permits({ userId: accountId, merchantId }, memberships, right, merchantId)))
    return refuse("denied");
  const rights = memberships.filter(held => held.merchantId === merchantId).flatMap(held => held.permissions).sort();
  return call(query, "SELECT souqak.chosen_products($1::bigint[],$2,$3,$4::date) AS answer",
    [numbers, search || null, status || null, firstDay(period, now)],
    ({ version, items }) => ({
      // The version is new with every change of a right, also when a right is taken away and given back.
      holder: createHash("sha256").update(JSON.stringify(["vendor-products", accountId, merchantId, version, rights])).digest("hex").slice(0, 16),
      items,
    }) as ProductChoice);
}
