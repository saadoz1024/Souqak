// New access that stays closed on every server until its owner says yes. Server only.
//
//   SOUQAK_PUBLIC_STORES=1    guests and shoppers: store pages with rating, number of followers, reviews, buyer photos,
//                             and whether a store takes investors
//   SOUQAK_PUBLIC_SALES=1     everybody: the number sold, and counting visits
//   SOUQAK_CUSTOMER_LISTS=1   a store: sees and exports the names and cities of its customers
//   SOUQAK_INVESTOR_FIGURES=1   an investor: the figures of stores that agreed, as list, store, comparison and file
//   SOUQAK_RETURN_PHOTOS=1      a store: the buyer's photos of returned goods. The buyer always sees them
//   SOUQAK_SUPPLIER_PICTURES=1  a store that may ask for quotes: the pictures of a supplier's products
//   SOUQAK_REGISTRATION=1       everybody: a new account, and a new password when the old one is forgotten.
//                               It also needs a mailbox (see mailbox.ts), and today that is one on this computer only
//   SOUQAK_SERVICES=1           a vendor: marketing companies, models and influencers
//   SOUQAK_AFFILIATES=1         a vendor: the commission offered to marketers. Nothing is counted or paid
//   SOUQAK_BOOKING=1            a vendor: asking for a time with a model. Nobody confirms or is told
//
// Anything but "1" is off. The functions themselves ask, not only the routes, because a page may call them directly.
const switches = {
  stores: "SOUQAK_PUBLIC_STORES", sales: "SOUQAK_PUBLIC_SALES", customers: "SOUQAK_CUSTOMER_LISTS",
  investors: "SOUQAK_INVESTOR_FIGURES", returnPhotos: "SOUQAK_RETURN_PHOTOS", supplierPictures: "SOUQAK_SUPPLIER_PICTURES",
  registration: "SOUQAK_REGISTRATION", services: "SOUQAK_SERVICES", affiliates: "SOUQAK_AFFILIATES",
  booking: "SOUQAK_BOOKING",
} as const;

export type Switch = keyof typeof switches;
export type Closed = `${Switch}_closed`;

export const isOpen = (name: Switch, env: Record<string, string | undefined> = process.env) =>
  env[switches[name]] === "1";

/** The refusal to give back while the switch is off, or null. */
export const closed = (name: Switch): { ok: false; code: Closed } | null =>
  isOpen(name) ? null : { ok: false, code: `${name}_closed` };
