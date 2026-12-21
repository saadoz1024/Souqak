import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { VendorOnboarding } from "../../../../components/vendor-onboarding/onboarding";
import { readOnboardingArtwork } from "./preview";

export const dynamic = "force-dynamic";

export default async function VendorOnboardingPage() {
  const artwork = await readOnboardingArtwork(await headers());
  if (!artwork) notFound();

  return <VendorOnboarding artwork={artwork} />;
}
