"use client";
import { useRouter } from "next/navigation";
import type { Locale } from "../../lib/catalog";
import type { Visitor } from "../../lib/visitor";
import { AccountButton } from "./account";
import { hold } from "./question";

type Label = { slug: string; ar: string; en: string };

/** The approved shop header. `basket` is the number of items in it, null while nobody knows it, `here` this page's address. */
export function StoreHeader({ lang, categories, category = "", query = "", basket, visitor, here }: {
  lang: Locale;
  categories: Label[];
  category?: string;
  query?: string;
  basket: number | null;
  visitor: Visitor;
  here: string;
}) {
  const router = useRouter();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const chosen = categories.find(({ slug }) => slug === category);
  const next = lang === "ar" ? "en" : "ar";
  function changeLanguage() {
    document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
    router.refresh();
  }
  return (
    <header className="store-header">
      <div className="top-bar">
        <nav className="top-links" aria-label={t("روابط المتجر", "Store links")}>
          {/* Membership, contact and discount codes have no page yet. */}
          <a href="/">{t("مول", "Mall")}</a>
          <span>{t("عضويتنا", "Membership")}</span>
          <a href="/about">{t("من نحن", "About us")}</a>
          <span>{t("اتصل بنا", "Contact us")}</span>
          <span>{t("أكواد خصم", "Discount codes")}</span>
        </nav>
        <button type="button" className="language" lang={next} onClick={changeLanguage}
          aria-label={next === "en" ? "EN English" : "العربية"}>
          {next === "en" && (
            <svg className="flag" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#0052b4" /><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#f0f0f0" strokeWidth="2.6" /><path d="m2.3 2.3 11.4 11.4m0-11.4L2.3 13.7" stroke="#d80027" strokeWidth=".9" /><path d="M8 0v16M0 8h16" stroke="#f0f0f0" strokeWidth="4.6" /><path d="M8 0v16M0 8h16" stroke="#d80027" strokeWidth="2.6" /></svg>
          )}
          <span>{next === "en" ? "EN" : "العربية"}</span>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
        </button>
      </div>
      <div className="main-bar">
        <a className="logo" href="/" aria-label={t("سوقك", "Souqak")}><img src="/design/logo.svg" alt="" /></a>
        <form className="search" role="search" action="/search" key={`${query} ${category}`}>
          <label className="category">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
            <span aria-hidden="true">{chosen?.[lang] ?? t("جميع الفئات", "All categories")}</span>
            <select name="category" aria-label={t("الفئة", "Category")} defaultValue={chosen?.slug ?? ""}
              onChange={event => { hold(); event.currentTarget.form?.requestSubmit(); }}>
              <option value="">{t("جميع الفئات", "All categories")}</option>
              {categories.map(item => <option key={item.slug} value={item.slug}>{item[lang]}</option>)}
            </select>
          </label>
          <div className="search-field">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11.5" cy="11.5" r="9" /><path d="m18 18 4 4" /></svg>
            <input type="search" name="q" defaultValue={query} enterKeyHint="search"
              aria-label={t("البحث", "Search")} placeholder={t("ابحث عن منتج أو علامة تجارية هنا", "Search for a product or brand")} />
          </div>
        </form>
        <div className="actions">
          <a className="action" href="/basket" aria-label={basket === null ? t("السلة", "Cart") : t("السلة، ", "Cart, ") + basket}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M2.2 1.9h.9q1.8 0 2 2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><path d="M4.9 3.3h14.5q1.7 0 1.6 1.7l-.1 1.7h-16z" /><rect x="4" y="8.5" width="17" height="8.2" rx="2.3" /><circle cx="8.2" cy="20.5" r="1.75" /><circle cx="16.2" cy="20.5" r="1.75" /></svg>
            {basket !== null && <span className="badge" aria-hidden="true">{basket}</span>}
          </a>
          {/* Notifications wait for piece 13. */}
          <button type="button" className="action" disabled aria-label={t("الإشعارات غير متاحة بعد", "Notifications are not available yet")}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M12 1.8a6 6 0 0 0-6 6v2.8q0 1-.5 1.9l-1.1 1.8c-.8 1.3-.2 2.7 1.2 3.1 4.2 1.4 8.6 1.4 12.8 0 1.4-.4 2-1.8 1.2-3.1l-1.1-1.8q-.5-.9-.5-1.9V7.8a6 6 0 0 0-6-6zM9.2 19.9h5.6q-.9 1.9-2.8 1.9t-2.8-1.9z" /></svg>
          </button>
          <AccountButton lang={lang} visitor={visitor} here={here} />
        </div>
      </div>
    </header>
  );
}
