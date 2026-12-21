import { useContext, useId, useLayoutEffect, useRef } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { Globe2, X } from "lucide-react";
import { DashboardLanguage } from "./dashboard-language";
import styles from "./drawer.module.css";

type DrawerProps = {
  lang: "ar" | "en";
  title: string;
  children: ReactNode;
  onClose: () => void;
  onEscape?: () => void;
  centered?: { width: number; height: number; headerHeight: number; description?: string; titleInBody?: boolean };
};

// Native modal isolation keeps the page inert. Wrap Tab before it reaches browser chrome.
function wrapTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const stops = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, textarea, summary, [tabindex]",
    ),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      !element.closest("[inert]") &&
      element.getClientRects().length > 0,
  );
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return;
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

// The row can be replaced by a recovery button during close. Only the
// parent's layout effect runs after React attaches the new button's ref.
export function useRecordTrigger(open: boolean) {
  const trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!open) trigger.current?.focus();
  }, [open]);
  return trigger;
}

export default function Drawer({ lang, title, children, onClose, onEscape, centered }: DrawerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const toggleLanguage = useContext(DashboardLanguage);
  const ar = lang === "ar";

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    close.current?.focus();
    return () => panel.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={centered ? styles.drawer + " " + styles.centered : styles.drawer}
      style={centered ? {
        "--drawer-width": centered.width + "px",
        "--drawer-height": centered.height + "px",
        "--drawer-header-height": centered.headerHeight + "px",
      } as CSSProperties : undefined}
      lang={lang}
      dir={ar ? "rtl" : "ltr"}
      aria-labelledby={titleId}
      onKeyDown={wrapTab}
      onCancel={(event) => {
        event.preventDefault();
        (onEscape ?? onClose)();
      }}
    >
      <header className={styles.header}>
        {centered ? (
          <div className={centered.titleInBody ? styles.visuallyHidden : undefined}>
            <h1 id={titleId}>{title}</h1>
            {centered.description && <p>{centered.description}</p>}
          </div>
        ) : <h1 id={titleId}>{title}</h1>}
        <div className={styles.tools}>
          {!centered && <button
            type="button"
            data-testid="drawer-language"
            lang={ar ? "en" : "ar"}
            onClick={toggleLanguage}
          >
            <Globe2 size={18} aria-hidden="true" />
            {ar ? "English" : "العربية"}
          </button>}
          <button
            ref={close}
            type="button"
            className={styles.close}
            data-testid="drawer-close"
            aria-label={ar ? "إغلاق" : "Close"}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className={styles.content} role="region" aria-labelledby={titleId} tabIndex={0}>
        {children}
      </div>
    </dialog>
  );
}
