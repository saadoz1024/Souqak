import type { SessionResolver } from "./auth.ts";

type Selection = { productId: string; merchantId: string };
type Target = { slug: string; selection?: Selection };
type Item = Target & { quantity: number | null; saved: boolean };
type Change = (Target & { type: "quantity"; quantity: number | null })
  | (Target & { type: "save"; saved: boolean })
  | { type: "merge"; id: string; items: Item[] };
type Query = (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
type Transaction = <T>(account: string, work: (query: Query) => Promise<T>) => Promise<T>;

function exact(value: object, keys: string[]) {
  return !!value && typeof value === "object" && Object.keys(value).length === keys.length
    && keys.every(key => Object.hasOwn(value, key));
}

function slug(value: string) {
  return typeof value === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
}

function validTarget(target: Target, keys: string[]) {
  if (!target || !slug(target.slug)) return false;
  if (!Object.hasOwn(target, "selection")) return exact(target, keys);
  const selection = target.selection;
  return exact(target, [...keys, "selection"]) && selection !== undefined
    && exact(selection, ["productId", "merchantId"])
    && slug(selection.productId) && slug(selection.merchantId);
}

function quantity(value: number | null) {
  return value === null || (Number.isInteger(value) && value >= 1 && value <= 99);
}

function valid(change: Change) {
  switch (change?.type) {
    case "quantity":
      return validTarget(change, ["type", "slug", "quantity"]) && quantity(change.quantity);
    case "save":
      return validTarget(change, ["type", "slug", "saved"]) && typeof change.saved === "boolean";
    case "merge":
      return exact(change, ["type", "id", "items"]) && typeof change.id === "string"
        && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(change.id)
        && Array.isArray(change.items) && change.items.length > 0 && change.items.length <= 100
        && Array.from(change.items).every(i => validTarget(i, ["slug", "quantity", "saved"])
          && quantity(i.quantity) && typeof i.saved === "boolean" && (i.saved || i.quantity !== null))
        && new Set(change.items.map(i => i.slug)).size === change.items.length;
    default: return false;
  }
}

// Server-only. The adapter must name this account to the database, as forAccount in db.ts
// does, roll back on rejection and resolve only after COMMIT. Never accept a browser
// account, principal, permission or pool. Keep identity mappings immutable.
export function createShopperBasket(auth: SessionResolver,
  permits: (account: string, permission: "shopper.basket.own") => boolean,
  transaction: Transaction) {
  async function run<T>(session: string, work: (query: Query, id: string) => Promise<T>) {
    const id = auth.resolve(session)?.accountId;
    if (!id) throw Error("Denied");
    function check() {
      if (!id || auth.resolve(session)?.accountId !== id || permits(id, "shopper.basket.own") !== true)
        throw Error("Denied");
    }
    check();
    const result = await transaction(id, async execute => {
      const query: Query = async (sql, params) => {
        check();
        const rows = await execute(sql, params);
        check();
        return rows;
      };
      const [binding] = await query("SELECT souqak.shopper_id() AS id", []);
      if (binding?.id !== id) throw Error("Denied");
      const value = await work(query, id);
      check();
      return value;
    });
    check();
    return result;
  }

  function read(session: string, options?: { includeSelection: boolean }) {
    return run(session, async (query, id) => {
      const rows = await query(`
        SELECT b.revision::text, i.slug, i.quantity, i.saved, i.product_id, i.merchant_id,
          c.price_halalas::text AS price
        FROM souqak.shopper_baskets b
        LEFT JOIN souqak.shopper_items i USING (account_id)
        LEFT JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
        WHERE b.account_id = $1 ORDER BY i.slug COLLATE "C"`, [id]);
      return {
        revision: (rows[0]?.revision ?? "0") as string,
        items: rows.filter(r => r.slug !== null).map(r => ({
          slug: r.slug as string, quantity: r.quantity as number | null, saved: r.saved as boolean,
          priceHalalas: r.price === null ? null : Number(r.price),
          // A fresh device needs the stored identity to remove an unavailable replacement.
          ...(options?.includeSelection ? {
            selection: { productId: r.product_id as string, merchantId: r.merchant_id as string },
          } : {}),
        })),
      };
    });
  }

  // Resolve the current listing for an explicit selection. A lookup by slug
  // cannot recover the identity of a listing selected in the past.
  function select(session: string, listingSlug: string) {
    return run(session, async query => {
      if (!slug(listingSlug)) throw Error("Invalid");
      const [row] = await query(`
        SELECT product_id, merchant_id FROM souqak.shopper_catalog WHERE slug = $1`, [listingSlug]);
      if (!row) throw Error("Unavailable");
      return { productId: row.product_id as string, merchantId: row.merchant_id as string };
    });
  }

  // Null removes just the quantity. Save(false) removes just the saved flag.
  // Merge only on explicit confirmation with the device's stable snapshot UUID.
  // The trusted caller must keep the identity captured at selection through login
  // and retries, or capture it again when the shopper explicitly reselects.
  // Existing quantities win. Saved flags combine. Never sum or silently retry.
  // This local policy assumes one UUID per guest snapshot, not proof of origin.
  // Keep that UUID through retries. A fresh UUID is a new action. Clear local
  // data only on confirmed success for the intended account. Reload on stale
  // or ambiguous commit. Revocation during COMMIT may suppress a committed result.
  // Prices are unit halalas at read time. Null means unavailable, removable
  // but not purchasable. Revalidate at checkout.
  async function write(session: string, expected: string, input: Change) {
    const change = structuredClone(input);
    return run(session, async (query, id) => {
      if (typeof expected !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(expected) || !valid(change))
        throw Error("Invalid");
      await query("INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
      const [updated] = await query(`
        UPDATE souqak.shopper_baskets SET revision = revision + 1
        WHERE account_id = $1 AND revision::text = $2 RETURNING revision::text`, [id, expected]);
      if (!updated) throw Error("Stale");
      if (change.type === "merge") {
        const claimed = await query(`
          WITH claim AS (INSERT INTO souqak.shopper_merges VALUES ($1,$2)
            ON CONFLICT DO NOTHING RETURNING 1)
          SELECT 1 FROM claim`, [change.id, id]);
        if (!claimed.length) throw Error("Consumed");
        // Slug history starts at migration time. Even its first binding can
        // point to a replacement for a listing in an older guest draft.
        if (change.items.some(item => !item.selection)) throw Error("Reselect");
      }
      const changes = change.type === "merge" ? change.items : [change];
      const requiresCatalog = change.type === "merge" ||
        (change.type === "save" ? change.saved : change.quantity !== null);
      const rows = await query(`
        SELECT s.slug, i.quantity, i.saved,
          i.product_id AS item_product, i.merchant_id AS item_merchant, i.legacy_selection AS item_legacy,
          c.product_id AS catalog_product, c.merchant_id AS catalog_merchant,
          c.legacy_selection AS catalog_legacy
        FROM unnest($2::text[]) s(slug)
        LEFT JOIN souqak.shopper_items i ON i.account_id = $1 AND i.slug = s.slug
        LEFT JOIN souqak.shopper_catalog c ON c.slug = s.slug`, [id, changes.map(i => i.slug)]);
      const current = new Map(rows.map(row => [row.slug, row]));
      for (const item of changes) {
        const old = current.get(item.slug);
        if (!old) throw Error("Unavailable");
        const { selection } = item;
        const matchesCatalog = selection
          ? selection.productId === old.catalog_product && selection.merchantId === old.catalog_merchant
          : old.catalog_legacy === true;
        const hasItem = old.item_product !== null;
        const matchesItem = selection
          ? selection.productId === old.item_product && selection.merchantId === old.item_merchant
          : old.item_legacy === true;
        if (requiresCatalog && !matchesCatalog) throw Error("Unavailable");
        if (hasItem && (!matchesItem || (requiresCatalog && old.item_product !== old.catalog_product)))
          throw Error("Conflict");
        const count = change.type === "quantity" ? change.quantity
          : old.quantity ?? ("quantity" in item ? item.quantity : null);
        const saved = change.type === "save" ? change.saved : old.saved || ("saved" in item && item.saved);
        if (count === null && !saved) {
          await query("DELETE FROM souqak.shopper_items WHERE account_id=$1 AND slug=$2", [id, item.slug]);
        } else {
          await query(`
            INSERT INTO souqak.shopper_items
              (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
            VALUES ($1,$2,$3,$4,$5,$6,$7)
            ON CONFLICT (account_id,slug) DO UPDATE
            SET quantity=excluded.quantity, saved=excluded.saved`, [
            id, item.slug, count, saved, old.item_product ?? old.catalog_product,
            old.item_merchant ?? old.catalog_merchant, old.item_legacy ?? old.catalog_legacy,
          ]);
        }
      }
      return updated.revision as string;
    });
  }
  return { read, write, select };
}
