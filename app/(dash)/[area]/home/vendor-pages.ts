import type { ReactNode } from "react";
import type { VendorQuery } from "./vendor-page";
import { VendorNotifications } from "./vendor-notifications";
import { VendorOrders } from "./vendor-orders";
import { VendorOverview } from "./vendor-overview";
import { VendorProducts } from "./vendor-products";
import { VendorSuppliers } from "./vendor-suppliers";

export type StoredVendorPage = (props: { query: VendorQuery }) => Promise<ReactNode>;
export type VendorTab = "home" | "orders" | "products" | "suppliers" | "notifications";

/** The pages of the vendor home that show stored records. One that is null is not built yet, and its address still
 * shows the sample home. A function, because the pages and their frame import each other. */
export function vendorPages(): Record<VendorTab, StoredVendorPage | null> {
  return {
    home: VendorOverview,
    orders: VendorOrders,
    products: VendorProducts,
    suppliers: VendorSuppliers,
    notifications: VendorNotifications,
  };
}

/** The stored page of an address, when the accounts' database is there. */
export function storedVendorPage(tab: string | string[] | undefined): StoredVendorPage | null {
  if (!process.env.SOUQAK_DATABASE_URL) return null;
  const pages = vendorPages();
  const name = tab ?? "home";
  return typeof name === "string" && Object.hasOwn(pages, name) ? pages[name as VendorTab] : null;
}
