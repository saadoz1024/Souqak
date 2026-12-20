import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { VendorInventory } from "../../../../components/dashboards/vendor-inventory";
import { localInventoryEnabled } from "../../../../lib/server/local-inventory-enabled";
import { configuredMerchantInventory } from "../../../../lib/server/merchant-inventory";

export const dynamic = "force-dynamic";

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  if (!localInventoryEnabled(await headers())) notFound();
  const { lang } = await searchParams;
  const locale =
    lang === "en" ||
    (lang !== "ar" && (await cookies()).get("souqak-lang")?.value === "en")
      ? "en"
      : "ar";
  return (
    <VendorInventory
      initialLang={locale}
      merchantSession={!!configuredMerchantInventory()}
    />
  );
}
