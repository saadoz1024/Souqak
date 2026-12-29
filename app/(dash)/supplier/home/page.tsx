import { SupplierConnected } from "../../../../components/dashboards/supplier-quotes-link";
import DashboardHome from "../../[area]/home/page";

/** The supplier's dashboard as every area has it, with the link to the stored quotes where accounts are connected. */
export default async function SupplierHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const home = await DashboardHome({ params: Promise.resolve({ area: "supplier" }), searchParams });
  return process.env.SOUQAK_DATABASE_URL ? <SupplierConnected>{home}</SupplierConnected> : home;
}
