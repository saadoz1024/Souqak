"use client";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { Visitor } from "../../lib/visitor";
import { AccountMenu } from "./account-menu";
import css from "./account.module.css";

/** The account button of the header. `here` is this page's address, to come back to after signing in. */
export function AccountButton({ lang, visitor, owner, here }: { lang: Locale; visitor: Visitor; owner?: string | null; here: string }) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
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


  return (
    <div className="account" ref={root}>
      <button ref={trigger} type="button" className="action" aria-label={t("قائمة الحساب", "Account menu")}
        aria-expanded={open} aria-controls="account-panel" onClick={() => setOpen(!open)}>
        <span className="profile-picture" aria-hidden="true" />
      </button>
      {/* The frame of W002. Its name, orders, payment and help follow with those pages. */}
      <div className={css.panel} id="account-panel" hidden={!open}>
        <svg className={css.pointer} viewBox="0 0 14 12" width="14" height="12" aria-hidden="true"><path d="M7 0l7 12H0z" /></svg>
        {open && <AccountMenu lang={lang} owner={owner} close={() => { setOpen(false); trigger.current?.focus(); }} />}
      </div>
    </div>
  );
}
