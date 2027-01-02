import type { Membership } from "./membership.ts";
import { supplierProfiles } from "./demo-directory.ts";
import { vendorTabs } from "./demo-vendor.ts";
import { supplierTabs } from "./demo-supplier.ts";
import { investorTabs } from "./demo-investor.ts";
import { factoryTabs } from "./demo-factory.ts";
import { factoryProfiles } from "./demo-factories.ts";
import { storeSamples } from "./demo-order-samples.ts";

export const demoData = {
  merchantId: "merchant-a", suppliers: supplierProfiles,
  factories: factoryProfiles, samples: storeSamples,
  tabs: { vendor: vendorTabs, supplier: supplierTabs, investor: investorTabs, factory: factoryTabs },
};

// Only the synthetic session created by createDashboardFixture can use this set.
// Never add these names to production memberships or derive grants from request input.
export const demoMemberships: readonly Membership[] = [{
  userId: "demo-user", merchantId: "merchant-a", active: true,
  permissions: [
    "demo.vendor.home.read", "demo.vendor.orders.list", "demo.vendor.products.list",
    "demo.vendor.notifications.list", "demo.vendor.suppliers.list",
    "demo.supplier.home.read", "demo.supplier.quotes.list", "demo.supplier.orders.list",
    "demo.supplier.products.list", "demo.supplier.notifications.list",
    "demo.supplier.factories.list", "demo.investor.compare.read", "demo.investor.compare.export",
    "demo.investor.home.read", "demo.investor.stores.list", "demo.investor.opportunities.list",
    "demo.investor.notifications.list", "demo.factory.home.read", "demo.factory.requests.list",
    "demo.factory.request.specifications.read",
    "demo.factory.quotes.list", "demo.factory.products.list", "demo.factory.notifications.list",
  ],
}];
