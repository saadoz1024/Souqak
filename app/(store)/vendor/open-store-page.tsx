// Only until the shared `open-page.tsx` of the five screens is here (commit 08fba025). It has the same names and answers:
// change the import of the three pages that use this file, take StaffNotice in place of VendorNotice, and delete it.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../components/store/dashboard";
import type { Locale } from "../../../lib/catalog";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { app, type Business, type Member } from "../../../lib/server/request";
import { shopVisitor } from "../../../lib/visitor";
import css from "../../../components/store/products.module.css";

export type Words = { ar: string; en: string };
export const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

/** In place of a vendor page that cannot be shown, or not yet. */
export function VendorNotice({ lang, kind, title }: { lang: Locale; kind: "closed" | "denied" | "failed" | "loading"; title: Words }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.page}>
      <div className={css.head}><h1>{title[lang]}</h1></div>
      <div className={css.notice} aria-busy={kind === "loading" || undefined}>
        <p role={kind === "failed" ? "alert" : kind === "loading" ? "status" : undefined}>{kind === "loading" ? t("جارٍ التحميل…", "Loading…")
          : kind === "failed" ? t("تعذّر تحميل هذه الصفحة الآن.", "This page could not be loaded just now.")
            : kind === "denied" ? t("ليست لديك صلاحية لرؤية هذه الصفحة. اطلبها من مالك المتجر.", "You do not have the right to see this page. Ask the store's owner for it.")
              : t("هذه الصفحة غير متاحة بعد.", "This page is not available yet.")}</p>
        {kind === "failed" ? <a href="">{t("حاول مرة أخرى", "Try again")}</a> : kind !== "loading" && <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}

/** The frame with nothing in it that needs an answer, while the page is on its way. */
export const waitingPage = (lang: Locale, current: string, title: Words, here: string) => (
  <Dashboard lang={lang} current={current} phoneMenu header={{ products: null, categories: [], visitor: "closed", owner: null, first: null, here }}>
    <VendorNotice lang={lang} kind="loading" title={title} />
  </Dashboard>
);

/** `path`: the page without a store. `here`: with everything chosen. */
export async function openVendorPage({ current, title, path, here, asked }: {
  current: string; title: Words; path: string; here: string; asked: string;
}): Promise<{ page: React.ReactNode } | { page?: undefined; lang: Locale; member: Member; business: Business; frame: (content: React.ReactNode) => Promise<React.ReactNode> }> {
  const [lang, sent] = [await locale(), await headers()];
  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current={current} phoneMenu
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>{content}</Dashboard>
    );
  };
  const notice = async (visitor: HeaderData["visitor"], kind: "closed" | "denied" | "failed") => ({ page: await frame(visitor, <VendorNotice lang={lang} kind={kind} title={title} />) });

  let running, businesses;
  try {
    running = await app();
    businesses = await running?.who.businesses(sent);
  } catch {
    return notice("out", "failed");
  }
  if (!running) return notice("closed", "closed");
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  // A person of a supplier or a factory has no vendor pages.
  const mine = businesses.filter(({ permissions }) => permissions.some(name => name.startsWith("vendor.")));
  if (!asked && mine.length === 1) redirect(path + "?store=" + mine[0]!.id);
  if (!asked && mine.length) return { page: await frame("in", (
    <div className={css.page}>
      <div className={css.head}><div><h1>{title[lang]}</h1><p>{lang === "ar" ? "اختر المتجر" : "Choose the store"}</p></div></div>
      <ul className={css.stores}>
        {mine.map(({ id, name }) => <li key={id}><a href={path + "?store=" + id}><bdi>{name[lang]}</bdi></a></li>)}
      </ul>
    </div>
  )) };
  const business = mine.find(({ id }) => id === asked);
  if (!business) return notice("in", "denied");
  const member = await running.who.member(sent, business.id).catch(() => null);
  return member ? { lang, member, business, frame: content => frame("in", content) } : notice("in", "failed");
}
