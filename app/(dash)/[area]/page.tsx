import { notFound, redirect } from "next/navigation";
import Workspace from "../../../components/dashboards/workspace";
import { supplierHomeAddress } from "../supplier/home-address";
import { vendorHomeAddress } from "./home/vendor-tabs";
import { InvestorClosed } from "./investor-closed";

export default async function Dashboard({
  params,
  searchParams,
}: {
  params: Promise<{ area: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { area } = await params;
  if (
    area !== "vendor" &&
    area !== "supplier" &&
    area !== "investor" &&
    area !== "factory"
  )
    notFound();
  if (area === "factory" && process.env.SOUQAK_DATABASE_URL) {
    redirect("/factory/home?tab=requests");
  }
  // With the accounts' database a vendor and a supplier have stored pages, and nobody sees the samples below.
  if (area === "vendor" && process.env.SOUQAK_DATABASE_URL) {
    redirect(vendorHomeAddress(await searchParams));
  }
  if (area === "supplier" && process.env.SOUQAK_DATABASE_URL) {
    redirect(supplierHomeAddress(await searchParams));
  }
  if (area === "investor" && process.env.SOUQAK_DATABASE_URL) {
    return <InvestorClosed query={await searchParams} />;
  }
  return <Workspace area={area} />;
}
