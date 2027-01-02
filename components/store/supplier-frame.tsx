"use client";
import { Bell, ChevronDown, Globe, MessageCircle, MessageCircleMore, ReceiptText, Search, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Locale, Product, Text } from "../../lib/catalog";
import { visibleLabels } from "../../lib/labels";
import { signOut } from "../../lib/sign-in";
import { MarketplaceCategory } from "../marketplace-category";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import frame from "./dashboard.module.css";
import shared from "./products.module.css";
import shell from "./supplier-frame.module.css";

type Place = { key: string; icon: MenuIconName | typeof MessageCircle; ar: string; en: string; href?: string };
const alertsPath = "/supplier/notifications";
const settingsPath = "/supplier/settings";
/** As drawn in S010. A place without an address has no real page yet. */
const places: Place[] = [
  { key: "home", icon: "home", ar: "الرئيسية", en: "Home", href: "/supplier/overview" },
  { key: "orders", icon: "box", ar: "الطلبات", en: "Orders", href: "/supplier/orders" },
  { key: "products", icon: "bag", ar: "المنتجات", en: "Products", href: "/supplier/products" },
  { key: "quotes", icon: ReceiptText, ar: "عروض الأسعار", en: "Quotes", href: "/supplier/quotes" },
  { key: "notifications", icon: Bell, ar: "التنبيهات", en: "Alerts", href: alertsPath },
  { key: "messages", icon: MessageCircle, ar: "الرسائل", en: "Messages", href: "/supplier/messages" },
  { key: "wallet", icon: "wallet", ar: "المحفظة", en: "Wallet" },
  { key: "factories", icon: "factory", ar: "المصانع", en: "Factories", href: "/supplier/factories" },
  { key: "categories", icon: "shapes", ar: "الفئات والسمات", en: "Categories and attributes" },
  { key: "customers", icon: "users", ar: "العملاء", en: "Customers" },
  { key: "settings", icon: "gear", ar: "إعدادات المتجر", en: "Store settings", href: settingsPath },
];

/** `store` keeps the menu in the same store, for a person with several. */
export function SupplierFrame({ lang, current, signedIn, store, catalogHeader = false, ordersTotal, children }: {
  lang: Locale; current: string; signedIn: boolean; store?: string; catalogHeader?: boolean; ordersTotal?: number; children: React.ReactNode;
}) {
  const router = useRouter();
  const [categories, setCategories] = useState<ReturnType<typeof visibleLabels>["categories"]>([]);
  const [category, setCategory] = useState("");
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const next = lang === "ar" ? "en" : "ar";
  const storeQuery = store ? "?store=" + store : "";
  const alertsInHeader = catalogHeader && signedIn && Boolean(store) && current !== "notifications";
  const ordersFrame = catalogHeader && current === "orders";
  const orderCount = ordersFrame ? ordersTotal?.toLocaleString("en-US") : undefined;
  const searchLabel = t("ابحث عن منتج أو علامة تجارية", "Search for a product or brand");

  useEffect(() => {
    if (!catalogHeader) return;
    const request = new AbortController();
    fetch("/api/catalog", { signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]) })
      .then(async response => {
        if (!response.ok) return;
        const { items }: { items: Product[] } = await response.json();
        if (!request.signal.aborted) setCategories(visibleLabels(items).categories);
      })
      .catch(() => {
        // A failed category lookup leaves all-category search available.
      });
    return () => request.abort();
  }, [catalogHeader]);

  function changeLanguage() {
    document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
    router.refresh();
  }

  // Refreshing the server content keeps the open draft and its input in place.
  const language = (
    <button type="button" className="language" lang={next} onClick={changeLanguage}>
      {catalogHeader && lang === "ar"
        ? <img src="/design/flag.svg" alt="" width={16} height={16} />
        : <Globe size={20} strokeWidth={1.5} aria-hidden="true" />}
      <span>{t(catalogHeader ? "EN" : "English", "العربية")}</span>
      <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
  const logo = (
    <a className={`logo ${shell.brand}`} href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}>
      <img src="/design/logo.svg" width={173} height={60} alt={t("سوقك", "Souqak")} />
    </a>
  );

  return (
    <>
      {catalogHeader ? (
        <header>
          <div className="top-bar">
            <nav className={`top-links ${shell.links}`} aria-label={t("روابط سوقك", "Souqak links")}>
              <a href="/?shop=1">{t("مول", "Mall")}</a>
              <a href="/about">{t("من نحن", "About us")}</a>
            </nav>
            {language}
          </div>
          <div className={`main-bar ${shell.catalogBar}`}>
            {logo}
            <form action="/search" role="search" className={`search ${shell.search}`} aria-label={searchLabel}>
              <div className={ordersFrame ? `${shell.category} ${shell.ordersCategory}` : shell.category}>
                <MarketplaceCategory lang={lang} categories={categories} value={category} onChange={setCategory} />
              </div>
              <div className="search-field">
                <button type="submit" className={shell.searchButton} aria-label={t("بحث", "Search")}>
                  <Search size={20} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <input type="search" name="q" dir="auto" aria-label={searchLabel} placeholder={searchLabel} required />
              </div>
            </form>
            {alertsInHeader && (
              <div className={shell.utilities}>
                <a href={alertsPath + storeQuery} className="action" aria-label={t("التنبيهات", "Alerts")}>
                  <img src="/design/bell.svg" alt="" width={24} height={24} />
                </a>
                <a href={settingsPath + storeQuery} className="action" aria-label={t("إعدادات المتجر", "Store settings")}>
                  <span className={shell.storeIcon}><Store size={16} aria-hidden="true" /></span>
                </a>
              </div>
            )}
          </div>
        </header>
      ) : <header className="main-bar">{logo}{language}</header>}
      <div className={catalogHeader ? `${frame.body} ${shell.body}` : frame.body}>
        <SupplierNavigation {...{ lang, current, signedIn, store, catalogHeader, alertsInHeader, orderCount }} />
        <main className={frame.content}>{children}</main>
      </div>
    </>
  );
}

export function SupplierNavigation({ lang, current, signedIn, store, catalogHeader, alertsInHeader, orderCount, localMessages = false }: {
  lang: Locale; current: string; signedIn: boolean; store?: string; catalogHeader: boolean;
  alertsInHeader?: boolean; orderCount?: string; localMessages?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const storeQuery = store ? "?store=" + store : "";
  const ordersFrame = catalogHeader && current === "orders";

  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    if (await signOut()) return window.location.assign("/sign-in");
    setBusy(false);
    setFailed(true);
  }

  return (
    <nav className={frame.side + " " + frame.phone} data-open={open || undefined} aria-labelledby="side-title">
      <button type="button" className={frame.toggle} aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(!open)}>
        <MenuIcon name="list" /><span>{t("قائمة المورد", "Supplier menu")}</span><MenuIcon name="down" />
      </button>
      <div className={frame.title}><p id="side-title">{t("لوحة التحكم", "Dashboard")}</p>
        {!localMessages && <p className={catalogHeader ? "spoken" : frame.soon}>{t("الصفحات الأخرى غير متاحة بعد", "The other pages are not available yet")}</p>}</div>
      <div className={frame.menu} id="side-menu">
        <ul>
          {places.map(({ key, icon, ar, en, href }) => {
            if (key === "notifications" && (alertsInHeader || localMessages)) return null;
            const now = key === current;
            const count = key === "orders" ? orderCount : undefined;
            const Icon = catalogHeader && key === "messages" ? MessageCircleMore : icon;
            const inside = <>{typeof Icon === "string" ? <MenuIcon name={Icon} /> : <Icon size={20} strokeWidth={1.25} aria-hidden="true" />}<span>{t(ar, en)}</span></>;
            const homeAccent = catalogHeader && current === "factories" && key === "home";
            const linkClass = `${frame.place}${now ? " " + frame.now : homeAccent ? " " + shell.homeAccent : ""}`;
            return (
              <li key={key}>
                {href ? <a className={linkClass} href={localMessages && key === "messages" ? "/supplier/conversations?lang=" + lang : href + storeQuery} aria-current={now ? "page" : undefined}
                  aria-describedby={count === undefined ? undefined : "supplier-orders-total"}>
                  {inside}{count !== undefined && <bdi className={shell.ordersCount} aria-hidden="true">{count}</bdi>}
                </a>
                  : <span className={frame.place + " " + frame.later}>{inside}</span>}
                {count !== undefined && <span id="supplier-orders-total" hidden>{t("إجمالي الطلبات", "Total orders")}: {count}</span>}
              </li>
            );
          })}
        </ul>
        {signedIn && (
          <div className={ordersFrame ? `${frame.end} ${shell.ordersEnd}` : frame.end}>
            <p role="alert">{failed && t("تعذّر تسجيل الخروج. حاول مرة أخرى.", "Logging out did not work. Try again.")}</p>
            <button type="button" className={frame.leave} aria-disabled={busy || undefined} onClick={leave}>
              <MenuIcon name="leave" width={1.3} /><span>{t("تسجيل الخروج", "Log out")}</span>
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}

export type NoticeKind = "closed" | "denied" | "failed" | "other" | "loading";

/** In place of a page that cannot be shown. */
export function SupplierNotice({ lang, kind, title }: { lang: Locale; kind: NoticeKind; title: Text }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const words: Record<NoticeKind, string> = {
    closed: t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet."),
    denied: t("ليست لديك صلاحية لفتح هذه الصفحة. اطلبها من مالك متجر المورد.", "You do not have the right to open this page. Ask the owner of the supplier's store for it."),
    failed: t("تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now."),
    other: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."),
    loading: t("جارٍ التحميل…", "Loading…"),
  };
  const again = kind === "failed" || kind === "other";
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{title[lang]}</h1></div>
      <div className={shared.notice} aria-busy={kind === "loading" || undefined}>
        <p role={again ? "alert" : kind === "loading" ? "status" : undefined}>{words[kind]}</p>
        {again ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{t("حمّل الصفحة من جديد", "Load the page again")}</a>
          : kind !== "loading" && <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** For a person with several supplier stores. `href` is the page that opens. */
export function SupplierChoice({ lang, title, href, stores }: { lang: Locale; title: Text; href: string; stores: { id: string; name: Text }[] }) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{title[lang]}</h1><p>{lang === "ar" ? "اختر المتجر" : "Choose the store"}</p></div></div>
      <ul className={shared.stores}>{stores.map(({ id, name }) => <li key={id}><a href={href + "?store=" + id}><bdi>{name[lang]}</bdi></a></li>)}</ul>
    </div>
  );
}
