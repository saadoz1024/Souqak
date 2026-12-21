import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LocalCatalog } from "../../../../components/local-catalog";
import { Storefront } from "../../../../components/storefront";
import { publicPermalinkCatalog } from "../../../../lib/dashboard-server";

export const dynamic = "force-dynamic";

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) notFound();
  const catalog = await publicPermalinkCatalog(await headers());
  if (!catalog) notFound();
  const { origin, snapshot } = catalog;
  const { items } = snapshot.query(new URLSearchParams());
  if (!items.some((item) => item.slug === slug)) notFound();

  // Relative storefront links still work when opened in a new tab.
  const { lang, ...navigation } = await searchParams;
  const query = Object.entries(navigation);
  if (query.length === 1) {
    const [name, value] = query[0];
    if (typeof value === "string" && (
      (name === "shop" && value === "1") ||
      (name === "sort" && value === "rating") ||
      (name === "product" && items.some((item) => item.slug === value)) ||
      (name === "category" && items.some((item) => item.category === value)) ||
      (name === "store" && items.some((item) => item.store === value))
    )) redirect("/?" + new URLSearchParams({ [name]: value }));
  }

  const local = process.env.SOUQAK_LOCAL_CATALOG === "local";
  const preferredLocale = (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const locale = lang === "en" || lang === "ar" ? lang : preferredLocale;
  const shop = (
    <Storefront
      canonicalSlug={slug}
      shareOrigin={origin}
      local={local}
      revision={snapshot.revision}
      initialLocale={locale}
      products={items}
    />
  );
  return local ? (
    <LocalCatalog revision={snapshot.revision} available canonicalSlug={slug}>
      {shop}
    </LocalCatalog>
  ) : shop;
}
