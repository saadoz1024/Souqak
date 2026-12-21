import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { VendorOrdersSource } from "../../../../components/vendor-orders-source/orders";
import {
  orderArtworkNames,
  type VendorOrdersArtwork,
} from "../../../../components/vendor-orders-source/artwork";
import { canViewVendorPreview } from "../onboarding/preview";

export const dynamic = "force-dynamic";

async function readOrdersArtwork(folder: string) {
  try {
    const entries = await Promise.all(
      orderArtworkNames.map(async (name) => {
        const [extension, mime] =
          name === "product" ? ["png", "png"] : ["svg", "svg+xml"];
        const file = await readFile(
          join(folder, "original-v011-v012", `${name}.${extension}`),
        );
        return [
          name,
          `data:image/${mime};base64,${file.toString("base64")}`,
        ] as const;
      }),
    );
    return Object.fromEntries(entries) as VendorOrdersArtwork;
  } catch {
    return undefined;
  }
}

export default async function VendorOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  if (!canViewVendorPreview(await headers())) notFound();
  const folder = process.env.SOUQAK_VENDOR_ONBOARDING_ARTWORK;
  if (!folder || !isAbsolute(folder)) notFound();
  const artwork = await readOrdersArtwork(folder);
  if (!artwork) notFound();

  const { lang } = await searchParams;
  return (
    <VendorOrdersSource
      artwork={artwork}
      language={lang === "en" ? "en" : "ar"}
    />
  );
}
