import { redirect } from "next/navigation";
import DashboardHome from "../../[area]/home/page";

/** The sample home, without a database. With one, the stored home answers, and nothing of the sample is drawn. */
export default async function SupplierHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.SOUQAK_DATABASE_URL) {
    const { store } = await searchParams;
    // A repeated store stays repeated, so that the home refuses it.
    const kept = new URLSearchParams([store ?? []].flat().filter((one, _, all) => one || all.length > 1).map(one => ["store", one]));
    redirect("/supplier/overview" + (kept.size ? "?" + kept : ""));
  }
  return DashboardHome({ params: Promise.resolve({ area: "supplier" }), searchParams });
}
