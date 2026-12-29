import { redirect } from "next/navigation";
import DashboardHome from "../../[area]/home/page";

/** The sample home, without a database. With one, the stored home answers, and nothing of the sample is drawn. */
export default async function SupplierHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.SOUQAK_DATABASE_URL) {
    const { store } = await searchParams;
    redirect("/supplier/overview" + (typeof store === "string" && store ? "?" + new URLSearchParams({ store }) : ""));
  }
  return DashboardHome({ params: Promise.resolve({ area: "supplier" }), searchParams });
}
