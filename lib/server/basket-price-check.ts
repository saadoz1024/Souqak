import type { SessionResolver } from "./auth.ts";
import { createShopperReadTransaction, type ShopperPoolResolver } from "./shopper-read-transaction.ts";

type Query = (sql: string, params: unknown[]) => Promise<readonly unknown[]>;
type Transaction = <T>(account: string, work: (query: Query) => Promise<T>) => Promise<T>;
type Permit = (account: string, permission: "shopper.basket.own", merchantId?: string) => boolean;

class PriceCheckError extends Error {}

export type PreviousBasketPrice = {
  slug: string;
  productId: string;
  merchantId: string;
  priceHalalas: number;
};

type Availability = "unknown" | "out-of-stock" | "insufficient" | "sufficient";

export type BasketPriceItem = { slug: string; quantity: number } & (
  | { status: "current" | "repriced"; availability: Availability; unitHalalas: number; lineHalalas: number }
  | { status: "unavailable" | "replaced"; availability: null; unitHalalas: null; lineHalalas: null }
);

export type BasketPriceResult = {
  revision: string;
  totalHalalas: number | null;
  items: BasketPriceItem[];
};

// The stable projection shares the binding, basket and catalog statement snapshot.
const snapshotSql = `
  SELECT actor.shopper_id, coalesce(b.revision::text, '0') AS revision,
    i.slug, i.product_id, i.merchant_id, i.quantity,
    c.product_id AS current_product_id, c.merchant_id AS current_merchant_id,
    CASE WHEN c.product_id = i.product_id AND c.merchant_id = i.merchant_id
      THEN c.price_halalas::text END AS price,
    a.availability
  FROM (SELECT souqak.shopper_id() AS shopper_id) actor
  LEFT JOIN souqak.shopper_baskets b ON b.account_id = actor.shopper_id
  LEFT JOIN souqak.shopper_items i ON i.account_id = b.account_id AND i.quantity IS NOT NULL
    AND ($2::text IS NULL OR i.merchant_id = $2)
  LEFT JOIN souqak.shopper_catalog c ON c.slug = i.slug
  LEFT JOIN souqak.shopper_basket_availability() a ON a.slug = i.slug
  WHERE actor.shopper_id = $1 ORDER BY i.slug COLLATE "C"`;

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function revision(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,18})$/.test(value)
    && BigInt(value) <= 9223372036854775807n;
}

function unitPrice(value: unknown): number {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(value)) throw new PriceCheckError("Unavailable");
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new PriceCheckError("Unavailable");
  return amount;
}

function comparisonPrices(previous: readonly PreviousBasketPrice[]) {
  const prices = new Map<string, PreviousBasketPrice>();
  for (const item of previous) {
    if (!item || !identifier(item.slug) || !identifier(item.productId) || !identifier(item.merchantId)
      || !Number.isSafeInteger(item.priceHalalas) || item.priceHalalas < 0 || prices.has(item.slug)) {
      throw Error("Invalid");
    }
    prices.set(item.slug, {
      slug: item.slug, productId: item.productId, merchantId: item.merchantId, priceHalalas: item.priceHalalas,
    });
  }
  return prices;
}

function calculate(
  rows: readonly unknown[], accountId: string, expected: string, prices: Map<string, PreviousBasketPrice>,
): BasketPriceResult {
  if (!Array.isArray(rows) || !rows.length) throw new PriceCheckError("Denied");
  const items: BasketPriceItem[] = [];
  const seen = new Set<string>();
  let totalHalalas = 0;
  let blocked = false;

  for (const row of rows) {
    if (row === null || typeof row !== "object" || !("shopper_id" in row) || row.shopper_id !== accountId) {
      throw new PriceCheckError("Denied");
    }
    const { revision: actual, slug, product_id, merchant_id, quantity, current_product_id,
      current_merchant_id, price, availability } = row as Record<string, unknown>;
    if (!revision(actual)) throw new PriceCheckError("Unavailable");
    if (actual !== expected) throw new PriceCheckError(items.length ? "Unavailable" : "Stale");
    if (slug === null && rows.length === 1 && product_id === null && merchant_id === null
      && quantity === null && current_product_id === null && current_merchant_id === null
      && price === null && availability === null) {
      break;
    }
    if (!identifier(slug) || !identifier(product_id) || !identifier(merchant_id) || seen.has(slug)
      || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new PriceCheckError("Unavailable");
    }
    seen.add(slug);
    if (current_product_id === null && current_merchant_id === null && price === null) {
      if (availability !== null) throw new PriceCheckError("Unavailable");
      items.push({ slug, quantity, status: "unavailable", availability: null, unitHalalas: null, lineHalalas: null });
      blocked = true;
      continue;
    }
    if (!identifier(current_product_id) || !identifier(current_merchant_id)) throw new PriceCheckError("Unavailable");
    if (current_product_id !== product_id || current_merchant_id !== merchant_id) {
      if (price !== null || availability !== null) throw new PriceCheckError("Unavailable");
      items.push({ slug, quantity, status: "replaced", availability: null, unitHalalas: null, lineHalalas: null });
      blocked = true;
      continue;
    }

    if (availability !== "unknown" && availability !== "out-of-stock"
      && availability !== "insufficient" && availability !== "sufficient") throw new PriceCheckError("Unavailable");
    const unitHalalas = unitPrice(price);
    const lineHalalas = unitHalalas * quantity;
    if (!Number.isSafeInteger(lineHalalas) || !Number.isSafeInteger(totalHalalas + lineHalalas)) {
      throw new PriceCheckError("Unavailable");
    }
    totalHalalas += lineHalalas;
    const earlier = prices.get(slug);
    const repriced = earlier?.productId === product_id && earlier.merchantId === merchant_id
      && earlier.priceHalalas !== unitHalalas;
    items.push({ slug, quantity, status: repriced ? "repriced" : "current", availability, unitHalalas, lineHalalas });
  }
  return { revision: expected, totalHalalas: blocked ? null : totalHalalas, items };
}

// Server composition only. Bind the transaction to the account's dedicated
// session_user and resolve it after COMMIT, as with createShopperBasket.
export function createBasketPriceCheck(
  auth: SessionResolver, permits: Permit, transaction: Transaction, merchantId?: string,
) {
  async function check(
    session: string, expectedRevision: string, previous: readonly PreviousBasketPrice[] = [],
  ): Promise<BasketPriceResult> {
    const principal = auth.resolve(session);
    if (!principal?.accountId) throw Error("Denied");
    const { accountId, expiresAt } = principal;
    function authorize() {
      const current = auth.resolve(session);
      if (current?.accountId !== accountId || current.expiresAt !== expiresAt
        || permits(accountId, "shopper.basket.own", merchantId) !== true) throw new PriceCheckError("Denied");
    }
    authorize();
    if (!revision(expectedRevision) || !Array.isArray(previous)
      || (merchantId !== undefined && !identifier(merchantId))) throw Error("Invalid");
    // Earlier prices can mark a difference for the same listing only.
    const prices = comparisonPrices(previous);
    try {
      const result = await transaction(accountId, async query => {
        authorize();
        const rows = await query(snapshotSql, [accountId, merchantId ?? null]);
        authorize();
        return calculate(rows, accountId, expectedRevision, prices);
      });
      authorize();
      return result;
    } catch (error) {
      if (error instanceof PriceCheckError) throw error;
      throw new PriceCheckError("Unavailable");
    }
  }
  return { check };
}

// Opt-in server composition. Each pool must connect as the shopper's own login.
export function createNativeBasketPriceCheck(
  auth: SessionResolver, permits: Permit, poolForAccount: ShopperPoolResolver, merchantId?: string,
) {
  const transaction = createShopperReadTransaction(poolForAccount);
  return createBasketPriceCheck(auth, permits, (account, work) =>
    transaction(account, async query => {
      const [binding] = await query(
        "SELECT current_user = session_user AND souqak.shopper_id() = $1 AS bound",
        [account],
      );
      if (binding?.bound !== true) throw new PriceCheckError("Denied");
      return work(query);
    }), merchantId);
}
