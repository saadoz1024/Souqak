import type { DemoHome, DemoPeriod, SupplierDirectory } from "../../lib/demo-contract";

export type DashboardHomeProps = {
  lang: "ar" | "en";
  data: DemoHome;
  tab: string;
  status: string;
  onTab: (tab: string, status?: string) => void;
  onPeriod: (period: DemoPeriod) => void;
  loadSuppliers: () => Promise<SupplierDirectory | null>;
};
