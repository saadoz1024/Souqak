"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import { changed } from "./question";
import css from "./header-window.module.css";

/** One window of the header: it opens under its button, and closes by Escape, by its own buttons and by a press or the keyboard going
 * elsewhere. Only the first two bring the keyboard back to the button: after the others it is already where the person wants it. */
export function useHeaderWindow() {
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), id = useId();
  const [open, setOpen] = useState(false);
  function close() {
    // It lay over the page: the next press must not reach what is under it.
    changed();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const at = event.target as Node;
      // A row that was pressed and is gone since then was inside.
      if (!at.isConnected || panel.current?.contains(at) || trigger.current?.contains(at)) return;
      if (event.type === "click") changed();
      setOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return { id, open, trigger, panel, close, toggle: () => open ? close() : setOpen(true),
    button: { ref: trigger, type: "button" as const, "aria-haspopup": "dialog" as const, "aria-expanded": open, "aria-controls": open ? id : undefined } };
}

/** The white sheet with its arrow. `shade` dims the page behind it, as drawn for the basket, the categories and the languages. */
export function HeaderWindow({ of, label, className, shade, children }: {
  of: ReturnType<typeof useHeaderWindow>; label: string; className: string | undefined; shade?: boolean; children: ReactNode;
}) {
  if (!of.open) return null;
  return (
    <>
      {shade && <div className={css.shade} />}
      <div ref={of.panel} id={of.id} className={`${css.window} ${className}`} role="dialog" aria-label={label} tabIndex={-1}>
        <svg className={css.pointer} data-pointer="" viewBox="0 0 14 12" width="14" height="12" aria-hidden="true"><path d="M7 0l7 12H0z" /></svg>
        <div className={css.sheet}>{children}</div>
      </div>
    </>
  );
}

export function CloseButton({ lang, close }: { lang: Locale; close: () => void }) {
  return (
    <button type="button" className={css.close} onClick={close} aria-label={lang === "ar" ? "إغلاق" : "Close"}>
      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><rect x="1.7" y="1.7" width="16.6" height="16.6" rx="4.5" /><path d="m7.6 7.6 4.8 4.8m0-4.8-4.8 4.8" /></svg>
    </button>
  );
}
