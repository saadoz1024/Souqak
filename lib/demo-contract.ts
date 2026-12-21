/** Local synthetic preview only. Import these types without importing server fixtures. */
export type DemoArea = "vendor" | "supplier" | "investor" | "factory";
export type DemoPeriod = "7d" | "30d" | "90d" | "all";
export type DemoText = { ar: string; en: string };
export type DemoKpi = {
  id: string;
  label: DemoText;
  value: number;
  unit: "count" | "halalas" | "percent" | "days";
  tab: string;
  status?: string;
};
export type DemoPoint = { date: string; value: number };
export type FactoryRequestSpecifications = Readonly<{
  sizes: string;
  color: DemoText;
  fabric: DemoText;
  print: DemoText;
}>;
export type FactorySpecificationRead = {
  requestId: string;
  date: string;
  factorySpecifications: FactoryRequestSpecifications | null;
};
export type DemoItem = {
  id: string;
  title: DemoText;
  status: string;
  date: string;
  detail: DemoText;
  amountHalalas?: number;
  quantity?: number;
};
export type DemoTab = { id: string; label: DemoText; items: DemoItem[] };
export type DemoHome = {
  area: DemoArea;
  period: DemoPeriod;
  asOf: string;
  illustrative: true;
  kpis: DemoKpi[];
  series: DemoPoint[];
  tabs: DemoTab[];
  supplierQuoteJourney?: true;
  supplierOrdersPreview?: true;
  supplierUiDemo?: true;
};
export type SupplierProfile = {
  id: string;
  name: DemoText;
  category: DemoText;
  city: DemoText;
  rating: number;
  minimumHalalas: number;
  products: DemoText[];
};
export type ListedSupplier = SupplierProfile & { listed: boolean };
export type SupplierDirectory = { illustrative: true; items: SupplierProfile[] };
export type DemoRead =
  | { action: `${DemoArea}.home.read`; period?: DemoPeriod }
  | { action: "vendor.suppliers.read" };
