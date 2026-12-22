import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { publicPermalinkCatalog, publicSnapshot } from "../../lib/dashboard-server";
import { priceRange } from "../../lib/filters";
import { LocalCatalog } from "../../components/local-catalog";
import { Storefront } from "../../components/storefront";
import { GuestCheckoutPreviewPermission } from "../../components/guest-checkout-preview/guest-checkout-preview";
import { guestCheckoutPreviewAllowed } from "../../lib/server/guest-checkout-preview";
import { app } from "../../lib/server/request";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale =
    (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (value !== undefined)
      params.set(name, Array.isArray(value) ? value[0] : value);
  }
  // With a database every search has its own page. Without one this page still shows the samples.
  const stored = await app().then(running => running !== null, () => true);
  if (stored && params.size && !params.has("product")) redirect("/search?" + params);
  const input = await headers();
  const snapshot = await publicSnapshot(input).catch(() => null);
  if (!snapshot) {
    return (
      <main lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
        <p role="alert">
          {locale === "ar" ? "تعذّر تحميل المنتجات الآن." : "Products are temporarily unavailable."}
        </p>
        <a href="">{locale === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
      </main>
    );
  }
  const { items } = snapshot.query(new URLSearchParams());
  const permalink = await publicPermalinkCatalog(input, snapshot);
  const shareableSlugs = snapshot.expires !== undefined && permalink
    ? permalink.snapshot.query(new URLSearchParams()).items.map(({ slug }) => slug)
    : undefined;
  const selection =
    params.size && !params.has("product") && !priceRange(params).invalid
      ? snapshot.query(params)
      : undefined;
  const local = stored || process.env.SOUQAK_LOCAL_CATALOG === "local";
  const shop = (
    <GuestCheckoutPreviewPermission allowed={guestCheckoutPreviewAllowed(input)}>
      <Storefront
        local={local}
        revision={snapshot.revision}
        expires={snapshot.expires}
        initialLocale={locale}
        products={items}
        initialList={selection?.items}
        shareOrigin={permalink?.origin}
        shareableSlugs={shareableSlugs}
      />
    </GuestCheckoutPreviewPermission>
  );
  if (!local) return shop;
  return (
    <LocalCatalog
      revision={snapshot.revision}
      available={items.some((item) => item.slug === params.get("product"))}
    >
      {shop}
    </LocalCatalog>
  );
}
