import { createHash } from "node:crypto";
import { catalogEntries, publicCatalogSql } from "./database-contract.ts";
import { queryCatalog } from "./public-catalog.ts";

type GuestQuery = (sql: typeof publicCatalogSql) => Promise<{ rows: readonly unknown[] }>;

/** Server only. Bind the query to a trusted guest connection before calling. */
export async function readPublicSnapshot(query: GuestQuery, displayOrder?: readonly string[]) {
  try {
    const { rows } = await query(publicCatalogSql);
    if (!Array.isArray(rows)) throw new TypeError();
    const entries = catalogEntries(rows, displayOrder);
    // Each projection copies nested translations, so callers never own the source.
    const select = (params: URLSearchParams) => queryCatalog(entries, params);
    const revision = createHash("sha256")
      .update(JSON.stringify(select(new URLSearchParams()).items))
      .digest("hex");
    return Object.freeze({ revision, query: select });
  } catch {
    throw new Error("Catalog unavailable");
  }
}
