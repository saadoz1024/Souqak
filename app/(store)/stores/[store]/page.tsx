import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StorePage } from "../../../../components/store/store-page";
import { shownPicture } from "../../../../lib/product-picture";
import { searchCatalog, type CatalogSearch, type PublicProduct } from "../../../../lib/server/catalog-search";
import { app } from "../../../../lib/server/request";
import { publicArrivals } from "../../../../lib/server/store-settings";
import { inWords, productsQuestion, storeAddress, wantedProducts } from "../../../../lib/store-page";
import { around, locale, read, Unavailable } from "./open-page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ store: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await locale(), found = await read((await params).store);
  const site = lang === "ar" ? "سوقك" : "Souqak";
  return typeof found === "string" ? { title: site }
    : { title: `${site} | ${inWords(found.store.name, lang)}`, description: inWords(found.store.description, lang).slice(0, 200) || undefined };
}

export default async function StoreRoute({ params, searchParams }: Props) {
  const { store: handle } = await params, lang = await locale();
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams))
    for (const one of value === undefined ? [] : [value].flat()) query.append(name, one);

  const [found, shop] = await Promise.all([read(handle), around()]);
  if (found === "missing") notFound();
  if (typeof found === "string" || !shop) return <Unavailable lang={lang} closed={found === "closed"} here={storeAddress(handle)} />;

  const { store } = found, wanted = store.id ? wantedProducts(query) : null;
  const open = (await app())!;
  const [arrivals, results] = await Promise.all([
    wanted ? [] : publicArrivals(open.guest, handle, null, 1).then(answer => answer.ok ? answer.value.products as PublicProduct[] : [], () => []),
    wanted && searchCatalog(open.guest, productsQuestion(store.id!, wanted)).catch((): "failed" => "failed"),
  ]) as [PublicProduct[], CatalogSearch | "failed" | null];
  const shown = [...shop.products, ...arrivals, ...(results && results !== "failed" ? results.items : [])];
  return <StorePage lang={lang} store={store} arrivals={arrivals} wanted={wanted} found={results} {...shop}
    pictures={Object.fromEntries(shown.map(({ slug, image }) => [slug, shownPicture(image)]))}
    categoryPictures={Object.fromEntries(store.categories.map(({ id, image }) => [id, image ? shownPicture(image) : null]))} />;
}
