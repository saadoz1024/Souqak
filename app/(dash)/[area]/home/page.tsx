import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import Workspace from "../../../../components/dashboards/workspace";
import { readVendorOverviewArtwork } from "../../../../components/vendor-overview/artwork";
import { localAppearanceEnabled } from "../../../../lib/dashboard-server";
import { canViewVendorPreview } from "../../vendor/onboarding/preview";

export default async function DashboardHome({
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
    area !== "factory" &&
    area !== "investor"
  )
    notFound();
  // Normalize before hydration so the first history entry keeps its router state.
  const { period, ...other } = await searchParams;
  if (
    period !== undefined &&
    (typeof period !== "string" ||
      !["7d", "30d", "90d", "all"].includes(period))
  ) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(other)) {
      if (typeof value === "string") query.append(key, value);
      else value?.forEach((item) => query.append(key, item));
    }
    redirect("/" + area + "/home" + (query.size ? "?" + query : ""));
  }
  const vendorOverviewArtwork =
    area === "vendor" && canViewVendorPreview(await headers())
      ? await readVendorOverviewArtwork()
      : undefined;
  return (
    <Workspace
      area={area}
      overview
      appearance={area === "vendor" && localAppearanceEnabled()}
      vendorOverviewArtwork={vendorOverviewArtwork}
    />
  );
}
