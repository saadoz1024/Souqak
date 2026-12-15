import { publicCatalog, type Entry } from "./catalog.ts";

// Preserve bigint and numeric as text all the way to the conversion boundary.
export const publicCatalogSql = `
  SELECT slug, name_ar, name_en, description_ar, description_en, category, brand,
         price_halalas::text, original_halalas::text, rating::text, image, store_label
  FROM souqak.public_catalog
  ORDER BY slug COLLATE "C"`;

const columns = [
  "slug", "name_ar", "name_en", "description_ar", "description_en", "category", "brand",
  "price_halalas", "original_halalas", "rating", "image", "store_label",
] as const;

function exact<K extends string>(row: unknown, keys: readonly K[]): row is Record<K, unknown> {
  if (!row || typeof row !== "object" || Array.isArray(row) || Reflect.ownKeys(row).length !== keys.length) return false;
  return keys.every(key => {
    const field = Object.getOwnPropertyDescriptor(row, key);
    return field !== undefined && Object.hasOwn(field, "value");
  });
}

function textRow(row: unknown): row is Record<typeof columns[number], string> {
  return exact(row, columns) && columns.every(key => typeof row[key] === "string");
}

function integer(value: unknown): number | null {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

function decimalRating(value: string): number | null {
  if (!/^[0-5](?:\.[0-9]+)?$/.test(value)) return null;
  const n = Number(value);
  const canonical = value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
  // Compare shortest decimal representations, expanding small exponential values.
  const [digits, exponent] = String(n).split("e-");
  const roundTrip = exponent ? "0." + "0".repeat(Number(exponent) - 1) + digits.replace(".", "") : digits;
  return n <= 5 && canonical === roundTrip ? n : null;
}

/** Server only. Accept rows from publicCatalogSql, never raw products or client input. */
export function catalogEntries(rows: readonly unknown[], displayOrder: readonly string[] = []): Entry[] {
  const entries: Entry[] = [];
  for (const row of rows) {
    if (!textRow(row)) continue;
    const priceHalalas = integer(row.price_halalas);
    const originalHalalas = integer(row.original_halalas);
    const rating = decimalRating(row.rating);
    if (priceHalalas === null || originalHalalas === null || rating === null) continue;
    entries.push({
      slug: row.slug, category: row.category, brand: row.brand, store: row.store_label,
      name: { ar: row.name_ar, en: row.name_en },
      description: { ar: row.description_ar, en: row.description_en },
      priceHalalas, originalHalalas, rating, image: row.image, activeStore: true, published: true,
    });
  }
  const products = publicCatalog(entries);
  if (displayOrder.length) {
    // A public merchandising list can order eligible rows but cannot introduce products.
    const rank = new Map(displayOrder.map((slug, index) => [slug, index]));
    products.sort((a, b) => (rank.get(a.slug) ?? displayOrder.length) - (rank.get(b.slug) ?? displayOrder.length));
  }
  return products.map(product => ({ ...product, activeStore: true, published: true }));
}

// Bind $1 as text. Use only inside an already-authorized, tenant-scoped transaction.
export const merchantSql = {
  "vendor.catalog.read": "SELECT id, slug, published FROM souqak.products WHERE id = $1",
  "vendor.catalog.publish": "SELECT souqak.publish_product($1) AS published",
  "supplier.order.read": "SELECT id, status FROM souqak.orders WHERE id = $1",
  "investor.metrics.read": "SELECT souqak.order_count()::text AS order_count",
  "factory.request.read": "SELECT id, status FROM souqak.requests WHERE id = $1",
} as const;

export type MerchantCommand =
  | { action: "investor.metrics.read" }
  | { action: Exclude<keyof typeof merchantSql, "investor.metrics.read">; id: string };

/** Map results of a trusted server operation. This does not authorize or dispatch commands. */
export function merchantResult(command: MerchantCommand, rows: readonly unknown[]) {
  if (rows.length !== 1) return null;
  const row = rows[0];
  if (command.action === "investor.metrics.read") {
    const orderCount = exact(row, ["order_count"]) ? integer(row.order_count) : null;
    return orderCount === null ? null : { orderCount };
  }
  const { id } = command;
  if (typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return null;
  switch (command.action) {
    case "vendor.catalog.publish":
      return exact(row, ["published"]) && row.published === true ? { id, published: true } : null;
    case "vendor.catalog.read":
      return exact(row, ["id", "slug", "published"]) && row.id === id &&
        typeof row.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug) && typeof row.published === "boolean"
        ? { id, slug: row.slug, published: row.published } : null;
    case "supplier.order.read":
    case "factory.request.read":
      return exact(row, ["id", "status"]) && row.id === id && typeof row.status === "string" && row.status.trim()
        ? { id, status: row.status } : null;
    default:
      return null;
  }
}
