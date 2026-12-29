import type { SupplierDirectory } from "../../../../lib/demo-contract.ts";
import { appDatabase } from "../../../../lib/server/db.ts";
import { createDirectoryService } from "../../../../lib/server/directories.ts";
import type { Member } from "../../../../lib/server/request.ts";

/** The rights of the vendor home, as in vendor-page.tsx. They are asked again with the read, because one can be
 * withdrawn after the page's own check. */
export const homeRights: readonly string[] = ["vendor.order.read", "vendor.catalog.read"];

/** The listed suppliers, or null for a person without the directory's own right or a right of the home. The database
 * leaves out every unlisted profile. Throws when the directory could not be read. Every page that shows a supplier
 * reads it here. */
export async function readDirectory({ accountId, merchantId }: Pick<Member, "accountId" | "merchantId">): Promise<SupplierDirectory | null> {
  const database = await appDatabase();
  if (!database) throw Error("No database");
  // The person and the store are fixed for this request, so there is no selection that could change. The version only has
  // to be there: the database compares the membership, the store and the directory right before and after the read.
  const selected = { accountId, merchantId, membershipVersion: "request" };
  const service = createDirectoryService({ resolveSelection: () => selected }, database, homeRights);
  const read = () => service("request", "request", { action: "vendor.suppliers.read" }) as Promise<SupplierDirectory | null>;
  // It also answers null when a supplier or this person's rights changed in the middle of the read, so it is asked twice.
  // The second time checks everything again.
  // Changes during both reads still look like a refusal. That is rare, shows nothing, and ends with the next load.
  return await read() ?? await read();
}
