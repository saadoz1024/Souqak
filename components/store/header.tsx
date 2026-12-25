"use client";
import type { Locale } from "../../lib/catalog";
import type { Visitor } from "../../lib/visitor";
import { AccountButton } from "./account";
import { BasketWindow } from "./basket-window";
import { CategoriesMenu } from "./categories-menu";
import { LanguageList } from "./language-list";
import { NotificationsWindow } from "./notifications-window";
import { SearchField } from "./search-panel";

type Label = { slug: string; ar: string; en: string };

/** The approved shop header. `basket` is the number of items in it, null while nobody knows it, `here` this page's address. */
export function StoreHeader({ lang, categories, category = "", query = "", basket, visitor, owner, here }: {
  lang: Locale;
  categories: Label[];
  category?: string;
  query?: string;
  basket: number | null;
  visitor: Visitor;
  /** The account this page was drawn for. */
  owner?: string | null;
  here: string;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <header className="store-header">
      <div className="top-bar">
        <nav className="top-links" aria-label={t("روابط المتجر", "Store links")}>
          {/* Membership and discount codes have no page yet. */}
          <a href="/">{t("مول", "Mall")}</a>
          <span>{t("عضويتنا", "Membership")}</span>
          <a href="/about">{t("من نحن", "About us")}</a>
          <a href="/help#contact">{t("اتصل بنا", "Contact us")}</a>
          <span>{t("أكواد خصم", "Discount codes")}</span>
        </nav>
        <LanguageList lang={lang} />
      </div>
      <div className="main-bar">
        <a className="logo" href="/" aria-label={t("سوقك", "Souqak")}><img src="/design/logo.svg" alt="" /></a>
        <form className="search" role="search" action="/search" key={`${query} ${category}`}>
          <CategoriesMenu lang={lang} categories={categories} category={category} query={query} />
          <SearchField lang={lang} query={query} category={category} visitor={visitor} owner={owner} />
        </form>
        <div className="actions">
          <BasketWindow lang={lang} basket={basket} visitor={visitor} owner={owner} />
          <NotificationsWindow lang={lang} visitor={visitor} owner={owner} here={here} />
          <AccountButton lang={lang} visitor={visitor} owner={owner} here={here} />
        </div>
      </div>
    </header>
  );
}
