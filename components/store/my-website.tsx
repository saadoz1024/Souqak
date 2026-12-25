import type { Locale, Text } from "../../lib/catalog";
import type { Draft } from "../../lib/site-editor";
import css from "./my-website.module.css";

const at = (value: string, lang: Locale) => new Date(value).toLocaleString(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

/** "My website" in the dashboard: how the website stands, and the way into the editor. */
export function MyWebsite({ lang, store, name, draft, open, mayEdit }: { lang: Locale; store: string; name: Text; draft: Draft; open: boolean; mayEdit: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.page}>
      <div className={css.head}><div><h1>{t("موقعي", "My website")}</h1><p><bdi>{name[lang]}</bdi></p></div></div>
      <section className={css.card}>
        <h2>{draft.data ? t("الصفحة الرئيسية", "Home page") : t("ابنِ موقع متجرك", "Build your store's website")}</h2>
        <p>{draft.data ? t("غيّر النصوص والألوان والأقسام وترتيبها.", "Change the words, the colours, the sections and their order.")
          : t("ابدأ من صفحة جاهزة ثم غيّر كل ما فيها. لا يراها أحد قبل أن تنشرها.", "Start from a ready page, then change everything in it. Nobody sees it before you publish it.")}</p>
        <dl>
          <div><dt>{t("للمتسوقين", "For shoppers")}</dt><dd className={draft.live && open ? css.on : css.off}>{!draft.live ? t("غير منشور", "Not published") : open ? t("منشور", "Published") : t("منشور، ولا يظهر بعد", "Published, not visible yet")}</dd></div>
          {draft.savedAt && <div><dt>{t("آخر حفظ", "Last saved")}</dt><dd><bdi>{at(draft.savedAt, lang)}</bdi></dd></div>}
        </dl>
        {draft.live && !open && <p>{t("متجرك غير مفتوح الآن. سيرى المتسوقون الموقع عندما يُفتح.", "Your store is not open now. Shoppers see the website once it opens.")}</p>}
        <a className={css.main} href={"/vendor/site/edit?store=" + store}>{!mayEdit ? t("شاهد الموقع", "Look at the website") : draft.data ? t("عدّل الموقع", "Edit the website") : t("ابدأ الآن", "Start now")}</a>
      </section>
    </div>
  );
}

/** Every reason why there is nothing to show, and the choice between several stores. */
export function SiteNotice({ lang, kind, stores = [], to = "/vendor/site" }: { lang: Locale; kind: "closed" | "failed" | "denied" | "unapproved" | "choose"; stores?: { id: string; name: Text }[]; to?: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const words = {
    closed: t("لوحة التحكم غير متاحة هنا بعد.", "The dashboard is not available here yet."),
    failed: t("تعذّر تحميل موقعك الآن.", "Your website could not be loaded just now."),
    denied: t("ليست لديك صلاحية لرؤية موقع هذا المتجر. اطلبها من مالك المتجر.", "You do not have the right to see this store's website. Ask the store's owner for it."),
    unapproved: t("تبني موقعك بعد أن توافق سوقك على مستندات متجرك.", "You build your website after Souqak has approved your store's documents."),
    choose: t("اختر المتجر", "Choose the store"),
  }[kind];
  return (
    <div className={css.page}>
      <div className={css.head}><div><h1>{t("موقعي", "My website")}</h1></div></div>
      <div className={css.card}>
        <p role={kind === "failed" ? "alert" : undefined}>{words}</p>
        {kind === "choose" ? <ul>{stores.map(({ id, name }) => <li key={id}><a href={`${to}?store=${id}`}><bdi>{name[lang]}</bdi></a></li>)}</ul>
          : kind === "failed" ? <a href="">{t("حاول مرة أخرى", "Try again")}</a> : kind === "unapproved" ? <a className={css.main} href="/vendor/start">{t("شاهد خطوتك التالية", "See your next step")}</a> : <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>}
      </div>
    </div>
  );
}
