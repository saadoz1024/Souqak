import { notFound } from "next/navigation";
import Workspace from "../../../../components/dashboards/workspace";

export default async function DashboardHome({
  params,
}: {
  params: Promise<{ area: string }>;
}) {
  const { area } = await params;
  if (
    area !== "vendor" &&
    area !== "supplier" &&
    area !== "factory" &&
    area !== "investor"
  )
    notFound();
  return <Workspace area={area} overview />;
}
