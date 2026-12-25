import { shopperPermits } from "../membership.ts";
import { shownLogo } from "../product-picture.ts";
import type { SessionResolver } from "./auth.ts";
import { isCommitUnknown } from "./db.ts";
import { wrong, type FieldError } from "./own-records.ts";
import type { Person } from "./request.ts";
import type { Result } from "./route.ts";

type Selection = { productId: string; merchantId: string };
// optionId: the combination, for a product sold in options. Left out: the product itself.
type Target = { slug: string; optionId?: string; selection?: Selection };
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

function option(value: unknown) {
  return typeof value === "string" && /^v-[a-z0-9-]{1,80}$/.test(value);
}

// One basket line: a listing and, for a product sold in options, one combination.
const lineKey = (listing: unknown, optionId: unknown) => `${listing}/${optionId ?? ""}`;

function validTarget(target: Target, keys: string[]) {
  if (!target || !slug(target.slug)) return false;
  if (Object.hasOwn(target, "optionId")) {
    if (!option(target.optionId)) return false;
    keys = [...keys, "optionId"];
  }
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
        && new Set(change.items.map(i => lineKey(i.slug, i.optionId))).size === change.items.length;
    default: return false;
  }
}

async function readItems(query: Query, id: string, options?: { includeSelection: boolean }) {
  const rows = await query(`
    SELECT b.revision::text, i.slug, i.option_id, i.quantity, i.saved, i.product_id, i.merchant_id,
      CASE WHEN i.option_id IS NULL THEN c.price_halalas::text END AS price
    FROM souqak.shopper_baskets b
    LEFT JOIN souqak.shopper_items i USING (account_id)
    LEFT JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    WHERE b.account_id = $1 ORDER BY i.slug COLLATE "C", i.option_id COLLATE "C"`, [id]);
  return {
    revision: (rows[0]?.revision ?? "0") as string,
    items: rows.filter(r => r.slug !== null).map(r => ({
      slug: r.slug as string, quantity: r.quantity as number | null, saved: r.saved as boolean,
      ...(r.option_id === null || r.option_id === undefined ? {} : { optionId: r.option_id as string }),
      priceHalalas: r.price === null ? null : Number(r.price),
      // A fresh device needs the stored identity to remove an unavailable replacement.
      ...(options?.includeSelection ? {
        selection: { productId: r.product_id as string, merchantId: r.merchant_id as string },
      } : {}),
    })),
  };
}

// Moves the basket one revision on, or refuses. The row stays locked until the transaction ends.
async function advance(query: Query, id: string, expected: string) {
  await query("INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  const [updated] = await query(`
    UPDATE souqak.shopper_baskets SET revision = revision + 1
    WHERE account_id = $1 AND revision::text = $2 RETURNING revision::text`, [id, expected]);
  if (updated) return updated.revision as string;
  // A basket never written has its row only until the rollback, at revision "0".
  const [stored] = await query("SELECT revision::text FROM souqak.shopper_baskets WHERE account_id = $1", [id]);
  throw Object.assign(Error("Stale"), { revision: stored?.revision as string | undefined });
}

async function apply(query: Query, id: string, expected: string, change: Change) {
  if (typeof expected !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(expected) || !valid(change))
    throw Error("Invalid");
  const revision = await advance(query, id, expected);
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
      c.legacy_selection AS catalog_legacy, s.option_id
    FROM unnest($2::text[], $3::text[]) s(slug, option_id)
    LEFT JOIN souqak.shopper_items i ON i.account_id = $1 AND i.slug = s.slug
      AND i.option_id IS NOT DISTINCT FROM s.option_id
    LEFT JOIN souqak.shopper_catalog c ON c.slug = s.slug`,
  [id, changes.map(i => i.slug), changes.map(i => i.optionId ?? null)]);
  const current = new Map(rows.map(row => [lineKey(row.slug, row.option_id), row]));
  for (const item of changes) {
    const old = current.get(lineKey(item.slug, item.optionId));
    if (!old) throw Error("Unavailable");
    const { selection } = item;
    const matchesCatalog = selection
      ? selection.productId === old.catalog_product && selection.merchantId === old.catalog_merchant
      : old.catalog_legacy === true;
    const hasItem = old.item_product !== null;
    const matchesItem = selection
      ? selection.productId === old.item_product && selection.merchantId === old.item_merchant
      : old.item_legacy === true;
    if (requiresCatalog && !matchesCatalog) throw Object.assign(Error("Unavailable"), { field: item.slug });
    if (hasItem && (!matchesItem || (requiresCatalog && old.item_product !== old.catalog_product)))
      throw Object.assign(Error("Conflict"), { field: item.slug });
    const count = change.type === "quantity" ? change.quantity
      : old.quantity ?? ("quantity" in item ? item.quantity : null);
    const saved = change.type === "save" ? change.saved : old.saved || ("saved" in item && item.saved);
    if (count === null && !saved) {
      await query(`DELETE FROM souqak.shopper_items
        WHERE account_id=$1 AND slug=$2 AND option_id IS NOT DISTINCT FROM $3`, [id, item.slug, item.optionId ?? null]);
    } else {
      // The database refuses a quantity of a product with options unless a combination on sale is named.
      await query(`
        INSERT INTO souqak.shopper_items
          (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection, option_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (account_id,slug,option_id) DO UPDATE
        SET quantity=excluded.quantity, saved=excluded.saved`, [
        id, item.slug, count, saved, old.item_product ?? old.catalog_product,
        old.item_merchant ?? old.catalog_merchant, old.item_legacy ?? old.catalog_legacy, item.optionId ?? null,
      ]).catch(error => {
        const code = (error as { code?: string }).code;
        if (code === "SQ010") throw Object.assign(Error("Choose"), { field: item.slug });
        if (code === "SQ011") throw Object.assign(Error("Unavailable"), { field: item.slug });
        throw error;
      });
    }
  }
  return revision;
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
    return run(session, (query, id) => readItems(query, id, options));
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
    return run(session, (query, id) => apply(query, id, expected, change));
  }
  return { read, write, select };
}

// The basket of a person who signed in to the app, from lib/server/request.ts. The rules of
// changing it are the same as above. See the basket contract in handoffs/backend-shared-connection.md.

/** `person` from who.person(headers). Never an account or a query taken from the caller's input. */
export type BasketPerson = Pick<Person, "accountId" | "transaction">;

export type Listing = Selection & {
  slug: string;
  nameAr: string;
  nameEn: string;
  /** The word on the product. People read `storeAr` or `storeEn`. */
  storeName: string;
  storeAr: string;
  storeEn: string;
  /** Souqak approved the store's application. */
  storeVerified: boolean;
  /** Null without a logo, and while the pages of the stores are closed. */
  storeLogo: string | null;
  image: string;
  priceMinor: number;
  originalPriceMinor: number;
};
/** `choose`: the product got options after it was put in the basket. It can only be removed or chosen again. */
export type Availability = "sufficient" | "insufficient" | "out-of-stock" | "unknown" | "unavailable" | "choose";
/** Names, picture and prices are null when the item is no longer for sale: it can only be removed. */
export type BasketItem = { [K in keyof Listing]: K extends "slug" | keyof Selection ? Listing[K] : Listing[K] | null }
  & { quantity: number | null; saved: boolean; availability: Availability | null;
    /** Only on a line with a combination. The words are those of the combination, such as "Blue, M". */
    optionId?: string; optionAr?: string | null; optionEn?: string | null };
export type Basket = {
  revision: string;
  currency: "SAR";
  items: BasketItem[];
  count: number;
  itemsMinor: number;
  savingsMinor: number;
};

type Code = "denied" | "stale" | "not_for_sale" | "choose_option" | "conflict" | "used" | "unavailable" | "unconfirmed";
export type BasketAnswer<T> = Result<T, Code>;
type Errors = Record<string, FieldError>;

const listingColumns = `p.name_ar, p.name_en, p.store_label, p.image, p.price_halalas::text AS price,
  greatest(p.original_halalas, p.price_halalas)::text AS original,
  n.store_ar, n.store_en, n.verified, n.logo_id`;

function listing(row: Record<string, unknown>) {
  const money = (value: unknown) => value == null ? null : Number(value);
  return {
    slug: row.slug as string, productId: row.product_id as string, merchantId: row.merchant_id as string,
    nameAr: (row.name_ar ?? null) as string | null, nameEn: (row.name_en ?? null) as string | null,
    storeName: (row.store_label ?? null) as string | null, storeAr: (row.store_ar ?? null) as string | null,
    storeEn: (row.store_en ?? null) as string | null, storeVerified: (row.verified ?? null) as boolean | null,
    storeLogo: shownLogo((row.logo_id ?? null) as string | null), image: (row.image ?? null) as string | null,
    priceMinor: money(row.price), originalPriceMinor: money(row.original),
  };
}

async function readFull(query: Query, id: string): Promise<Basket> {
  // public_catalog is joined to the exact listing, never by the slug alone.
  const rows = await query(`
    SELECT b.revision::text, i.slug, i.quantity, i.saved, i.product_id, i.merchant_id,
      coalesce(o.availability, a.availability) AS availability, i.option_id, o.label_ar, o.label_en,
      o.price_halalas::text AS option_price, o.original_halalas::text AS option_original,
      CASE WHEN i.option_id IS NOT NULL THEN souqak.public_image(i.product_id, i.option_id) END AS option_image,
      ${listingColumns}
    FROM souqak.shopper_baskets b
    LEFT JOIN souqak.shopper_items i USING (account_id)
    LEFT JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    LEFT JOIN souqak.public_catalog p ON p.slug = c.slug
    LEFT JOIN souqak.public_labels(ARRAY(SELECT s.slug FROM souqak.shopper_items s WHERE s.account_id = $1)) n ON n.slug = p.slug
    LEFT JOIN souqak.shopper_basket_availability() a ON a.slug = i.slug AND i.option_id IS NULL
    LEFT JOIN souqak.shopper_basket_option_lines() o ON o.slug = i.slug AND o.option_id = i.option_id
    WHERE b.account_id = $1 ORDER BY i.slug COLLATE "C", i.option_id COLLATE "C"`, [id]);
  const items = rows.filter(row => row.slug !== null).map((row): BasketItem => {
    // A line with an option has that combination's price and picture. p.name_ar is null when the listing left the shop.
    const found = listing(row.option_id === null || row.name_ar === null ? row
      : { ...row, price: row.option_price, original: row.option_original, image: row.option_image });
    const quantity = row.quantity as number | null;
    return {
      ...found, quantity, saved: row.saved as boolean,
      ...(row.option_id === null ? {} : { optionId: row.option_id as string,
        optionAr: (row.label_ar ?? null) as string | null, optionEn: (row.label_en ?? null) as string | null }),
      availability: quantity === null ? null
        : found.priceMinor === null ? "unavailable" : row.availability as Availability,
    };
  });
  const basket: Basket = {
    revision: (rows[0]?.revision ?? "0") as string, currency: "SAR", items,
    count: 0, itemsMinor: 0, savingsMinor: 0,
  };
  for (const { quantity, priceMinor, originalPriceMinor, availability } of items) {
    // Without a chosen option there is nothing to buy yet, and its price is not known.
    if (quantity === null || priceMinor === null || availability === "choose") continue;
    basket.count += quantity;
    basket.itemsMinor += quantity * priceMinor;
    basket.savingsMinor += quantity * (originalPriceMinor! - priceMinor);
  }
  return basket;
}

// What the code above throws, as answers.
function refusal(error: unknown): BasketAnswer<never> {
  if (isCommitUnknown(error)) return { ok: false, code: "unconfirmed" };
  const { message, revision, field, code } = (error ?? {}) as Record<string, string | undefined>;
  if (message === "Stale") return { ok: false, code: "stale", revision };
  if (message === "Choose") return { ok: false, code: "choose_option", field };
  if (message === "Unavailable") return { ok: false, code: "not_for_sale", field };
  if (message === "Conflict") return { ok: false, code: "conflict", field };
  if (message === "Consumed") return { ok: false, code: "used" };
  if (message === "Denied") return { ok: false, code: "denied" };
  // Only the code: the text of a database error can quote what the person typed.
  console.error("Basket: database error", code ?? "without a code");
  return { ok: false, code: "unavailable" };
}

/** One transaction of this person, after the permission here and the database's own word on who it is. */
async function asShopper<T>(person: BasketPerson,
  work: (query: Query, id: string) => Promise<T>): Promise<BasketAnswer<T>> {
  const id = person.accountId;
  if (!shopperPermits(id, "shopper.basket.own")) return { ok: false, code: "denied" };
  try {
    return { ok: true, value: await person.transaction(async execute => {
      const query: Query = async (sql, params) => (await execute(sql, params)).rows;
      const [binding] = await query("SELECT souqak.shopper_id() AS id", []);
      if (binding?.id !== id) throw Error("Denied");
      return work(query, id);
    }) };
  } catch (error) {
    return refusal(error);
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function itemErrors(item: Record<string, unknown>, errors: Errors, fields: readonly ("quantity" | "saved")[]) {
  if (!slug(item.slug as string)) errors.slug = wrong(item.slug);
  if (fields.includes("quantity")
    && !(item.quantity === null || (typeof item.quantity === "number" && quantity(item.quantity))))
    errors.quantity = item.quantity === undefined ? "required" : "invalid";
  if (fields.includes("saved") && typeof item.saved !== "boolean") errors.saved = wrong(item.saved);
  if (item.optionId !== undefined && !option(item.optionId)) errors.optionId = "invalid";
  const { selection } = item;
  if (selection !== undefined && !(object(selection) && exact(selection, ["productId", "merchantId"])
    && slug(selection.productId as string) && slug(selection.merchantId as string))) errors.selection = "invalid";
}

/** Says which field is wrong. `valid` stays the judge of what is accepted. */
function changeErrors(change: unknown): Errors {
  if (!object(change)) return { change: wrong(change) };
  const errors: Errors = {};
  if (change.type === "quantity") itemErrors(change, errors, ["quantity"]);
  else if (change.type === "save") itemErrors(change, errors, ["saved"]);
  else if (change.type === "merge") {
    const { id, items } = change;
    if (typeof id !== "string") errors.id = wrong(id);
    if (!Array.isArray(items) || items.length < 1 || items.length > 100 || !items.every(object))
      errors.items = wrong(items);
    else for (const item of items) {
      itemErrors(item, errors, ["quantity", "saved"]);
      if (item.selection === undefined) errors.selection = "required";
    }
  } else return { change: wrong(change.type) };
  if (!Object.keys(errors).length && !valid(change as Change))
    errors[change.type === "merge" ? "items" : "change"] = "invalid";
  return errors;
}

const isExpected = (value: unknown): value is string =>
  typeof value === "string" && /^(0|[1-9][0-9]{0,17})$/.test(value);

const invalid = (errors: Errors) => ({ ok: false, code: "invalid", errors }) as const;

export function readBasket(person: BasketPerson): Promise<BasketAnswer<Basket>> {
  return asShopper(person, readFull);
}

export async function changeBasket(person: BasketPerson, revision: unknown, input: unknown):
  Promise<BasketAnswer<Basket>> {
  const change = structuredClone(input) as Change;
  const errors = changeErrors(change);
  if (!isExpected(revision)) errors.revision = wrong(revision);
  if (Object.keys(errors).length) return invalid(errors);
  return asShopper(person, async (query, id) => {
    // Left out: the listing already in the basket, else the one on sale under this slug now.
    if (change.type !== "merge" && !change.selection) {
      const [found] = await query(`
        SELECT product_id, merchant_id, 0 AS rank FROM souqak.shopper_items
        WHERE account_id = $1 AND slug = $2 AND option_id IS NOT DISTINCT FROM $3
        UNION ALL SELECT product_id, merchant_id, 1 FROM souqak.shopper_catalog WHERE slug = $2
        ORDER BY rank LIMIT 1`, [id, change.slug, change.optionId ?? null]);
      if (found) change.selection = {
        productId: found.product_id as string, merchantId: found.merchant_id as string,
      };
    }
    await apply(query, id, revision as string, change);
    return readFull(query, id);
  });
}

/** Takes out every quantity. What the person saved for later stays saved. */
export async function clearBasket(person: BasketPerson, revision: unknown): Promise<BasketAnswer<Basket>> {
  if (!isExpected(revision)) return invalid({ revision: wrong(revision) });
  return asShopper(person, async (query, id) => {
    await advance(query, id, revision);
    await query("DELETE FROM souqak.shopper_items WHERE account_id = $1 AND NOT saved", [id]);
    await query("UPDATE souqak.shopper_items SET quantity = NULL WHERE account_id = $1", [id]);
    return readFull(query, id);
  });
}

/** What is on sale now under these slugs, to show the person before a merge. Others are left out. */
export async function basketListings(person: BasketPerson, slugs: unknown):
  Promise<BasketAnswer<{ listings: Listing[] }>> {
  if (!Array.isArray(slugs) || slugs.length < 1 || slugs.length > 100 || !slugs.every(slug))
    return invalid({ slugs: wrong(slugs) });
  return asShopper(person, async query => {
    const rows = await query(`
      SELECT c.slug, c.product_id, c.merchant_id, ${listingColumns}
      FROM souqak.shopper_catalog c JOIN souqak.public_catalog p USING (slug)
      JOIN souqak.public_labels($1::text[]) n USING (slug)
      WHERE c.slug = ANY($1::text[]) ORDER BY c.slug COLLATE "C"`, [slugs]);
    return { listings: rows.map(row => listing(row) as Listing) };
  });
}
