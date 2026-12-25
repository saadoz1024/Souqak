import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ProductPage } from "../../../../components/store/product-page";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { inWords, noDetails, type Compared, type Details } from "../../../../lib/product-page";
import { shownPicture } from "../../../../lib/product-picture";
import { publicProducts } from "../../../../lib/server/catalog-search";
import { app } from "../../../../lib/server/request";
import type { ShopProduct } from "../../../../lib/shop-basket";
import { productPictures } from "../../../../lib/store-page";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

/** The product and the whole public list, read once for the title and the page. Null: the shop could not be read, which nobody
 * may take for a product that does not exist. */
const read = cache(async (slug: string): Promise<{ items: ShopProduct[]; found: Compared | null; gallery: string[] } | null> => {
  if (slug.length > 200 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return { items: [], found: null, gallery: [] };
  // Read as any guest would: what only this demo session has published gets no address of its own.
  const host = (await headers()).get("host"), guest = { get: (name: string) => name === "host" ? host : null };
  try {
    const open = await app();
    const [snapshot, listed, told, gallery] = await Promise.all([
      publicSnapshot(guest),
      open && publicProducts(open.guest, [slug]),
      open && open.guest("SELECT souqak.public_product($1) AS answer", [slug]),
      open ? productPictures(open.guest, slug) : [],
    ]);
    const { items } = snapshot.query(new URLSearchParams());
    const product = listed ? listed[0] : items.find(item => item.slug === slug);
    const details = told ? told.rows[0]?.answer as Details | null | undefined : noDetails;
    return { items, found: product && details ? { product, details } : null, gallery };
  } catch {
    return null;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await locale(), found = (await read((await params).slug))?.found;
  const site = lang === "ar" ? "سوقك" : "Souqak";
  return found ? { title: `${site} | ${inWords(found.product.name, lang)}`, description: inWords(found.product.description, lang).slice(0, 200) } : { title: site };
}

export default async function ProductRoute({ params, searchParams }: Props) {
  const { slug } = await params, { option } = await searchParams;
  const lang = await locale();
  const [shop, { visitor, person, basket }] = await Promise.all([read(slug), shopVisitor(await headers())]);
  if (!shop) {
    return (
      <main style={{ padding: 48 }}>
        <p role="alert">{lang === "ar" ? "تعذّر تحميل المنتج الآن." : "This product is temporarily unavailable."}</p>
        <a href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
      </main>
    );
  }
  const { items, found } = shop;
  if (!found) notFound();
  return <ProductPage lang={lang} product={found.product} details={found.details} wanted={typeof option === "string" ? option : null}
    products={items} gallery={shop.gallery} pictures={Object.fromEntries([...items, found.product].map(({ slug, image }) => [slug, shownPicture(image)]))}
    categories={visibleLabels(items).categories} visitor={visitor} owner={person?.accountId ?? null} first={basket} />;
}
