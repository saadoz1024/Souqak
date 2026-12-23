// The last price this browser showed for each product in the basket, to tell the person when it changed.
// Only a help: the review before an order refuses a price that the person has not seen.
const key = "souqak.prices";
export type Prices = Record<string, number>;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Storage can be closed, and what stands there need not be ours. */
export function readSeen(storage: () => Store = () => localStorage): Prices {
  try {
    const found: unknown = JSON.parse(storage().getItem(key) ?? "{}");
    if (!found || typeof found !== "object") return {};
    return Object.fromEntries(Object.entries(found).filter(([, price]) => Number.isSafeInteger(price) && price >= 0));
  } catch {
    return {};
  }
}

export function keepSeen(prices: Prices, storage: () => Store = () => localStorage) {
  try { storage().setItem(key, JSON.stringify(prices)); } catch { /* Then only this page remembers. */ }
}

/** At the end of a session: the next person on this device sees nothing of the last one. */
export function forgetSeen(storage: () => Store = () => localStorage) {
  try { storage().removeItem(key); } catch { /* Nothing was kept. */ }
}

/** The earlier price of every product whose price is another one now. `told` was said on this page before. */
export function changedPrices(now: Prices, seen: Prices, told: Prices = {}): Prices {
  return Object.fromEntries(Object.entries(now).flatMap(([slug, price]) => {
    const before = Object.hasOwn(seen, slug) && seen[slug] !== price ? seen[slug]! : Object.hasOwn(told, slug) ? told[slug]! : price;
    return before === price ? [] : [[slug, before]];
  }));
}
