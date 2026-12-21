import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { VendorPricingPreview } from "../../../../components/dashboards/vendor-pricing-preview";
import { hasLocalVendorPricingFixture } from "../../../../lib/dashboard-server";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";

export default async function PricingPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const requestHeaders = await headers();
  if (
    process.env.SOUQAK_LOCAL_VENDOR_PRICING !== "1" ||
    !localReviewRequest(requestHeaders, process.env.SOUQAK_DASHBOARD_ORIGIN) ||
    !hasLocalVendorPricingFixture(requestHeaders)
  )
    notFound();

  return (
    <VendorPricingPreview
      lang={(await searchParams).lang === "en" ? "en" : "ar"}
    />
  );
}
