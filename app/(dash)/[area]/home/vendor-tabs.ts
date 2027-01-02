const vendorTabs = ["home", "orders", "products", "stock", "suppliers", "notifications", "settings", "wallet", "categories"] as const;
export type VendorTab = typeof vendorTabs[number];

/** The stored page of an address, or null for the sample home. Without a database there is no stored page. A name
 * that is no tab, and a tab given twice, open the overview, so that nobody lands on samples by a wrong address. */
export function pageOfTab<T>(pages: Record<VendorTab, T | null>, tab: string | string[] | undefined, database: boolean): T | null {
  return database ? pages[vendorTabs.find(name => name === tab) ?? "home"] : null;
}

/** The vendor home, with the store and the language of another address. The home itself decides about the store, so a
 * wrong one goes along too: without it the home would open another store instead of refusing. */
export function vendorHomeAddress({ store, lang }: Record<string, string | string[] | undefined>): string {
  const kept = new URLSearchParams();
  for (const id of [store ?? []].flat()) kept.append("store", id);
  if (lang === "ar" || lang === "en") kept.set("lang", lang);
  return "/vendor/home" + (kept.size ? "?" + kept : "");
}
