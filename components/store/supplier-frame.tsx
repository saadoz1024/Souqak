"use client";
import { Bell, ChevronDown, Globe, MessageCircle, ReceiptText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import { signOut } from "../../lib/sign-in";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import frame from "./dashboard.module.css";
import shared from "./products.module.css";

type Place = { key: string; icon: MenuIconName | typeof MessageCircle; ar: string; en: string; href?: string };
/** As drawn in S010. A place without an address has no real page yet. */
const places: Place[] = [
  { key: "home", icon: "home", ar: "الرئيسية", en: "Home", href: "/supplier/home" },
  { key: "orders", icon: "box", ar: "الطلبات", en: "Orders", href: "/supplier/orders" },
  { key: "products", icon: "bag", ar: "المنتجات", en: "Products", href: "/supplier/products" },
  { key: "quotes", icon: ReceiptText, ar: "عروض الأسعار", en: "Quotes", href: "/supplier/quotes" },
  { key: "notifications", icon: Bell, ar: "التنبيهات", en: "Alerts", href: "/supplier/notifications" },
  { key: "messages", icon: MessageCircle, ar: "الرسائل", en: "Messages", href: "/supplier/messages" },
  { key: "wallet", icon: "wallet", ar: "المحفظة", en: "Wallet" },
  { key: "factories", icon: "factory", ar: "المصانع", en: "Factories", href: "/supplier/factories" },
  { key: "categories", icon: "shapes", ar: "الفئات والسمات", en: "Categories and attributes" },
  { key: "customers", icon: "users", ar: "العملاء", en: "Customers" },
  { key: "settings", icon: "gear", ar: "إعدادات المتجر", en: "Store settings", href: "/supplier/settings" },
];

/** `store` keeps the menu in the same store, for a person with several. The dashboard has no store of its own. */
export function SupplierFrame({ lang, current, signedIn, store, children }: {
  lang: Locale; current: string; signedIn: boolean; store?: string; children: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const next = lang === "ar" ? "en" : "ar";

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
      <header className="main-bar">
        <a className="logo" href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}><img src="/design/logo.svg" alt="" /></a>
        {/* Read again and not loaded again: what stands in a form stays. */}
        <button type="button" className="language" lang={next} onClick={() => {
          document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
          router.refresh();
        }}><Globe size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("English", "العربية")}</span><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></button>
      </header>
      <div className={frame.body}>
        <nav className={frame.side + " " + frame.phone} data-open={open || undefined} aria-labelledby="side-title">
          <button type="button" className={frame.toggle} aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(!open)}>
            <MenuIcon name="list" /><span>{t("قائمة المورد", "Supplier menu")}</span><MenuIcon name="down" />
          </button>
          <div className={frame.title}><p id="side-title">{t("لوحة التحكم", "Dashboard")}</p>
            <p className={frame.soon}>{t("الصفحات الأخرى غير متاحة بعد", "The other pages are not available yet")}</p></div>
          <div className={frame.menu} id="side-menu">
            <ul>
              {places.map(({ key, icon: Icon, ar, en, href }) => {
                const now = key === current;
                const inside = <>{typeof Icon === "string" ? <MenuIcon name={Icon} /> : <Icon size={20} strokeWidth={1.25} aria-hidden="true" />}<span>{t(ar, en)}</span></>;
                return (
                  <li key={key}>
                    {href ? <a className={now ? frame.place + " " + frame.now : frame.place} href={href + (store && key !== "home" ? "?store=" + store : "")} aria-current={now ? "page" : undefined}>{inside}</a>
                      : <span className={frame.place + " " + frame.later}>{inside}</span>}
                  </li>
                );
              })}
            </ul>
            {signedIn && (
              <div className={frame.end}>
                <p role="alert">{failed && t("تعذّر تسجيل الخروج. حاول مرة أخرى.", "Logging out did not work. Try again.")}</p>
                <button type="button" className={frame.leave} aria-disabled={busy || undefined} onClick={leave}>
                  <MenuIcon name="leave" width={1.3} /><span>{t("تسجيل الخروج", "Log out")}</span>
                </button>
              </div>
            )}
          </div>
        </nav>
        <main className={frame.content}>{children}</main>
      </div>
    </>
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
