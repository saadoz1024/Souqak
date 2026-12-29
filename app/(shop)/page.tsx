import { cookies, headers } from "next/headers";
import { publicPermalinkCatalog, publicSnapshot } from "../../lib/dashboard-server";
import { priceRange, showsSearch } from "../../lib/filters";
import { LocalCatalog } from "../../components/local-catalog";
import { Storefront } from "../../components/storefront";
import { TryAgain } from "../../components/try-again";
import { GuestCheckoutPreviewPermission } from "../../components/guest-checkout-preview/guest-checkout-preview";
import { guestCheckoutPreviewAllowed } from "../../lib/server/guest-checkout-preview";
import { publicSelection } from "../../lib/server/spec-search";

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
    if (name === "spec" && Array.isArray(value)) {
      for (const selection of value) params.append(name, selection);
    } else if (value !== undefined) {
      params.set(name, Array.isArray(value) ? value[0] : value);
    }
  }
  const input = await headers();
  const snapshot = await publicSnapshot(input).catch(() => null);
  if (!snapshot) {
    return (
      <main
        className={showsSearch(params) ? "searchPage" : undefined}
        lang={locale}
        dir={locale === "ar" ? "rtl" : "ltr"}
      >
        <p role="alert">
          {locale === "ar" ? "تعذّر تحميل المنتجات الآن." : "Products are temporarily unavailable."}
        </p>
        <TryAgain ar={locale === "ar"} />
      </main>
    );
  }
  const { items } = snapshot.query(new URLSearchParams());
  const permalink = await publicPermalinkCatalog(input, snapshot);
  const shareableSlugs = snapshot.expires !== undefined && permalink
    ? permalink.snapshot.query(new URLSearchParams()).items.map(({ slug }) => slug)
    : undefined;
  const selection =
    showsSearch(params) && !priceRange(params).invalid
      // After a failed read the page asks again and offers a retry.
      ? await publicSelection(snapshot, params).catch(() => undefined)
      : undefined;
  const local = process.env.SOUQAK_LOCAL_CATALOG === "local";
  const shop = (
    <GuestCheckoutPreviewPermission allowed={guestCheckoutPreviewAllowed(input)}>
      <Storefront
        local={local}
        revision={snapshot.revision}
        expires={snapshot.expires}
        initialLocale={locale}
        products={items}
        initialList={selection?.items}
        initialSpecs={selection?.specs}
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
