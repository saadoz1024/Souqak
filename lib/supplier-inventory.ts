// The supplier's products with their stock (S009), to read, and the number from which a product is low.
import { forAccount } from "./for-account.ts";
import { pageSizes } from "./supplier-format.ts";

/** Named by souqak.list_supplier_stock alone. `out` is a counted zero. `unknown` means that nobody entered a number, which
 * says nothing about the shelf. `low` needs a number that the business itself has set: there is no default (owner, 29 December 2026). */
export type StockState = "in" | "low" | "out" | "unknown";

export const stockWords: Record<StockState, readonly [ar: string, en: string]> = {
  in: ["متوفر", "In stock"],
  low: ["مخزون منخفض", "Low stock"],
  out: ["نفد المخزون", "Out of stock"],
  unknown: ["غير معروف", "Unknown"],
};
/** What the list can be filtered by. */
export const stockChoices = ["in", "low", "out"] as const;
export type StockChoice = typeof stockChoices[number];

/** The whole store without its archived products. */
export type StockFigures = { all: number } & Record<StockState, number>;

export type InventoryAddress = { search: string; stock: StockChoice | ""; page: string; size: string };
const names = ["search", "stock", "page", "size"] as const;

/** Reads the address. A value that the list does not know counts as not chosen, so an old link still opens. */
export function readInventory(params: URLSearchParams): InventoryAddress {
  const asked = Object.fromEntries(names.map(name => [name, params.get(name)?.trim() ?? ""])) as Record<typeof names[number], string>;
  return {
    search: asked.search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim(),
    stock: stockChoices.find(one => one === asked.stock) ?? "",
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

export const settingsAddress = (store: string) => "/supplier/settings?store=" + store;

/** Only against slips of the keyboard. The table has the same limit. */
export const thresholdLimit = 1_000_000;
export type ThresholdError = "empty" | "not_whole" | "too_small" | "too_large";

/** The number a person typed, in 0-9 or in Arabic digits. */
export function readUnits(typed: string): number | ThresholdError {
  const plain = typed.trim().replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) & 15));
  if (!plain) return "empty";
  if (/^-[0-9]+$/.test(plain)) return "too_small";
  if (!/^[0-9]+$/.test(plain)) return "not_whole";
  const units = Number(plain);
  return units < 1 ? "too_small" : units > thresholdLimit ? "too_large" : units;
}

type Saved = { units: number | null; revision: string };
type Send = (address: string, init: RequestInit) => Promise<Response>;
const refusals = ["denied", "stale", "invalid", "unconfirmed", "signed_out", "other_account"] as const;
export type ThresholdRefusal = typeof refusals[number] | "failed";

/** Whose number it is. Each kind of store has its own address and its own rights. */
export type StockSide = "supplier" | "vendor";

async function ask(account: string, store: string, init: RequestInit, send: Send, side: StockSide) {
  const response = await send(`/api/${side}/stock-threshold/${store}`, { ...init, credentials: "same-origin", cache: "no-store",
    headers: { ...forAccount(account), ...(init.body && { "Content-Type": "application/json" }) }, signal: AbortSignal.timeout(20_000) });
  const answer = await response.json().catch(() => null) as { result?: Saved; error?: string } | null;
  return { response, saved: response.ok && typeof answer?.result?.revision === "string" ? answer.result : null, error: answer?.error };
}

/** `units` null: nothing is low any more. `revision`: the one the person was looking at. */
export async function saveUnits(account: string, store: string, units: number | null, revision: string, send: Send = fetch, side: StockSide = "supplier"): Promise<Saved | ThresholdRefusal> {
  try {
    const { response, saved, error } = await ask(account, store, { method: "POST", body: JSON.stringify({ units, revision }) }, send, side);
    if (saved) return saved;
    // Without an answer of ours, as from a proxy or the sign-in page of a hotel, nobody knows whether it was saved.
    // "unavailable" is our own word for a change that the database did not keep.
    return refusals.find(one => one === error) ?? (error === "unavailable" || response.status >= 400 && response.status < 500 ? "failed" : "unconfirmed");
  } catch {
    return "unconfirmed";
  }
}

/** What is saved now. Null when it cannot be read. */
export async function loadUnits(account: string, store: string, send: Send = fetch, side: StockSide = "supplier"): Promise<Saved | null> {
  try {
    return (await ask(account, store, { method: "GET" }, send, side)).saved;
  } catch {
    return null;
  }
}
