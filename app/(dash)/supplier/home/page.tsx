import { redirect } from "next/navigation";
import DashboardHome from "../../[area]/home/page";
import { supplierHomeAddress } from "../home-address";

/** The sample home, without a database. With one, the stored home answers, and nothing of the sample is drawn. */
export default async function SupplierHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.SOUQAK_DATABASE_URL) redirect(supplierHomeAddress(await searchParams));
  return DashboardHome({ params: Promise.resolve({ area: "supplier" }), searchParams });
}
