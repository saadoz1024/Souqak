import type { DemoPeriod, DemoText } from "./demo-contract.ts";

export type FactoryProfile = {
  id: string;
  name: DemoText;
  city: DemoText;
  capabilities: DemoText[];
  products: DemoText[];
  leadDays: number;
  minimumUnits: number;
};
export type FactoryDirectory = { illustrative: true; items: FactoryProfile[] };
export type ComparedStore = {
  id: string;
  name: DemoText;
  available: boolean;
  orderCount: number | null;
  totalHalalas: number | null;
  averageOrderHalalas: number | null;
  activeDays: number | null;
};
export type StoreComparison = {
  illustrative: true;
  period: DemoPeriod;
  from: string;
  asOf: string;
  source: "synthetic-order-samples";
  items: ComparedStore[];
};
export const comparisonMetrics = ["orderCount", "totalHalalas", "averageOrderHalalas", "activeDays"] as const;
export const comparisonReportRevisionHeader = "X-Comparison-Revision";
export const comparisonReportFilename = "synthetic-store-comparison.json";
export type DiscoveryRead =
  | { action: "supplier.factories.read" }
  | { action: "investor.compare.read"; period?: DemoPeriod };

// Server fixture inputs only. Never expose listing flags, owners or order samples.
export type ListedFactory = FactoryProfile & { listed: boolean };
export type StoreSample = {
  merchantId: string;
  storeId: string;
  coverageFrom: string;
  orders: { date: string; amountHalalas: number }[];
};
