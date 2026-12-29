import { notFound, redirect } from "next/navigation";
import Workspace from "../../../components/dashboards/workspace";

export default async function Dashboard({
  params,
}: {
  params: Promise<{ area: string }>;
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
  return <Workspace area={area} />;
}
