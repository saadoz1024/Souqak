"use client";
import { ChevronLeft, ChevronRight, FilePlus2, Heart, MapPin, Package, Search, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import {
  heartWords, listAddress, money, pageNumbers, pageSizes, productLine, readAddress, setHeart, shown, supplierAddress,
  type Partner, type Partners, type SuppliersAddress,
} from "../../lib/vendor-suppliers";
import { Notice } from "./products";
import shared from "./products.module.css";
import css from "./vendor-suppliers.module.css";

export const title = { ar: "الموردين", en: "Suppliers" };

/** V030. */
export function VendorSuppliers({ lang, owner, store, address, list, hearts: given, mayAsk }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  address: SuppliersAddress;
  list: Partners;
  /** The ids of every supplier this person keeps. Null: no right to keep any, or it could not be read. */
  hearts: string[] | null;
  mayAsk: boolean;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [hearts, setHearts] = useState(() => new Set(given));
  const [trouble, setTrouble] = useState("");
  // Somebody else has signed in on this browser: nothing of this list stays.
  const [other, setOther] = useState(false);
  const running = useRef(new Set<string>());
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { items, total, page, size } = list, pages = Math.max(1, Math.ceil(total / size));
  const go = (change: Partial<SuppliersAddress>) => start(() => router.push(listAddress(store, address, change)));

  async function press(id: string) {
    if (running.current.has(id)) return;
    running.current.add(id);
    const wanted = !hearts.has(id), answer = await setHeart(owner, store, id, wanted);
    // The second half of a double press must not take the first one back.
    setTimeout(() => running.current.delete(id), 800);
    if (!answer.ok && answer.code === "other_account") return setOther(true);
    setTrouble(answer.ok ? "" : answer.code);
    if (answer.ok) setHearts(now => {
      const next = new Set(now);
      if (wanted) next.add(id); else next.delete(id);
      return next;
    });
  }

  if (other) return <Notice lang={lang} kind="other" title={title} />;
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div><h1>{title[lang]}</h1><p>{t("ابحث عن أفضل الموردين واطلب عروض أسعار تنافسية", "Find the best suppliers and request competitive quotes")}</p></div>
      </div>

      <form className={css.filters} role="search" action="/vendor/suppliers" onSubmit={event => {
        event.preventDefault();
        go(readAddress(new URLSearchParams({ size: address.size, search: String(new FormData(event.currentTarget).get("search") ?? "") })));
      }}>
        <input type="hidden" name="store" value={store} />
        <label className={css.search}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
          <span className="spoken">{t("ابحث عن مورد", "Search for a supplier")}</span>
          <input type="search" name="search" key={address.search} defaultValue={address.search} maxLength={100} placeholder={t("ابحث عن مورد ...", "Search for a supplier ...")} /></label>
        <button type="submit">{t("بحث", "Search")}</button>
      </form>

      <p role="alert" className={css.trouble}>{trouble && <>{heartWords(trouble, lang)}{trouble === "signed_out"
        && <> <a href={"/sign-in?ended=1&next=" + encodeURIComponent(listAddress(store, address, { page: address.page }))}>{t("تسجيل الدخول", "Sign in")}</a></>}</>}</p>

      <section aria-label={title[lang]} aria-busy={waiting || undefined}>
        {items.length ? (
          <ul className={css.cards}>{items.map(supplier => (
            <Card key={supplier.id} lang={lang} store={store} supplier={supplier} mayAsk={mayAsk}
              kept={given && hearts.has(supplier.id)} press={() => void press(supplier.id)} />
          ))}</ul>
        ) : (
          <p className={shared.empty}>{address.search ? t("لا يوجد مورد مطابق. غيّر البحث.", "No supplier matches. Change the search.")
            : t("لا يوجد موردون في القائمة بعد. يظهر المورد هنا بعد أن ينشر ملفه.", "No supplier is listed yet. A supplier appears here after publishing a profile.")}</p>
        )}
      </section>

      {total > 0 && (
        <div className={css.foot}>
          <p>{t(`عرض ${(page - 1) * size + 1} إلى ${Math.min(page * size, total)} من ${total}`, `Showing ${(page - 1) * size + 1} to ${Math.min(page * size, total)} of ${total}`)}</p>
          {pages > 1 && (
            <nav aria-label={t("الصفحات", "Pages")}>
              {page > 1 && <a className={css.step} href={listAddress(store, address, { page: String(page - 1) })}><ChevronLeft size={16} aria-hidden="true" />{t("السابق", "Previous")}</a>}
              <ul>{pageNumbers(page, pages).map((n, i) => (
                <li key={n || "gap" + i}>{n ? <a href={listAddress(store, address, { page: String(n) })} aria-current={n === page ? "page" : undefined}
                  aria-label={t(`صفحة ${n}`, `Page ${n}`)}>{n}</a> : <span aria-hidden="true">…</span>}</li>
              ))}</ul>
              {page < pages && <a className={css.step} href={listAddress(store, address, { page: String(page + 1) })}>{t("التالي", "Next")}<ChevronRight size={16} aria-hidden="true" /></a>}
            </nav>
          )}
          <label>{t("عرض", "Show")}
            <select value={address.size} onChange={event => go({ size: event.target.value })}>{pageSizes.map(one => <option key={one}>{one}</option>)}</select></label>
        </div>
      )}
    </div>
  );
}

function Card({ lang, store, supplier, mayAsk, kept, press }: {
  lang: Locale; store: string; supplier: Partner; mayAsk: boolean; kept: boolean | null; press: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { id, name, city, category, minimumHalalas: least, rating } = supplier;
  const word = shown(name, lang), place = shown(city, lang), kind = shown(category, lang), goods = productLine(supplier.products, lang);
  return (
    <li className={css.card}>
      <div className={css.cover}>
        {kept !== null && <button type="button" className={css.heart} aria-pressed={kept} aria-label={t("المفضلة: ", "Favourite: ") + word} onClick={press}><Heart size={18} strokeWidth={1.5} aria-hidden="true" /></button>}
      </div>
      <div className={css.inside}>
        <span className={css.logo} aria-hidden="true">{[...word][0]}</span>
        <h2><bdi>{word}</bdi></h2>
        {place && <p className={css.place}><MapPin size={16} strokeWidth={1.5} aria-hidden="true" /><bdi>{place}</bdi></p>}
        <ul className={css.facts}>
          {typeof rating === "number" && <li><Star size={16} aria-hidden="true" /><b><bdi>{rating.toFixed(1)}</bdi></b> {t("التقييم", "Rating")}</li>}
          {kind && <li><bdi>{kind}</bdi></li>}
          {least !== undefined && <li>{least ? <>{t("أقل طلب", "Minimum order")} <b><bdi>{money(least)}</bdi> {t("ر.س", "SAR")}</b></> : t("بلا حد أدنى للطلب", "No minimum order")}</li>}
        </ul>
        {goods.names.length > 0 && <p className={css.goods}><bdi>{goods.names.join(t("، ", ", "))}</bdi>{goods.more > 0 && t(` و${goods.more} غيرها`, ` and ${goods.more} more`)}</p>}
        <div className={css.acts}>
          <a href={supplierAddress(store, id)} aria-label={t("عرض المنتجات: ", "View products: ") + word}><Package size={18} strokeWidth={1.5} aria-hidden="true" /><span>{t("عرض المنتجات", "View products")}</span></a>
          {mayAsk && <a href={supplierAddress(store, id, true)} aria-label={t("طلب عرض سعر: ", "Request a quote: ") + word}><FilePlus2 size={18} strokeWidth={1.5} aria-hidden="true" /><span>{t("طلب عرض سعر", "Request a quote")}</span></a>}
        </div>
      </div>
    </li>
  );
}

/** For a person with several stores. */
export function SupplierStores({ lang, stores }: { lang: Locale; stores: { id: string; name: { ar: string; en: string } }[] }) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{title[lang]}</h1><p>{lang === "ar" ? "اختر المتجر" : "Choose the store"}</p></div></div>
      <ul className={shared.stores}>{stores.map(({ id, name }) => <li key={id}><a href={"/vendor/suppliers?store=" + id}><bdi>{shown(name, lang)}</bdi></a></li>)}</ul>
    </div>
  );
}
