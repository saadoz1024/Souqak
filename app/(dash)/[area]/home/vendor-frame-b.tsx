import { Bell, ChevronDown, Search, ShoppingCart, Warehouse } from "lucide-react";
import type { ReactNode } from "react";
import "@fontsource-variable/readex-pro";
import { MenuIcon, type MenuIconName } from "../../../../components/store/dashboard-icons";
import type { Locale } from "../../../../lib/catalog";
import { FactoryProtected } from "./factory-protected-request";
import { VendorAccountMenu, VendorHeaderActions, VendorLanguage, VendorMenu, VendorReviewSkipLink, VendorSearchCategory, VendorSignOut } from "./vendor-frame-b-controls";
import { VendorReviewActive } from "./vendor-product-review-access";
import styles from "./vendor-frame-b.module.css";

const rows = [
  ["home", "home", "الرئيسية", "Home"],
  ["orders", "box", "الطلبات", "Orders"],
  ["products", "bag", "المنتجات", "Products"],
  ["suppliers", "users", "المورّدون", "Suppliers"],
  ["investment", "invest", "الاستثمار", "Investment"],
  ["factories", "factory", "المصانع", "Factories"],
  ["digital", "box", "المنتجات الرقمية", "Digital products"],
  ["categories", "shapes", "الفئات والسمات", "Categories and attributes"],
  ["customers", "users", "العملاء", "Customers"],
  ["wallet", "wallet", "المحفظة", "Wallet"],
  ["buy", "buy", "شراء من متاجر أخرى", "Buy from other stores"],
  ["settings", "gear", "إعدادات المتجر", "Store settings"],
  ["messages", "chat", "الرسائل", "Messages"],
  ["stock", null, "المخزون", "Stock"],
] as const satisfies readonly (readonly [string, MenuIconName | null, string, string])[];

type Destination = (typeof rows)[number][0] | "notifications";
export type VendorFrameLinks = Partial<Record<Destination, string>>;

export function VendorFrameB({ lang, title, current, links, counts, chooseStore, children, productReview = false }: {
  lang: Locale;
  title: string;
  current?: Destination;
  links?: VendorFrameLinks;
  counts?: { orders?: number; notices?: number };
  chooseStore?: string;
  productReview?: boolean;
  children: ReactNode;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const notice = t("الإشعارات", "Notifications");
  const skip = t("انتقل إلى المحتوى", "Skip to content");
  const search = t("ابحث عن منتج أو علامة تجارية", "Search for a product or brand");
  const unread = counts?.notices;
  const fresh = counts?.orders;
  return <div className={styles.shell} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
    <title>{title + " | " + t("سوقك", "Souqak")}</title>
    {productReview ? <VendorReviewSkipLink href="#vendor-frame-content">{skip}</VendorReviewSkipLink>
      : <a className="dash-skip" href="#vendor-frame-content">{skip}</a>}
    <header className={styles.header}>
      <div className={styles.utility}>
        <nav aria-label={t("السوق", "Marketplace")}>
          <a href="/">{t("مول", "Mall")}</a>
          <a href="/about">{t("من نحن", "About us")}</a>
        </nav>
        <VendorLanguage lang={lang} />
      </div>
      <div className={styles.mainBar}>
        <a id="vendor-frame-marketplace-home" className={styles.logo} href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}>
          <img src="/design/logo.svg" alt="" />
        </a>
        {productReview ? <div className={`${styles.search} ${styles.reviewSearch}`}>
          <span className={styles.searchCategory}>{t("جميع الفئات", "All categories")}<ChevronDown size={16} aria-hidden="true" /></span>
          <Search size={18} aria-hidden="true" />
          <span>{t("البحث غير متاح في المعاينة", "Search is unavailable in preview")}</span>
        </div> : <form className={styles.search} action="/search" role="search" aria-label={t("بحث السوق", "Marketplace search")}>
          <VendorSearchCategory lang={lang} />
          <button type="submit" aria-label={t("بحث", "Search")}><Search size={20} aria-hidden="true" /></button>
          <input name="q" type="search" dir="auto" aria-label={search} placeholder={search} />
        </form>}
        {links && <VendorReviewActive><FactoryProtected><VendorHeaderActions>
          <span className={styles.cart} aria-label={t("السلة غير متاحة هنا", "Cart unavailable here")} role="img">
            <ShoppingCart size={20} aria-hidden="true" />
          </span>
          {links.notifications && <a className={styles.action} id="vendor-frame-notifications" href={links.notifications}
            aria-current={current === "notifications" ? "page" : undefined}
            aria-label={unread === undefined ? notice : t(`الإشعارات، ${unread} غير مقروءة`, `Notifications, ${unread} unread`)}>
            <Bell size={20} fill="currentColor" aria-hidden="true" />
            {unread !== undefined && <bdi className={styles.bellCount} dir="ltr" aria-hidden="true">{unread > 99 ? "99+" : unread}</bdi>}
          </a>}
          <VendorAccountMenu lang={lang}>
            <ul className={styles.accountMenu} role="list">
              <li><a href="/dashboards">{t("لوحات التحكم", "Dashboards")}</a></li>
              {chooseStore && <li><a href={chooseStore}>{t("اختر متجرًا آخر", "Choose another store")}</a></li>}
            </ul>
          </VendorAccountMenu>
        </VendorHeaderActions></FactoryProtected></VendorReviewActive>}
      </div>
    </header>
    <div className={styles.body} data-rail={links ? "" : undefined}>
      {links && <VendorReviewActive><VendorMenu lang={lang}>
        <FactoryProtected>
          <ul className={styles.rows} role="list">
            {rows.map(([key, icon, ar, en]) => {
              const href = links[key];
              const active = Boolean(href) && key === current;
              const label = t(ar, en);
              const count = key === "orders" ? fresh : undefined;
              const inside = <>{icon ? <MenuIcon name={active && key === "home" ? "homeOn" : active && key === "products" ? "bagOn" : icon} />
                : <Warehouse size={20} strokeWidth={1.25} aria-hidden="true" />}
                <span>{label}</span>
                {href && count !== undefined && <bdi className={styles.orderCount} aria-hidden="true">{count}</bdi>}</>;
              return <li key={key}>{href
                ? <a className={styles.row} id={`vendor-frame-${key}`} href={href} aria-current={active ? "page" : undefined}
                    aria-label={count === undefined ? undefined : t(`الطلبات، ${count} جديدة`, `Orders, ${count} new`)}>{inside}</a>
                : <span className={styles.row} aria-describedby="vendor-frame-unavailable">{inside}</span>}</li>;
            })}
          </ul>
          <p className={styles.note} id="vendor-frame-unavailable">
            <span className={styles.noteDetails}>{t("غير متاحة هنا:", "Unavailable here:")}{" "}
              {rows.filter(([key]) => !links[key]).map(([, , ar, en]) => t(ar, en)).join(t("، ", ", "))}.</span>
            <span className={styles.noteBrief} aria-hidden="true">{t("بعض الصفحات غير متاحة هنا.", "Some pages are unavailable here.")}</span>
          </p>
          <VendorSignOut lang={lang} />
        </FactoryProtected>
      </VendorMenu></VendorReviewActive>}
      <main className={styles.content} id="vendor-frame-content" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}
