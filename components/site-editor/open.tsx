"use client";
// Opens the editor in the browser only: it measures the window, and nothing of it is needed for reading the page.
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { SitePage } from "../../lib/site-blocks";
import { startFrom, type Draft } from "../../lib/site-editor";
import { siteTemplates } from "../../lib/site-templates";
import { ShopContext, SiteView } from "../site/views";
import type { EditorProps } from "./editor";
import css from "./editor.module.css";

const words = (lang: Locale, ar: string, en: string) => lang === "ar" ? ar : en;
const Editor = dynamic(() => import("./editor"), { ssr: false, loading: () => <p className={css.loading} role="status">…</p> });

export function OpenEditor({ draft, ...props }: Omit<EditorProps, "draft"> & { draft: Draft }) {
  const { lang, owner, store, mayEdit } = props, t = (ar: string, en: string) => words(lang, ar, en);
  const [now, setNow] = useState(draft), [busy, setBusy] = useState(""), [trouble, setTrouble] = useState("");
  if (now.data) return <Editor {...props} draft={now as Draft & { data: SitePage }} />;

  async function choose(id: string) {
    if (busy) return;
    setBusy(id);
    setTrouble("");
    const answer = await startFrom(owner, store, now.revision, id);
    // A colleague, or this person in another tab, has just begun: open what is there.
    if (answer === "stale") return location.reload();
    setBusy("");
    if (typeof answer !== "string") return setNow({ ...answer, live: now.live, savedAt: new Date().toISOString() });
    setTrouble(answer === "denied" ? t("ليست لديك صلاحية لتعديل هذا الموقع.", "You do not have the right to change this website.")
      : answer === "signed_out" || answer === "other_account" ? t("تغيّر الحساب أو انتهت الجلسة. حمّل الصفحة من جديد.", "The account changed or the session ended. Load the page again.")
        : t("تعذّر البدء الآن. حاول مرة أخرى.", "Starting did not work just now. Try again."));
  }
  return (
    <main className={css.begin}>
      <a href={"/vendor/site?store=" + store}>{t("العودة إلى موقعي", "Back to My website")}</a>
      <h1>{t("ابدأ موقعك", "Start your website")}</h1>
      <p>{mayEdit ? t("اختر صفحة جاهزة ثم غيّر كل ما فيها. لا يراها أحد قبل أن تنشرها.", "Choose a ready page, then change everything in it. Nobody sees it before you publish it.")
        : t("لم يبدأ أحد هذا الموقع بعد.", "Nobody has started this website yet.")}</p>
      {trouble && <p role="alert" className={css.wrong}>{trouble}</p>}
      {mayEdit && <ul>{siteTemplates.map(({ id, name, about, data }) => <li key={id}>
        {/* The real page, small. It is only a picture here: the button says what it is. */}
        <div className={css.mini} aria-hidden="true" inert><ShopContext.Provider value={{ name: props.name, products: props.products.list, view: lang }}><SiteView page={data} /></ShopContext.Provider></div>
        <button type="button" aria-disabled={!!busy || undefined} onClick={() => void choose(id)}><b>{busy === id ? t("جارٍ الفتح", "Opening") : name[lang]}</b><span>{about[lang]}</span></button></li>)}</ul>}
    </main>
  );
}
