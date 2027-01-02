import { headers } from "next/headers";
import { notFound } from "next/navigation";
import "@fontsource-variable/readex-pro";
import { vendorStaffReview } from "../../../../lib/server/vendor-staff-review";
import { StaffReviewScreen } from "./staff-review-screen";

export const dynamic = "force-dynamic";

export default async function VendorStaffPage({ searchParams }: {
  searchParams: Promise<{ store?: string; lang?: string }>;
}) {
  const staff = vendorStaffReview();
  if (!staff) notFound();
  const { store, lang } = await searchParams;
  if (typeof store !== "string") notFound();
  const review = await staff.read(await headers(), store).catch(() => undefined);
  return <StaffReviewScreen store={store} language={lang === "en" ? "en" : "ar"} initial={review} />;
}
