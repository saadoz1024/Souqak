import type { DemoArea, DemoHome, DemoItem, DemoKpi, DemoTab, DemoText, FactorySpecificationRead, SupplierDirectory } from "./demo-contract.ts";
import type { demoData } from "./demo-data.ts";
import type { Membership, Session } from "./membership.ts";
import { compareStores, listedFactories } from "./demo-discovery.ts";
import type { FactoryDirectory, StoreComparison } from "./demo-discovery-contract.ts";
import type { InvestorWatchlist } from "./demo-investor.ts";

const asOf = "2026-12-13";
const day = 86_400_000;
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const text = ({ ar, en }: DemoText) => ({ ar, en });

function areaOf(action: unknown): DemoArea | null {
  switch (action) {
    case "vendor.home.read": return "vendor";
    case "supplier.home.read": return "supplier";
    case "investor.home.read": return "investor";
    case "factory.home.read": return "factory";
    default: return null;
  }
}

function project(item: DemoItem, published: boolean): DemoItem {
  return {
    id: item.id, title: text(item.title), detail: text(item.detail), date: item.date,
    status: item.id === "p1" && published ? "published" : item.status,
    ...(item.quantity !== undefined && { quantity: item.quantity }),
    ...(item.amountHalalas !== undefined && { amountHalalas: item.amountHalalas }),
  };
}

function visibleWatchlistItems(session: Session, items: DemoItem[], watchlist: InvestorWatchlist) {
  if (watchlist.userId !== session.userId || watchlist.merchantId !== session.merchantId) return [];
  return items.filter(item => {
    if (item.status !== "saved" && item.status !== "watching") return false;
    const matches = watchlist.listings.filter(listing => listing.id === item.id);
    return matches.length === 1 && matches[0].visible === true && matches[0].consented === true;
  });
}

function cards(area: DemoArea, tabs: DemoTab[]): DemoKpi[] {
  function count(tab: string, status: string, ar: string, en: string): DemoKpi {
    const rows = tabs.find(group => group.id === tab)!.items;
    return {
      id: tab + "-" + status, tab, status, label: { ar, en }, unit: "count",
      value: rows.filter(item => item.status === status).length,
    };
  }
  switch (area) {
    case "vendor": return [
      count("orders", "new", "طلبات جديدة", "New orders"),
      count("orders", "processing", "قيد التنفيذ", "Processing"),
      count("orders", "completed", "طلبات مكتملة", "Completed orders"),
      count("products", "published", "منتجات منشورة", "Published products"),
    ];
    case "supplier": return [
      count("quotes", "new", "طلبات تسعير جديدة", "New quote requests"),
      count("quotes", "processing", "عروض قيد الإعداد", "Quotes in progress"),
      count("orders", "pending", "طلبات معلقة", "Pending orders"),
      count("products", "low", "مخزون منخفض", "Low stock"),
    ];
    case "investor": return [
      count("opportunities", "new", "فرص جديدة", "New opportunities"),
      count("stores", "saved", "متاجر محفوظة", "Saved stores"),
      count("stores", "watching", "متاجر قيد المتابعة", "Stores tracked"),
      count("opportunities", "reviewed", "فرص تمت مراجعتها", "Reviewed opportunities"),
    ];
    case "factory": return [
      count("requests", "new", "طلبات جديدة", "New requests"),
      count("requests", "review", "قيد المراجعة", "Under review"),
      count("requests", "ready", "جاهزة للتسعير", "Ready to quote"),
      count("requests", "completed", "طلبات مكتملة", "Completed requests"),
    ];
  }
}

export function selectedDemoMembership(session: Session, memberships: readonly Membership[]) {
  const matches = memberships.filter(m => m.userId === session.userId && m.merchantId === session.merchantId);
  return matches.length === 1 ? matches[0] : null;
}

/** Only input is untrusted. Session, grants, the tenant dataset and draft state stay on the server. */
export function readDemo(
  session: Session | null, memberships: readonly Membership[], data: typeof demoData,
  input: unknown, published: boolean, watchlist?: InvestorWatchlist,
): DemoHome | SupplierDirectory | FactoryDirectory | StoreComparison | FactorySpecificationRead | null {
  if (!session || !session.userId || !session.merchantId || data.merchantId !== session.merchantId) return null;
  const membership = selectedDemoMembership(session, memberships);
  if (membership?.active !== true) return null;
  const grants = membership.permissions;
  if (!Array.isArray(grants) || !input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) {
    return null;
  }
  const keys = Reflect.ownKeys(input);
  const action: unknown = Object.getOwnPropertyDescriptor(input, "action")?.value;
  if (action === "factory.request.specifications.read") {
    if (keys.length !== 2 ||
        !grants.includes("demo.factory.home.read") ||
        !grants.includes("demo.factory.requests.list") ||
        !grants.includes("demo.factory.request.specifications.read")) return null;
    const id: unknown = Object.getOwnPropertyDescriptor(input, "id")?.value;
    if (typeof id !== "string") return null;
    const item = data.tabs.factory.find(tab => tab.id === "requests")?.items.find(item => item.id === id);
    if (!item) return null;
    const specs = item.factorySpecifications;
    return {
      requestId: item.id, date: item.date,
      factorySpecifications: specs ? {
        sizes: specs.sizes, color: text(specs.color), fabric: text(specs.fabric), print: text(specs.print),
      } : null,
    };
  }
  if (action === "vendor.suppliers.read") {
    if (keys.length !== 1 || !grants.includes("demo.vendor.suppliers.list")) return null;
    return {
      illustrative: true,
      items: data.suppliers.filter(profile => profile.listed === true).map(profile => ({
        id: profile.id, name: text(profile.name), category: text(profile.category), city: text(profile.city),
        rating: profile.rating, minimumHalalas: profile.minimumHalalas, products: profile.products.map(text),
      })),
    };
  }
  if (action === "supplier.factories.read") {
    if (keys.length !== 1 || !grants.includes("demo.supplier.factories.list")) return null;
    return listedFactories(data.factories);
  }
  if (keys.some(key => key !== "action" && key !== "period")) return null;
  const period: unknown = keys.includes("period") ? Object.getOwnPropertyDescriptor(input, "period")?.value : "30d";
  if (period !== "7d" && period !== "30d" && period !== "90d" && period !== "all") return null;
  const end = Date.parse(asOf);
  const daysBack = period === "all" ? null : (Number(period.slice(0, -1)) - 1) * day;
  if (action === "investor.compare.read") {
    if (!grants.includes("demo.investor.compare.read") || !grants.includes("demo.investor.stores.list")) return null;
    const stores = data.tabs.investor.find(tab => tab.id === "stores");
    if (!stores) return null;
    const from = daysBack === null ? "2026-08-15" : toDate(end - daysBack);
    const items = watchlist ? visibleWatchlistItems(session, stores.items, watchlist) : stores.items;
    return compareStores(session.merchantId, items, data.samples, period, from, asOf);
  }
  const area = areaOf(action);
  if (!area) return null;
  const areaTabs = data.tabs[area];
  if (!grants.includes(`demo.${area}.home.read`) ||
      !areaTabs.every(tab => grants.includes(`demo.${area}.${tab.id}.list`))) return null;

  let source: DemoTab[] = areaTabs;
  if (area === "investor" && watchlist) {
    const stores = data.tabs.investor.find(tab => tab.id === "stores");
    const visibleItems = visibleWatchlistItems(session, stores?.items ?? [], watchlist);
    const visibleIds = new Set(visibleItems.map(item => item.id));
    source = data.tabs.investor.map(tab => ({
      ...tab,
      items: tab.id === "stores" ? visibleItems : tab.items.filter(item => visibleIds.has(item.listingId ?? "")),
    }));
  }

  const start = daysBack === null
    ? Math.min(end, ...source.flatMap(tab => tab.items.map(item => Date.parse(item.date))))
    : end - daysBack;
  const cutoff = toDate(start);
  const tabs = source.map(tab => ({
    id: tab.id, label: text(tab.label),
    items: tab.items.filter(item => item.date >= cutoff && item.date <= asOf)
      .map(item => project(item, area === "vendor" && tab.id === "products" && published)),
  }));
  const dates = new Map<string, number>();
  for (const item of tabs[0].items) dates.set(item.date, (dates.get(item.date) ?? 0) + 1);
  const series = Array.from({ length: (end - start) / day + 1 }, (_, index) => {
    const date = toDate(start + index * day);
    return { date, value: dates.get(date) ?? 0 };
  });
  return { area, period, asOf, illustrative: true, kpis: cards(area, tabs), series, tabs };
}
