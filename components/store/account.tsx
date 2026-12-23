"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { signOut } from "../../lib/sign-in";
import type { Visitor } from "../../lib/visitor";
import { changed } from "./question";
import css from "./account.module.css";

/** The account button of the header. `here` is this page's address, to come back to after signing in. */
export function AccountButton({ lang, visitor, here }: { lang: Locale; visitor: Visitor; here: string }) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (visitor === "closed") {
    return (
      <button type="button" className="action" disabled aria-label={t("الحساب غير متاح بعد", "The account is not available yet")}>
        <span className="profile-picture" aria-hidden="true" />
      </button>
    );
  }
  if (visitor === "out") {
    return (
      <a className="action" href={"/sign-in?next=" + encodeURIComponent(here)} aria-label={t("تسجيل الدخول", "Sign in")}>
        <svg viewBox="0 0 20 20" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="6" r="3.2" /><path d="M3.6 17v-.8c0-2.6 2.6-4.3 6.4-4.3s6.4 1.7 6.4 4.3v.8z" /></svg>
      </a>
    );
  }

  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const left = await signOut();
    setBusy(false);
    if (!left) return setFailed(true);
    // The menu lay over the page.
    changed();
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="account" ref={root}>
      <button ref={trigger} type="button" className="action" aria-label={t("قائمة الحساب", "Account menu")}
        aria-expanded={open} aria-controls="account-panel" onClick={() => setOpen(!open)}>
        <span className="profile-picture" aria-hidden="true" />
      </button>
      {/* The frame of W002. Its name, orders, payment and help follow with those pages. */}
      <div className={css.panel} id="account-panel" hidden={!open}>
        <svg className={css.pointer} viewBox="0 0 14 12" width="14" height="12" aria-hidden="true"><path d="M7 0l7 12H0z" /></svg>
        <div className={css.card}>
          <button type="button" className={css.leave} aria-disabled={busy || undefined} onClick={leave}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 6.5V5a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 17 5v10a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 5 15v-1.5M2 10h10M9 7l3 3-3 3" /></svg>
            <span>{t("تسجيل الخروج", "Sign out")}</span>
          </button>
          <p role="alert">{failed && t("لم يتأكد تسجيل الخروج، وقد تكون ما زلت مسجّل الدخول. حاول مرة أخرى.", "Signing out could not be confirmed. You may still be signed in. Try again.")}</p>
        </div>
      </div>
    </div>
  );
}
