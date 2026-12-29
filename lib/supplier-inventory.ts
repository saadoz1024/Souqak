// The supplier's products with their stock (S009), to read: the address of the list and what the person reads.
import { pageSizes } from "./supplier-format.ts";

/** `out` is a counted zero. `unknown` means that nobody entered a number, which says nothing about the shelf. */
export type StockState = "in" | "out" | "unknown";

/** The one place that turns a number into a state. "Low stock" belongs here too, once the owner has decided what low is
 * (asked 29 December 2026). No limit is stored today, so a small number counts as in stock. */
export const stockState = (stock: number | null): StockState => stock === null ? "unknown" : stock > 0 ? "in" : "out";

export const stockWords: Record<StockState, readonly [ar: string, en: string]> = {
  in: ["متوفر", "In stock"],
  out: ["نفد المخزون", "Out of stock"],
  unknown: ["غير معروف", "Unknown"],
};
/** What the server can filter by. */
export const stockChoices = ["in", "out"] as const;

/** The whole store without its archived products. */
export type StockFigures = { all: number } & Record<StockState, number>;

/** `inStock` is counted by a second question, so a sale in between must not make a number negative. */
export const stockFigures = (all: number, out: number, inStock: number): StockFigures =>
  ({ all, in: inStock, out, unknown: Math.max(0, all - out - inStock) });

export type InventoryAddress = { search: string; stock: string; page: string; size: string };
const names = ["search", "stock", "page", "size"] as const;

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readInventory(params: URLSearchParams): InventoryAddress {
  const asked = Object.fromEntries(names.map(name => [name, params.get(name)?.trim() ?? ""])) as InventoryAddress;
  return {
    search: asked.search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim(),
    stock: (stockChoices as readonly string[]).includes(asked.stock) ? asked.stock : "",
    page: /^[1-9][0-9]{0,4}$/.test(asked.page) ? asked.page : "1",
    size: pageSizes.includes(asked.size) ? asked.size : pageSizes[0]!,
  };
}

/** The address after a change. Every change but a page number starts again at page 1. */
export function inventoryAddress(store: string, now: InventoryAddress, change: Partial<InventoryAddress>): string {
  const next = { ...now, page: "1", ...change }, params = new URLSearchParams({ store });
  const usual: Partial<InventoryAddress> = { page: "1", size: pageSizes[0]! };
  for (const name of names) if (next[name] && next[name] !== usual[name]) params.set(name, next[name]);
  return "/supplier/products?" + params;
}
