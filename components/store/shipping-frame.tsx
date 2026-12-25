// What the two shipping pages have in common: the title with the way to the other page, the choice of a store, and why there is nothing to show.
import type { Locale, Text } from "../../lib/catalog";
import { companiesPage, shippingPage } from "../../lib/shipping";
import css from "./shipping.module.css";

export type ShippingPage = "settings" | "companies";
export const shippingTitles: Record<ShippingPage, Text> = {
  settings: { ar: "إعدادات الشحن", en: "Shipping settings" },
  companies: { ar: "شركات الشحن", en: "Shipping companies" },
};
const addresses = { settings: shippingPage, companies: companiesPage };

/** `store` empty: there is no store yet to go to the other page with. */
export function ShippingHead({ lang, page, store = "", text }: { lang: Locale; page: ShippingPage; store?: string; text?: string }) {
  return (
    <div className={css.head}>
      <div><h1>{shippingTitles[page][lang]}</h1>{text && <p>{text}</p>}</div>
      {store && (
        <nav className={css.tabs} aria-label={lang === "ar" ? "صفحات الشحن" : "Shipping pages"}>
          <ul>{(["settings", "companies"] as const).map(name => <li key={name}><a href={addresses[name](store)} aria-current={name === page ? "page" : undefined}>{shippingTitles[name][lang]}</a></li>)}</ul>
        </nav>
      )}
    </div>
  );
}

export function ShippingNotice({ lang, page, kind }: { lang: Locale; page: ShippingPage; kind: "closed" | "denied" | "failed" }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.page}>
      <ShippingHead lang={lang} page={page} />
      <div className={css.card + " " + css.say}>
        <p role={kind === "failed" ? "alert" : undefined}>{kind === "failed" ? t("تعذّر تحميل إعدادات الشحن الآن.", "The shipping settings could not be loaded just now.")
          : kind === "denied" ? t("ليس لديك إذن لرؤية الشحن في هذا المتجر. اطلبه من مالك المتجر.", "You do not have permission to see the shipping of this store. Ask its owner.")
            : t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet.")}</p>
        {kind === "failed" ? <a href="">{t("حاول مرة أخرى", "Try again")}</a> : <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** For a person with several stores. */
export function ShippingStores({ lang, page, stores }: { lang: Locale; page: ShippingPage; stores: { id: string; name: Text }[] }) {
  return (
    <div className={css.page}>
      <ShippingHead lang={lang} page={page} text={lang === "ar" ? "اختر المتجر" : "Choose the store"} />
      <ul className={css.stores}>{stores.map(({ id, name }) => <li key={id}><a href={addresses[page](id)}><bdi>{name[lang]}</bdi></a></li>)}</ul>
    </div>
  );
}
