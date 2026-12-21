import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { canReadLocalVendorPreview } from "../../../../lib/dashboard-server";
import { VendorCustomers } from "../../../../components/vendor-customers-source/customers";
import {
  artSources,
  type CustomerArtwork,
} from "../../../../components/vendor-customers-source/artwork";
import { canViewVendorPreview } from "../onboarding/preview";

export const dynamic = "force-dynamic";

async function readArtwork(folder: string) {
  try {
    const entries = await Promise.all(
      artSources.map(async ([name, frame]) => {
        const bytes = await readFile(join(folder, frame, `${name}.svg`));
        return [
          name,
          `data:image/svg+xml;base64,${bytes.toString("base64")}`,
        ] as const;
      }),
    );
    return Object.fromEntries(entries) as CustomerArtwork;
  } catch {
    return undefined;
  }
}

export default async function VendorCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string; frame?: string }>;
}) {
  const request = await headers();
  if (!canViewVendorPreview(request) || !canReadLocalVendorPreview(request))
    notFound();

  const folder = process.env.SOUQAK_VENDOR_ONBOARDING_ARTWORK;
  if (!folder || !isAbsolute(folder)) notFound();
  const art = await readArtwork(folder);
  if (!art) notFound();

  const { lang, frame } = await searchParams;
  return (
    <VendorCustomers
      key={frame === "drawer" ? "drawer" : "list"}
      art={art}
      language={lang === "en" ? "en" : "ar"}
      drawerReview={frame === "drawer"}
    />
  );
}
