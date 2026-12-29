const vendorTabs = ["home", "orders", "products", "suppliers", "notifications"] as const;
export type VendorTab = typeof vendorTabs[number];

/** The stored page of an address, or null for the sample home. Without a database there is no stored page. A name
 * that is no tab, and a tab given twice, open the overview, so that nobody lands on samples by a wrong address. */
export function pageOfTab<T>(pages: Record<VendorTab, T | null>, tab: string | string[] | undefined, database: boolean): T | null {
  return database ? pages[vendorTabs.find(name => name === tab) ?? "home"] : null;
}
