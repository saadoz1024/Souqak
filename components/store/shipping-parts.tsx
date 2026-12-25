"use client";
// Pieces that the shipping settings and the companies' page share.
import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { Locale } from "../../lib/catalog";
import { failureWords } from "../../lib/shipping";
import { changed, openForm } from "./question";
import css from "./shipping.module.css";

export const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

/** Why something was not saved, with the one step that helps. */
export function Trouble({ lang, code, page }: { lang: Locale; code: string | null; page: string }) {
  const t = say(lang);
  return (
    <div role="alert">{code && <p className={css.trouble}>{failureWords({ code }, lang)}
      {code === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(page)}>{t("تسجيل الدخول", "Sign in")}</a></>}
      {code === "other_account" && <> <button type="button" onClick={() => window.location.reload()}>{t("حدّث الصفحة", "Reload the page")}</button></>}
    </p>}</div>
  );
}

/** A field for one line, with its unit in front, as drawn. */
export function UnitField({ id, label, unit, value, change, error, note, write = true, mode = "decimal", longest = 14, ltr = false }: {
  id: string; label: string; unit?: string; value: string; change: (value: string) => void; error?: string; note?: string; write?: boolean; mode?: "decimal" | "numeric" | "text" | "tel" | "email"; longest?: number;
  /** Written from left to right in Arabic too: a number of an account or a phone, an address. */
  ltr?: boolean;
}) {
  const about = error ? id + "-error" : note ? id + "-note" : "";
  return (
    <div className={css.field}>
      <label htmlFor={id}>{label}</label>
      <div className={css.control}>
        {unit && <span className={css.unit} id={id + "-unit"}>{unit}</span>}
        <input id={id} name={id} type="text" inputMode={mode} autoComplete="off" spellCheck={false} maxLength={longest} dir={ltr && value ? "ltr" : undefined} value={value} readOnly={!write} onChange={event => change(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={`${unit ? id + "-unit" : ""} ${about}`.trim() || undefined} />
      </div>
      {error ? <p className={css.error} id={about}>{error}</p> : note && <p className={css.note} id={about}>{note}</p>}
    </div>
  );
}

/** Keeps the keyboard's place: a window that leaves the page while it is open does not give it back by itself. */
export function useWindow() {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openForm(box.current!);
    return () => {
      // The second press on "Save" must not reach what lies below.
      changed();
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  return box;
}

export function WindowHead({ lang, id, close, children }: { lang: Locale; id: string; close: () => void; children: React.ReactNode }) {
  return (
    <div className={css.windowHead}>
      <h2 id={id} tabIndex={-1}>{children}</h2>
      <button type="button" className={css.icon} aria-label={say(lang)("إغلاق", "Close")} onClick={close}><X size={20} aria-hidden="true" /></button>
    </div>
  );
}

export function SwitchRow({ title, text, on, change }: { title: string; text: string; on: boolean; change: (on: boolean) => void }) {
  return (
    <label className={css.switch}>
      <span><b>{title}</b><span>{text}</span></span>
      <input type="checkbox" role="switch" checked={on} onChange={event => change(event.target.checked)} />
    </label>
  );
}
