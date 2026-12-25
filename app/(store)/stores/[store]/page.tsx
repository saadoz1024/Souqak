import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { StorePage } from "../../../../components/store/store-page";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { shownPicture } from "../../../../lib/product-picture";
import { searchCatalog, type CatalogSearch, type PublicProduct } from "../../../../lib/server/catalog-search";
import { app } from "../../../../lib/server/request";
import { publicArrivals, publicStore } from "../../../../lib/server/store-settings";
import type { ShopProduct } from "../../../../lib/shop-basket";
import { inWords, productsQuestion, storeAddress, wantedProducts, type Store } from "../../../../lib/store-page";
import { shopVisitor } from "../../../../lib/visitor";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ store: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

/** The store, read once for the title and the page. "closed": this server shows no store pages yet. "failed": it could
 * not be read, which nobody may take for a store that does not exist. */
const read = cache(async (handle: string): Promise<{ store: Store } | "missing" | "closed" | "failed"> => {
  if (!/^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle)) return "missing";
  try {
    const open = await app();
    if (!open) return "closed";
    // Asked for the person who reads, so that the answer says whether they follow the store.
    const person = await open.who.person(await headers()).catch(() => null);
    const found = await publicStore(person?.query ?? open.guest, handle);
    if (found.ok) return { store: found.value as Store };
    return found.code === "stores_closed" ? "closed" : found.code === "missing" ? "missing" : "failed";
  } catch {
    return "failed";
  }
});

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

  const asked = await headers(), host = asked.get("host");
  // The list as any guest reads it: the products of a visitor's own demo session belong to no store page.
  const guest = { get: (name: string) => name === "host" ? host : null };
  const [found, snapshot, { visitor, person, basket }] = await Promise.all([read(handle), publicSnapshot(guest).catch(() => null), shopVisitor(asked)]);
  if (found === "missing") notFound();
  if (typeof found === "string" || !snapshot) return <Unavailable lang={lang} closed={found === "closed"} here={storeAddress(handle)} />;

  const { store } = found, wanted = store.id ? wantedProducts(query) : null;
  const open = (await app())!;
  const [arrivals, results] = await Promise.all([
    wanted ? [] : publicArrivals(open.guest, handle, null, 1).then(answer => answer.ok ? answer.value.products as PublicProduct[] : [], () => []),
    wanted && searchCatalog(open.guest, productsQuestion(store.id!, wanted)).catch((): "failed" => "failed"),
  ]) as [PublicProduct[], CatalogSearch | "failed" | null];
  const items: ShopProduct[] = snapshot.query(new URLSearchParams()).items;
  const shown = [...items, ...arrivals, ...(results && results !== "failed" ? results.items : [])];
  return <StorePage lang={lang} store={store} arrivals={arrivals} wanted={wanted} found={results} products={items}
    pictures={Object.fromEntries(shown.map(({ slug, image }) => [slug, shownPicture(image)]))}
    categoryPictures={Object.fromEntries(store.categories.map(({ id, image }) => [id, image ? shownPicture(image) : null]))}
    categories={visibleLabels(items).categories} visitor={visitor} owner={person?.accountId ?? null} first={basket} />;
}

function Unavailable({ lang, closed, here }: { lang: "ar" | "en"; closed: boolean; here: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <main style={{ padding: 48 }}>
      <h1>{closed ? t("صفحات المتاجر غير متاحة بعد", "Store pages are not open yet") : t("تعذّر تحميل المتجر الآن", "This store is temporarily unavailable")}</h1>
      <p role="alert">{closed ? t("يمكنك البحث في منتجات كل المتاجر.", "You can search the products of every store.") : t("حاول مرة أخرى بعد قليل.", "Try again in a moment.")}</p>
      {closed ? <a href="/search">{t("ابحث في المنتجات", "Search the products")}</a> : <a href={here}>{t("حاول مرة أخرى", "Try again")}</a>}
    </main>
  );
}
