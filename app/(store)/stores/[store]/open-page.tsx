// What the pages of one store do before they show anything: the language, the store, and the person who reads.
import { cookies, headers } from "next/headers";
import { cache } from "react";
import type { Locale } from "../../../../lib/catalog";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { app } from "../../../../lib/server/request";
import { publicStore } from "../../../../lib/server/store-settings";
import type { ShopProduct } from "../../../../lib/shop-basket";
import { withOpenPictures, type Store } from "../../../../lib/store-page";
import { shopVisitor } from "../../../../lib/visitor";

export const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

/** The store, read once for the title and the page. "closed": this server shows no store pages yet. "failed": it could
 * not be read, which nobody may take for a store that does not exist. */
export const read = cache(async (handle: string): Promise<{ store: Store } | "missing" | "closed" | "failed"> => {
  if (!/^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle)) return "missing";
  try {
    const open = await app();
    if (!open) return "closed";
    // Asked for the person who reads, so that the answer says whether they follow the store.
    const person = await open.who.person(await headers()).catch(() => null);
    const found = await publicStore(person?.query ?? open.guest, handle);
    if (found.ok) return { store: (await withOpenPictures(open.guest, [found.value as Store], ["logoFileId", "coverFileId"]))[0]! };
    return found.code === "stores_closed" ? "closed" : found.code === "missing" ? "missing" : "failed";
  } catch {
    return "failed";
  }
});

/** Who reads, their basket, and the whole public list that a basket needs. Null: the list could not be read. */
export async function around() {
  const asked = await headers(), host = asked.get("host");
  // The list as any guest reads it: the products of a visitor's own demo session belong to no store page.
  const guest = { get: (name: string) => name === "host" ? host : null };
  const [snapshot, { visitor, person, basket }] = await Promise.all([publicSnapshot(guest).catch(() => null), shopVisitor(asked)]);
  if (!snapshot) return null;
  const products: ShopProduct[] = snapshot.query(new URLSearchParams()).items;
  return { products, categories: visibleLabels(products).categories, visitor, owner: person?.accountId ?? null, first: basket };
}

export function Unavailable({ lang, closed, here }: { lang: Locale; closed: boolean; here: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <main style={{ padding: 48 }}>
      <h1>{closed ? t("صفحات المتاجر غير متاحة بعد", "Store pages are not open yet") : t("تعذّر تحميل المتجر الآن", "This store is temporarily unavailable")}</h1>
      <p role="alert">{closed ? t("يمكنك البحث في منتجات كل المتاجر.", "You can search the products of every store.") : t("حاول مرة أخرى بعد قليل.", "Try again in a moment.")}</p>
      {closed ? <a href="/search">{t("ابحث في المنتجات", "Search the products")}</a> : <a href={here}>{t("حاول مرة أخرى", "Try again")}</a>}
    </main>
  );
}
