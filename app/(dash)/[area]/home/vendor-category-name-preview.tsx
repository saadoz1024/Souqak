"use client";

import { useId, useRef, useState } from "react";
import Drawer from "../../../../components/dashboards/drawer";
import styles from "./vendor-taxonomy.module.css";

export function CategoryNamePreview({ lang }: { lang: "ar" | "en" }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [review, setReview] = useState(false);
  const reviewed = useRef<HTMLParagraphElement>(null);
  const nameId = useId();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const title = t("معاينة فئة جديدة", "Preview a new category");
  function close() {
    setOpen(false);
    setDraft("");
    setReview(false);
  }

  return <>
    <button type="button" className={styles.primary} aria-haspopup="dialog"
      onClick={event => {
        event.currentTarget.focus();
        setOpen(true);
      }}>{title}</button>
    {open && <Drawer lang={lang} title={title} onClose={close}
      centered={{ width: 480, height: 310, headerHeight: 68 }}>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (!draft.trim() || review) return;
        setReview(true);
        requestAnimationFrame(() => reviewed.current?.focus());
      }}>
        <p>{t("هذه معاينة فقط. لن يتم حفظ الفئة.", "Preview only. The category will not be saved.")}</p>
        {review
          ? <p ref={reviewed} tabIndex={-1}>{t("الاسم المقترح", "Proposed name")} <strong><bdi>{draft.trim()}</bdi></strong></p>
          : <label htmlFor={nameId}>{t("اسم الفئة", "Category name")}
            <input id={nameId} value={draft} onChange={event => setDraft(event.currentTarget.value)}
              maxLength={200} dir="auto" autoComplete="off" required />
          </label>}
        <div className={styles.actions}>
          <button type="button" onClick={close}>{t("إلغاء", "Cancel")}</button>
          {!review && <button type="submit" className={styles.primary} disabled={!draft.trim()}>{t("مراجعة الاسم", "Review name")}</button>}
        </div>
      </form>
    </Drawer>}
  </>;
}
