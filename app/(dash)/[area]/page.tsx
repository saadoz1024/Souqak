import { notFound } from "next/navigation";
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
  return <Workspace area={area} />;
}
