"use client";
import { useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { Problem } from "../../lib/my-account";
import { signOut } from "../../lib/sign-in";
import type { Visitor } from "../../lib/visitor";
import { StoreHeader } from "./header";
import css from "./account-frame.module.css";

/** What every account page gets from the server, see lib/account-page.ts. */
export type AccountPage = {
  lang: Locale;
  categories: { slug: string; ar: string; en: string }[];
  visitor: Visitor;
  /** The account that the page was drawn for. Null when nobody could check the session. */
  owner: string | null;
  /** The pieces in the basket. Null when it could not be read. */
  count: number | null;
  /** The person's orders, for the side list. Null when they could not be read. */
  orders: number | null;
};

/** Why nothing of the person is on the page. */
export type Gone = "closed" | "signed_out" | "other_account" | "denied" | "unavailable";
/** The refusals after which everything private leaves the page. */
export const goneBy = (problem: Problem): Gone | null =>
  problem === "signed_out" || problem === "other_account" || problem === "denied" ? problem : null;

const items = [
  { name: "account", href: "/account", ar: "حسابي", en: "My account" },
  { name: "orders", href: "/account/orders", ar: "طلباتي", en: "My orders" },
  { name: "payment", href: "/account/payment", ar: "طريقة الدفع", en: "Payment method" },
  { name: "address", href: "/account/addresses", ar: "عنواني", en: "My address" },
] as const;
export type AccountItem = typeof items[number]["name"];

/** The frame of W045, W046, W049 and W050. "Help and support" has no page yet, so it is left out. */
export function AccountFrame({ lang, categories, visitor, owner, count, orders, here, current, title, intro, gone, children }: AccountPage & {
  /** This page's own address. */
  here: string;
  current: AccountItem;
  title: string;
  intro: string;
  /** Set: the page has nothing private any more, and says why. */
  gone: Gone | null;
  children: React.ReactNode;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const working = useRef(false);
  const why = gone ?? (visitor === "closed" ? "closed" : owner === null ? "unavailable" : null);

  async function leave() {
    if (working.current) return;
    working.current = true;
    setState("busy");
    // Everything on this page is the person's own, so it goes too.
    if (await signOut()) return location.assign("/");
    working.current = false;
    setState("failed");
  }

  return (
    <>
      <StoreHeader lang={lang} categories={categories} basket={why ? null : count} visitor={visitor} here={here} />
      <main className={css.page}>
        <nav className={css.crumbs} aria-label={t("مسار الصفحة", "Breadcrumb")}>
          <a href="/">{t("الرئيسية", "Home")}</a>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 4 6 8l4 4" /></svg>
          <span aria-current="page">{t("الملف الشخصي", "Profile")}</span>
        </nav>
        {why ? <AccountGone lang={lang} why={why} here={here} /> : (
          <div className={css.layout}>
            <nav className={css.side} aria-labelledby="account-title">
              <h2 className={css.title} id="account-title">{t("الملف الشخصي", "Profile")}</h2>
              <ul className={css.list}>
                {items.map(({ name, href, ar, en }) => (
                  <li key={name}>
                    <a className={css.item} href={href} aria-current={name === current ? "page" : undefined}>
                      <SideIcon name={name} />
                      <span>{t(ar, en)}</span>
                      {name === "orders" && !!orders && <span className={css.count}><bdi>{orders > 99 ? "99+" : orders}</bdi><span className="spoken">{t("طلبات", "orders")}</span></span>}
                    </a>
                  </li>
                ))}
              </ul>
              <button type="button" className={css.item + " " + css.leave} aria-disabled={state === "busy" || undefined} onClick={leave}>
                <SideIcon name="leave" /><span>{state === "busy" ? t("جارٍ تسجيل الخروج…", "Signing out…") : t("تسجيل الخروج", "Sign out")}</span>
              </button>
              <p className={css.failed} role="alert">{state === "failed" && t("لم يتأكد تسجيل الخروج، وقد تكون ما زلت مسجّل الدخول. حاول مرة أخرى.", "Signing out could not be confirmed. You may still be signed in. Try again.")}</p>
            </nav>
            <section className={css.panel} aria-labelledby="panel-title">
              <header className={css.head}><h1 id="panel-title">{title}</h1><p>{intro}</p></header>
              {children}
            </section>
          </div>
        )}
      </main>
    </>
  );
}

/** What stands in the place of everything that is private. */
function AccountGone({ lang, why, here }: { lang: Locale; why: Gone; here: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const words: Record<Gone, string> = {
    closed: t("حسابات المتسوقين غير متاحة بعد.", "Shopper accounts are not available yet."),
    signed_out: t("انتهت جلستك. سجّل الدخول لترى حسابك.", "Your session has ended. Sign in to see your account."),
    other_account: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح، فأُزيلت معلوماتك من هذه الصفحة.", "Another account is signed in on this browser now, so your information has left this page."),
    denied: t("لا يُسمح لهذا الحساب بفتح هذه الصفحة.", "This account may not open this page."),
    unavailable: t("تعذّر فتح حسابك الآن. لم يتغيّر شيء.", "Your account could not be opened just now. Nothing has changed."),
  };
  return (
    <div className={css.gone} role="alert">
      <h1>{words[why]}</h1>
      <div>
        {why === "signed_out" && <a className={css.main} href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a>}
        {why === "other_account" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حمّل الصفحة من جديد", "Load the page again")}</button>}
        {why === "unavailable" && <button type="button" className={css.main} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button>}
        <a className={css.other} href="/">{t("العودة إلى الصفحة الرئيسية", "Back to home")}</a>
      </div>
    </div>
  );
}

/** The drawings of the approved pages. */
const icons = {
  account: "M10 9.2a3.2 3.2 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400zM3.600 17v-.8c0-2.600 2.600-4.300 6.400-4.300s6.400 1.700 6.400 4.300v.8z",
  orders: "M1.6 3.1h4.6M8.2 3.1h4.5v9M1.6 5.6h3M1.6 8.1h1.2M1.6 10.6v3.9q0 1.6 1.6 1.6h.7M1.6 12.1h11.1M7.1 16.1h5.8M12.7 5.6h2.5q1 0 1.5.9l1.7 3.1v4.9q0 1.6-1.6 1.6h-.7M18.2 11h-2.7V8.2h1.9M5.500 17.700a1.600 1.600 0 1 0 0-3.200 1.600 1.600 0 0 0 0 3.200zM14.500 17.700a1.600 1.600 0 1 0 0-3.200 1.600 1.600 0 0 0 0 3.200z",
  payment: "M5 4h10a2.500 2.500 0 0 1 2.500 2.500v7A2.500 2.500 0 0 1 15 16H5a2.500 2.500 0 0 1-2.500-2.500v-7A2.500 2.500 0 0 1 5 4zM2.500 7.600h15M5.600 11.200h2.900",
  address: "M10 8.300a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10 8.300v3.900M5 11.200c-1.800.7-2.900 1.800-2.900 3 0 1.900 3.500 3.400 7.900 3.400s7.900-1.500 7.900-3.400c0-1.200-1.100-2.300-2.900-3M7.200 14.200c1.500 1.100 4.200 1.100 5.700 0",
  leave: "M5 6.5V5a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 17 5v10a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 5 15v-1.5M2 10h10M9 7l3 3-3 3",
};
const SideIcon = ({ name }: { name: keyof typeof icons }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={name === "leave" ? 1.6 : 1.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
);
