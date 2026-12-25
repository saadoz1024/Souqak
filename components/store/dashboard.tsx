"use client";
import { useEffect, useState } from "react";
import type { Locale, Product } from "../../lib/catalog";
import { signOut } from "../../lib/sign-in";
import { dropOldUnsaved } from "../../lib/site-unsaved";
import type { Basket } from "../../lib/server/shopper-basket";
import type { Visitor } from "../../lib/visitor";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import { StoreHeader } from "./header";
import { pieces, storedLines } from "../../lib/shop-basket";
import { Notice } from "./products";
import { useShopBasket } from "./shop-basket";
import css from "./dashboard.module.css";

export type HeaderData = {
  /** The whole public list, or null when it could not be read. */
  products: Product[] | null;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account this page was drawn for, null for a guest. */
  owner: string | null;
  /** The basket of the account, null for a guest. */
  first: Basket | null;
  here: string;
};

/** The vendor's menu. A place without an address has no real page yet. */
const places: { key: string; icon: MenuIconName; on?: MenuIconName; ar: string; en: string; href?: string }[] = [
  { key: "home", icon: "home", on: "homeOn", ar: "الرئيسية", en: "Home", href: "/vendor/start" },
  { key: "site", icon: "web", ar: "موقعي", en: "My website", href: "/vendor/site" },
  { key: "orders", icon: "box", ar: "الطلبات", en: "Orders" },
  { key: "products", icon: "bag", on: "bagOn", ar: "المنتجات", en: "Products", href: "/vendor/products" },
  { key: "suppliers", icon: "users", ar: "الموردين", en: "Suppliers" },
  { key: "investment", icon: "invest", ar: "الاستثمار", en: "Investment" },
  { key: "factories", icon: "factory", ar: "المصانع", en: "Factories" },
  { key: "services", icon: "services", ar: "الخدمات", en: "Services" },
  { key: "digital", icon: "box", ar: "المنتجات الرقمية", en: "Digital products" },
  { key: "categories", icon: "shapes", ar: "الفئات والسمات", en: "Categories and attributes" },
  { key: "customers", icon: "users", ar: "العملاء", en: "Customers" },
  { key: "staff", icon: "users", ar: "الموظفين واليوزرات", en: "Staff and users", href: "/vendor/staff" },
  { key: "wallet", icon: "wallet", ar: "المحفظة", en: "Wallet" },
  { key: "buy", icon: "buy", ar: "شراء من متاجر اخرى", en: "Buy from other stores" },
  { key: "settings", icon: "gear", ar: "إعدادات المتجر", en: "Store settings" },
];

/** The approved frame of the dashboard pages: the shop header, the side menu and the page beside it. */
export function Dashboard({ lang, current, header, locked = false, phoneMenu = false, children }: {
  lang: Locale; current: string; header: HeaderData; children: React.ReactNode;
  /** Souqak has not approved the vendor yet. Every place but Home belongs to a store, and there is none. */
  locked?: boolean;
  /** Below 1100 a button opens the same menu. Without it the menu is not there on a phone. */
  phoneMenu?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // The header asks each time the person comes back to this tab.
  const [other, setOther] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  // Unsaved website work that nobody came back for.
  useEffect(() => dropOldUnsaved(), []);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    if (await signOut()) return window.location.assign("/sign-in");
    setBusy(false);
    setFailed(true);
  }

  return (
    <>
      {header.products ? <HeaderWithBasket lang={lang} {...header} products={header.products} others={setOther} />
        : <StoreHeader lang={lang} categories={header.categories} basket={header.first && pieces(storedLines(header.first, lang))} visitor={header.visitor} here={header.here} />}
      <div className={css.body}>
        <nav className={phoneMenu ? css.side + " " + css.phone : css.side} data-open={open || undefined} aria-labelledby="side-title">
          {phoneMenu && <button type="button" className={css.toggle} aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(!open)}>
            <MenuIcon name="list" /><span>{t("قائمة المتجر", "Store menu")}</span><MenuIcon name="down" />
          </button>}
          <div className={css.title}><p id="side-title">{t("لوحة التحكم", "Dashboard")}</p>
            <p className={css.soon}>{locked ? t("تُفتح بعد أن توافق سوقك على مستنداتك", "Opens after Souqak approves your documents") : t("الصفحات الأخرى غير متاحة بعد", "The other pages are not available yet")}</p></div>
          <div className={css.menu} id="side-menu">
            <ul>
              {places.map(({ key, icon, on, ar, en, href }) => {
                const now = key === current, shut = locked && key !== "home";
                const inside = <><MenuIcon name={now && on ? on : icon} /><span>{t(ar, en)}</span>{shut && <><span className="spoken">{t("مقفلة", "Locked")}</span><MenuIcon name="lock" size={16} className={css.lock} /></>}</>;
                return (
                  <li key={key}>
                    {href && !shut ? <a className={now ? css.place + " " + css.now : css.place} href={href} aria-current={now ? "page" : undefined}>{inside}</a>
                      : <span className={css.place + " " + (shut ? css.shut : css.later)}>{inside}</span>}
                  </li>
                );
              })}
            </ul>
            {header.visitor === "in" && (
              <div className={css.end}>
                <p role="alert">{failed && t("تعذّر تسجيل الخروج. حاول مرة أخرى.", "Logging out did not work. Try again.")}</p>
                <button type="button" className={css.leave} aria-disabled={busy || undefined} onClick={leave}>
                  <MenuIcon name="leave" width={1.3} /><span>{t("تسجيل الخروج", "Log out")}</span>
                </button>
              </div>
            )}
          </div>
        </nav>
        <main className={css.content}>{other ? <Notice lang={lang} kind="other" title={places.find(({ key }) => key === current)} /> : children}</main>
      </div>
    </>
  );
}

function HeaderWithBasket({ products, owner, first, others, ...rest }: Omit<HeaderData, "products"> & { lang: Locale; products: Product[]; others: (signedIn: boolean) => void }) {
  const { count, loaded, refused } = useShopBasket({ lang: rest.lang, products, visitor: rest.visitor, owner, first });
  useEffect(() => others(refused === "other_account"), [refused]);
  return <StoreHeader {...rest} basket={loaded ? count : null} />;
}
