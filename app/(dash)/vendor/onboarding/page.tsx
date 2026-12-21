import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { VendorOnboarding } from "../../../../components/vendor-onboarding/onboarding";
import { readOnboardingArtwork } from "./preview";

export const dynamic = "force-dynamic";

export default async function VendorOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const artwork = await readOnboardingArtwork(await headers());
  if (!artwork) notFound();

  const { lang } = await searchParams;
  return (
    <VendorOnboarding
      artwork={artwork}
      accountLanguage={lang === "en" ? "en" : "ar"}
    />
  );
}
