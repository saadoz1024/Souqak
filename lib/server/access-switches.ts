// New access that stays closed on every server until its owner says yes. Server only.
//
//   SOUQAK_PUBLIC_STORES=1    guests and shoppers: store pages with rating, number of followers, reviews, buyer photos,
//                             and whether a store takes investors
//   SOUQAK_PUBLIC_SALES=1     everybody: the number sold, and counting visits
//   SOUQAK_CUSTOMER_LISTS=1   a store: sees and exports the names and cities of its customers
//
// Anything but "1" is off. The functions themselves ask, not only the routes, because a page may call them directly.
const switches = {
  stores: "SOUQAK_PUBLIC_STORES", sales: "SOUQAK_PUBLIC_SALES", customers: "SOUQAK_CUSTOMER_LISTS",
} as const;

export type Switch = keyof typeof switches;
export type Closed = `${Switch}_closed`;

export const isOpen = (name: Switch, env: Record<string, string | undefined> = process.env) =>
  env[switches[name]] === "1";

/** The refusal to give back while the switch is off, or null. */
export const closed = (name: Switch): { ok: false; code: Closed } | null =>
  isOpen(name) ? null : { ok: false, code: `${name}_closed` };
