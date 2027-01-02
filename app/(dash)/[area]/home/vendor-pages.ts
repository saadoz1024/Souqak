import type { ReactNode } from "react";
import type { VendorQuery } from "./vendor-page";
import { VendorNotifications } from "./vendor-notifications";
import { VendorOrders } from "./vendor-orders";
import { VendorOverview } from "./vendor-overview";
import { VendorProducts } from "./vendor-products";
import { VendorStock } from "./vendor-stock";
import { VendorStoreSettings } from "./vendor-store-settings";
import { VendorSuppliers } from "./vendor-suppliers";
import { VendorTaxonomy } from "./vendor-taxonomy";
import { VendorWallet } from "./vendor-wallet";
import { pageOfTab, type VendorTab } from "./vendor-tabs";

export type StoredVendorPage = (props: { query: VendorQuery }) => Promise<ReactNode>;

/** The pages of the vendor home that show stored records. One that is null is not built yet, and its address still
 * shows the sample home. A function, because the pages and their frame import each other. */
export function vendorPages(): Record<VendorTab, StoredVendorPage | null> {
  return {
    home: VendorOverview,
    orders: VendorOrders,
    products: VendorProducts,
    stock: VendorStock,
    suppliers: VendorSuppliers,
    notifications: VendorNotifications,
    settings: VendorStoreSettings,
    wallet: VendorWallet,
    categories: VendorTaxonomy,
  };
}

/** The stored page of an address, when the accounts' database is there. */
export function storedVendorPage(tab: string | string[] | undefined): StoredVendorPage | null {
  return pageOfTab(vendorPages(), tab, Boolean(process.env.SOUQAK_DATABASE_URL));
}
