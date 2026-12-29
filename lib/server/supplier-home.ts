// The work of one supplier store for its home (S001): quotes, orders and stock. Server only.
import type { QuotePage, QuoteRow, Status } from "../supplier-quotes.ts";
import type { OrderPage } from "../supplier-orders.ts";
import { listSupplyOrders } from "./fulfilment.ts";
import { listQuotes } from "./quotes.ts";
import type { Member } from "./request.ts";
import { listSupplierStock } from "./supplier-stock.ts";

export type SupplierWork = {
  /** Every quote of the store by its stored state. A state without quotes is missing. */
  quotes: Partial<Record<Status, number>>;
  /** The newest requests that wait for an offer. */
  requests: Pick<QuoteRow, "id" | "number" | "partner" | "totalMinor" | "createdAt">[];
  /** Orders that nobody has accepted yet. */
  newOrders: number;
  stock: {
    /** Null: the store has not said when stock is low, so nothing can be low. */
    threshold: number | null;
    low: number;
    /** Whether a product has no quantity. Nobody knows whether such a product is low. */
    unknown: boolean;
    items: { id: string; nameAr: string; nameEn: string; stock: number }[];
  };
};

/** What the membership must hold. The stock list also asks for the stored entitlement inventory.read. */
export const homeRights = ["supplier.quote.read", "supplier.order.read", "supplier.catalog.read"];

/** The three lists that the home opens, each with its own right on the server and in the database. All of it or nothing:
 * one refusal refuses the home, and after a failed read nobody knows whether the person holds that right. */
export async function readSupplierHome(member: Member): Promise<SupplierWork | "denied" | "failed"> {
  const [quotes, orders, stock] = await Promise.all([
    listQuotes(member, "supplier", new URLSearchParams({ status: "requested", size: "5" })),
    listSupplyOrders(member, { stage: "new", size: "1" }),
    listSupplierStock(member, { search: "", stock: "low", page: "1", size: "4" }),
  ]);
  if (!quotes.ok || !orders.ok || !stock.ok)
    return [quotes, orders, stock].some(answer => !answer.ok && answer.code === "denied") ? "denied" : "failed";
  // Each list looked at its own right only, at its own moment. One that was withdrawn meanwhile refuses the home too.
  try {
    const { rows: [now] } = await member.query("SELECT permissions FROM souqak.my_memberships() WHERE merchant_id = $1", [member.merchantId]);
    if (!homeRights.every(right => (now?.permissions as string[] | undefined)?.includes(right))) return "denied";
  } catch (error) {
    console.error("The rights of the supplier's home could not be read again:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return "failed";
  }
  const asked = quotes.value as QuotePage, { threshold, counts, items } = stock.value;
  return {
    quotes: asked.counts,
    requests: asked.quotes.map(({ id, number, partner, totalMinor, createdAt }) => ({ id, number, partner, totalMinor, createdAt })),
    newOrders: (orders.value as OrderPage).counts.new ?? 0,
    stock: { threshold, low: counts.low, unknown: counts.unknown > 0,
      items: items.map(({ id, nameAr, nameEn, stock }) => ({ id, nameAr, nameEn, stock: stock! })) },
  };
}
