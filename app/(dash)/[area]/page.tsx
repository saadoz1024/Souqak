import { notFound, redirect } from "next/navigation";
import Workspace from "../../../components/dashboards/workspace";
import { vendorHomeAddress } from "./home/vendor-tabs";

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
  // With the accounts' database a vendor has stored pages, and never sees the samples below.
  if (area === "vendor" && process.env.SOUQAK_DATABASE_URL) {
    redirect(vendorHomeAddress(await searchParams));
  }
  return <Workspace area={area} />;
}
