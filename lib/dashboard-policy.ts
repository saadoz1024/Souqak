import { publicCatalog, type Entry, type Product } from "./catalog.ts";
import { execute, type MerchantData } from "./merchant.ts";
import { demoData, demoMemberships } from "./demo-data.ts";
import { readDemo, selectedDemoMembership } from "./demo-policy.ts";
import type { InvestorWatchlist } from "./demo-investor.ts";

const commands = [
  { action: "vendor.catalog.read", id: "p1" },
  { action: "vendor.catalog.publish", id: "p1" },
  { action: "supplier.order.read", id: "o1" },
  { action: "supplier.document.read", id: "d1", parentId: "o1" },
  { action: "investor.metrics.read" },
  { action: "factory.request.read", id: "r1" },
  { action: "factory.attachment.read", id: "f1", parentId: "r1" },
] as const;

function knownCommand(input: unknown) {
  if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) return;
  const size = Reflect.ownKeys(input).length;
  return commands.find(command => Object.keys(command).length === size &&
    Object.entries(command).every(([key, value]) => Object.getOwnPropertyDescriptor(input, key)?.value === value));
}

/** Construct once per server-controlled local test session. Never accept a fixture from the client. */
export function createDashboardFixture(draft: Entry, readWatchlist?: () => InvestorWatchlist | undefined) {
  const [product] = publicCatalog([{ ...draft, published: true }]);
  if (draft.published !== false || !product) throw new TypeError("Expected an eligible synthetic draft");
  const session = { userId: "demo-user", merchantId: "merchant-a" };
  const { merchantId } = session;
  const data: MerchantData = {
    memberships: [{ ...session, active: true, permissions: commands.map(command => command.action) }],
    products: [{ ...product, id: "p1", merchantId, activeStore: true, published: false }],
    orders: [{ id: "o1", merchantId, status: "pending" }, { id: "o3", merchantId, status: "ready" }],
    requests: [{ id: "r1", merchantId, status: "open" }],
    files: [
      { id: "d1", merchantId, parentId: "o1", kind: "supplier-document", key: "merchant-a/supplier-document/o1/d1" },
      { id: "f1", merchantId, parentId: "r1", kind: "factory-attachment", key: "merchant-a/factory-attachment/r1/f1" },
    ],
  };
  return Object.freeze({
    selection() {
      return { ...session, membership: selectedDemoMembership(session, demoMemberships) };
    },
    action(input: unknown) {
      const command = knownCommand(input);
      if (!command) {
        return readDemo(session, demoMemberships, demoData, input, data.products[0].published, readWatchlist?.());
      }
      if ("parentId" in command) {
        const file = data.files.find(item => item.id === command.id);
        if (file?.parentId !== command.parentId) return null;
        return execute(data, session, { action: command.action, id: command.id });
      }
      return execute(data, session, command);
    },
    supplierPreviewIdentity() {
      const home = readDemo(session, demoMemberships, demoData, { action: "supplier.home.read" }, false);
      if (!home || !("area" in home) || home.area !== "supplier") return null;
      return Object.freeze({ accountId: session.userId, merchantId: session.merchantId });
    },
    products: () => publicCatalog(data.products),
  });
}

export type DashboardFixture = ReturnType<typeof createDashboardFixture>;

export function dashboardAction(fixture: DashboardFixture | null, input: unknown) {
  return fixture?.action(input) ?? null;
}

export function dashboardProducts(fixture: DashboardFixture | null): Product[] {
  return fixture?.products() ?? [];
}
