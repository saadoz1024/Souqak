"use client";
import { Navigation, Phone, Store as Shop } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { Basket } from "../../lib/server/shopper-basket";
import type { ShopProduct } from "../../lib/shop-basket";
import { branchesAddress, doorWords, hoursWords, inWords, pictureAddress, placeWords, storeAddress, type Branch, type Store } from "../../lib/store-page";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";
import css from "./store-branches.module.css";
import { Glass, Path, Pin, StoreTop, Toast, useToast } from "./store-page";
import page from "./store-page.module.css";

/** W035, the branches of one store. The drawing lays one card over a map; without pictures of a map every branch is in the list. */
export function StoreBranches({ lang, store, branches, ways, products, categories, visitor, owner, first }: {
  lang: Locale;
  store: Store;
  /** "failed": they could not be read, which nobody may take for a store without branches. */
  branches: Branch[] | "failed";
  /** The link that shows the way, by branch. A branch whose place is not known has none. */
  ways: Record<string, string>;
  /** The whole public list: the basket on this device forgets a product that is not in it. */
  products: ShopProduct[];
  categories: React.ComponentProps<typeof StoreHeader>["categories"];
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  first: Basket | null;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const basket = useShopBasket({ lang, products, visitor, owner, first });
  const [toast, say] = useToast();
  const [words, setWords] = useState("");
  const here = branchesAddress(store.handle), title = t("فروع المتجر", "Store branches");
  const all = branches === "failed" ? [] : branches, asked = words.trim().toLocaleLowerCase();
  // Both names count: a person may know the branch by the one that is not on the page.
  const shown = all.filter(branch => !asked
    || [branch.name.ar, branch.name.en, placeWords(branch, lang)].some(text => text?.toLocaleLowerCase().includes(asked)));

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={basket.loaded ? basket.count : null} visitor={visitor} here={here} />
      <main className={page.page}>
        <StoreTop lang={lang} store={store} visitor={visitor} owner={owner} here={here} say={say} hero={false} />
        <section className={page.band} aria-labelledby="branches-title">
          <Path lang={lang} store={store} title={title} />
          <div className={page.head}>
            <h2 id="branches-title">{title}</h2>
            {all.length > 1 && (
              <label className={page.pill}><span className="spoken">{t("ابحث عن فرع بالاسم أو العنوان", "Search the branches by name or address")}</span>
                <input type="search" value={words} placeholder={t("ابحث عن اسم الفرع", "Search for a branch")} onChange={event => setWords(event.target.value)} /><Glass /></label>
            )}
          </div>
          {branches === "failed" ? (
            <p className={page.none} role="alert">{t("تعذّر تحميل الفروع الآن. ", "The branches could not be loaded. ")}<a href={here}>{t("حاول مرة أخرى", "Try again")}</a></p>
          ) : !all.length ? (
            <p className={page.none}>{t("لم يضف هذا المتجر فروعًا بعد. ", "This store has not added any branches yet. ")}
              <Link href={storeAddress(store.handle)}>{t("العودة إلى المتجر", "Back to the store")}</Link></p>
          ) : (
            <>
              <p className={page.none} role="status">{!shown.length && t("لا يوجد فرع بهذا الاسم أو العنوان.", "No branch has this name or address.")}</p>
              <ul className={css.list}>{shown.map(branch => <Card key={branch.id} branch={branch} way={ways[branch.id]} lang={lang} t={t} />)}</ul>
            </>
          )}
        </section>
      </main>
      <Toast lang={lang} refused={basket.refused} words={toast} />
    </>
  );
}

function Card({ branch, way, lang, t }: { branch: Branch; way?: string; lang: Locale; t: (ar: string, en: string) => string }) {
  const { id, phone, opening } = branch, picture = pictureAddress(branch.pictureFileId);
  const hours = hoursWords(opening, lang), door = doorWords(opening, lang), place = placeWords(branch, lang);
  return (
    <li className={css.card} data-testid="branch">
      <div className={css.top}>
        <span className={css.badge}>{picture ? <img src={picture} alt="" loading="lazy" /> : <Shop size={24} strokeWidth={1.4} aria-hidden="true" />}</span>
        <div className={css.names}>
          <h3 id={"branch-" + id}>{inWords(branch.name, lang)}</h3>
          {hours && <p>{hours}</p>}
        </div>
        {door && <p className={css.door} data-open={opening?.open || undefined}>{door}</p>}
      </div>
      {(place || phone) && (
        <div className={css.info}>
          {place && <p><Pin /><span>{place}</span></p>}
          {phone && <p><Phone size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("الهاتف", "Phone")}</span><a href={"tel:" + phone}><bdi dir="ltr">{phone}</bdi></a></p>}
        </div>
      )}
      {way && (
        <a className={css.way} id={"way-" + id} aria-labelledby={`way-${id} branch-${id}`} href={way} target="_blank" rel="noreferrer">
          <Navigation size={20} strokeWidth={1.5} aria-hidden="true" />{t("الحصول على الاتجاهات", "Get directions")}
          <span className="spoken">{t(" (تفتح خرائط Google في نافذة جديدة)", " (opens Google Maps in a new tab)")}</span></a>
      )}
    </li>
  );
}
