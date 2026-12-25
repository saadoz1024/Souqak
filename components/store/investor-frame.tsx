"use client";
import { GitCompareArrows, Layers, MessageCircle, Store } from "lucide-react";
import { useEffect, useState } from "react";
import type { Locale, Product, Text } from "../../lib/catalog";
import { pieces, storedLines } from "../../lib/shop-basket";
import { signOut } from "../../lib/sign-in";
import type { HeaderData } from "./dashboard";
import { MenuIcon, type MenuIconName } from "./dashboard-icons";
import { StoreHeader } from "./header";
import { useShopBasket } from "./shop-basket";
import frame from "./dashboard.module.css";
import shared from "./products.module.css";

// The frame of supplier-frame.tsx with the investor's own menu, for all pages under /investor. Like that one it goes once dashboard.tsx
// takes its places from outside.
type Place = { key: string; icon: MenuIconName | typeof MessageCircle; ar: string; en: string; href?: string };
/** A place without an address has no real page yet. The frames of I001 to I005 draw a vendor's menu with "Explore stores" in it. An
 * investor has no products, orders or customers, so those places are not here. */
const places: Place[] = [
  { key: "home", icon: "home", ar: "الرئيسية", en: "Home", href: "/investor/home" },
  { key: "stores", icon: Store, ar: "استكشف المتاجر", en: "Explore stores", href: "/investor/stores" },
  { key: "compare", icon: GitCompareArrows, ar: "مقارنة المتاجر", en: "Compare stores", href: "/investor/compare" },
  { key: "messages", icon: MessageCircle, ar: "الرسائل", en: "Messages", href: "/investor/conversations" },
  { key: "plan", icon: Layers, ar: "الباقة", en: "Plan", href: "/investor/plan" },
  { key: "settings", icon: "gear", ar: "الإعدادات", en: "Settings", href: "/investor/settings" },
];

/** `store` keeps the menu in the same store, for a person with several. */
export function InvestorFrame({ lang, current, header, store, children }: {
  lang: Locale; current: string; header: HeaderData; store?: string; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // The header asks each time the person comes back to this tab.
  const [other, setOther] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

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
      <div className={frame.body}>
        <nav className={frame.side + " " + frame.phone} data-open={open || undefined} aria-labelledby="side-title">
          <button type="button" className={frame.toggle} aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(!open)}>
            <MenuIcon name="list" /><span>{t("قائمة المستثمر", "Investor menu")}</span><MenuIcon name="down" />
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
                    {href ? <a className={now ? frame.place + " " + frame.now : frame.place} href={href + (store ? "?store=" + store : "")} aria-current={now ? "page" : undefined}>{inside}</a>
                      : <span className={frame.place + " " + frame.later}>{inside}</span>}
                  </li>
                );
              })}
            </ul>
            {header.visitor === "in" && (
              <div className={frame.end}>
                <p role="alert">{failed && t("تعذّر تسجيل الخروج. حاول مرة أخرى.", "Logging out did not work. Try again.")}</p>
                <button type="button" className={frame.leave} aria-disabled={busy || undefined} onClick={leave}>
                  <MenuIcon name="leave" width={1.3} /><span>{t("تسجيل الخروج", "Log out")}</span>
                </button>
              </div>
            )}
          </div>
        </nav>
        <main className={frame.content}>{other ? <InvestorNotice lang={lang} kind="other" title={places.find(({ key }) => key === current)!} /> : children}</main>
      </div>
    </>
  );
}

function HeaderWithBasket({ products, owner, first, others, ...rest }: Omit<HeaderData, "products"> & { lang: Locale; products: Product[]; others: (signedIn: boolean) => void }) {
  const { count, loaded, refused } = useShopBasket({ lang: rest.lang, products, visitor: rest.visitor, owner, first });
  useEffect(() => others(refused === "other_account"), [refused]);
  return <StoreHeader {...rest} basket={loaded ? count : null} />;
}

/** `figures`: Souqak has not opened the stores' figures to investors. `missing`: this store shows investors nothing (any more). */
export type NoticeKind = "closed" | "denied" | "failed" | "other" | "loading" | "figures" | "missing";

/** In place of a page that cannot be shown. */
export function InvestorNotice({ lang, kind, title }: { lang: Locale; kind: NoticeKind; title: Text }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const words: Record<NoticeKind, string> = {
    closed: t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet."),
    denied: t("ليست لديك صلاحية لفتح هذه الصفحة. اطلبها من مالك حساب المستثمر.", "You do not have the right to open this page. Ask the owner of the investor account for it."),
    failed: t("تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now."),
    other: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."),
    loading: t("جارٍ التحميل…", "Loading…"),
    figures: t("أرقام المتاجر غير متاحة للمستثمرين على سوقك بعد. عندما تُتاح، ستظهر هنا المتاجر التي وافقت على مشاركة أرقامها.",
      "Souqak has not opened stores' figures to investors yet. Once it does, the stores that agreed to share theirs appear here."),
    missing: t("هذا المتجر لا يشارك أرقامه مع المستثمرين.", "This store does not share its figures with investors."),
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

/** For a person with several investor accounts. `href` is the page that opens. */
export function InvestorChoice({ lang, title, href, stores }: { lang: Locale; title: Text; href: string; stores: { id: string; name: Text }[] }) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{title[lang]}</h1><p>{lang === "ar" ? "اختر الحساب" : "Choose the account"}</p></div></div>
      <ul className={shared.stores}>{stores.map(({ id, name }) => <li key={id}><a href={href + "?store=" + id}><bdi>{name[lang]}</bdi></a></li>)}</ul>
    </div>
  );
}
