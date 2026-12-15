import type { DemoItem, DemoPeriod, DemoText } from "./demo-contract.ts";
import type { ComparedStore, FactoryDirectory, ListedFactory, StoreComparison, StoreSample } from "./demo-discovery-contract.ts";

const label = ({ ar, en }: DemoText) => ({ ar, en });

/** Projection after the supplier-specific list grant. No contact or account metadata. */
export function listedFactories(profiles: readonly ListedFactory[]): FactoryDirectory {
  return {
    illustrative: true,
    items: profiles.filter(profile => profile.listed === true).map(profile => ({
      id: profile.id, name: label(profile.name), city: label(profile.city),
      capabilities: profile.capabilities.map(label), products: profile.products.map(label),
      leadDays: profile.leadDays, minimumUnits: profile.minimumUnits,
    })),
  };
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

/** Use the authorized store list as the population. A sample alone cannot introduce a store. */
export function compareStores(
  merchantId: string, stores: readonly DemoItem[], samples: readonly StoreSample[],
  period: DemoPeriod, from: string, asOf: string,
): StoreComparison {
  const eligible = stores.filter(store => store.status === "saved" || store.status === "watching");
  const items = eligible.map((store): ComparedStore => {
    const id = store.id;
    const name = label(store.title);
    const unavailable = {
      id, name, available: false, orderCount: null, totalHalalas: null, averageOrderHalalas: null, activeDays: null,
    };
    const matches = samples.filter(row => row.merchantId === merchantId && row.storeId === id);
    if (matches.length !== 1) return unavailable;
    const { coverageFrom, orders } = matches[0];
    if (!validDate(coverageFrom) || coverageFrom > from) return unavailable;
    const dates = new Set<string>();
    let totalHalalas = 0;
    let orderCount = 0;
    for (const { date, amountHalalas } of orders) {
      if (!validDate(date)) return unavailable;
      if (date < from || date > asOf) continue;
      if (!Number.isSafeInteger(amountHalalas) || amountHalalas <= 0) return unavailable;
      totalHalalas += amountHalalas;
      if (!Number.isSafeInteger(totalHalalas)) return unavailable;
      dates.add(date);
      orderCount++;
    }
    // Divide whole halalas by orders, rounding a half up without floating-point drift.
    const averageOrderHalalas = orderCount
      ? Number((BigInt(totalHalalas) + BigInt(Math.floor(orderCount / 2))) / BigInt(orderCount))
      : null;
    return { id, name, available: true, orderCount, totalHalalas, averageOrderHalalas, activeDays: dates.size };
  });
  return { illustrative: true, source: "synthetic-order-samples", period, from, asOf, items };
}
