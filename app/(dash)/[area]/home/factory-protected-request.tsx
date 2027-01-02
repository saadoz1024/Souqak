"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { MessageCircleText, X } from "lucide-react";
import FactoryQuoteDraft from "../../../../components/dashboards/factory-quote-draft";
import styles from "../../../../components/dashboards/factory-home.module.css";
import drawer from "./factory-request-drawer.module.css";
import { keepReturning, returnPlace, scrollToPlace } from "./opening-place";
import { FactoryRequestRejection, type LocalRejection } from "./factory-request-rejection";

type Access = "starting" | "ready" | "checking" | "failed" | "ended";

/** `preparing` is true while a quote draft is open. */
const AccessContext = createContext<{ access: Access; recheck: (hide?: boolean) => Promise<boolean>; preparing: RefObject<boolean>; confirming: RefObject<boolean> }>({
  access: "starting", recheck: async () => false, preparing: { current: false }, confirming: { current: false },
});
const requestPanelId = "factory-request-panel";

/** Rechecks the session and the store for everything protected on the page, with one request for all of it. */
export function FactoryAccess({ lang, verifyAction, children, status = true }: {
  lang: "ar" | "en";
  /** False when the open request on the page says it. */
  status?: boolean;
  verifyAction: (duringConfirmation: boolean) => Promise<"allowed" | "ended" | "failed">;
  children: ReactNode;
}) {
  const [access, setAccess] = useState<Access>("starting");
  const generation = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const shown = useRef(false);
  const arrived = useRef(false);
  const preparing = useRef(false);
  const confirming = useRef(false);
  const place = useRef<{ id: string; top: number; panel: number } | null>(null);

  const recheck = useCallback((hide = false) => {
    if (hide) setAccess("checking");
    if (pending.current) return pending.current;
    const issued = generation.current;
    const current = verifyAction(confirming.current).then(result => {
      if (issued !== generation.current) return false;
      if (result === "ended") {
        // Remove the old content before reloading under the current authority.
        flushSync(() => setAccess("ended"));
        location.reload();
        return false;
      }
      setAccess(result === "allowed" ? "ready" : "failed");
      return result === "allowed";
    }).catch(() => {
      if (issued === generation.current) setAccess("failed");
      return false;
    }).finally(() => {
      if (pending.current === current) pending.current = null;
    });
    pending.current = current;
    return current;
  }, [verifyAction]);

  useEffect(() => {
    function conceal() {
      generation.current++;
      pending.current = null;
      confirming.current = false;
      if (shown.current) place.current = {
        id: document.activeElement?.id ?? "", top: window.scrollY, panel: document.getElementById(requestPanelId)?.scrollTop ?? 0,
      };
      flushSync(() => setAccess("checking"));
    }
    function returned() {
      if (document.hidden) return;
      conceal();
      void recheck();
    }
    function visibility() {
      if (document.hidden) conceal();
      else returned();
    }
    function leaving() {
      generation.current++;
      pending.current = null;
      flushSync(() => setAccess("ended"));
    }
    function restored(event: PageTransitionEvent) {
      if (!event.persisted) return;
      keepReturning();
      location.reload();
    }
    /** Back returns to the row that was opened, the same way as closing the request: by its address. */
    function opening(event: MouseEvent) {
      if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const row = event.target instanceof Element && event.target.closest("a[id^=factory-request-row-]");
      if (row) history.replaceState(history.state, "", `#${row.id}`);
    }
    const poll = window.setInterval(() => {
      if (!document.hidden) void recheck();
    }, 60_000);
    document.addEventListener("click", opening);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", returned);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", restored);
    void recheck();
    return () => {
      generation.current++;
      pending.current = null;
      window.clearInterval(poll);
      document.removeEventListener("click", opening);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", returned);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", restored);
    };
  }, [recheck]);

  // Protected content is new in the page each time it is shown, so the browser cannot keep the place by itself.
  useLayoutEffect(() => {
    shown.current = access === "ready";
    if (access !== "ready") return;
    const kept = place.current;
    place.current = null;
    // Only a list whose rows keep their place has one here. For every other page this is null.
    const opened = kept || arrived.current ? null : returnPlace();
    const target = document.getElementById(kept ? kept.id : arrived.current ? "" : location.hash.slice(1));
    arrived.current = true;
    if (kept) {
      window.scrollTo({ top: kept.top, behavior: "instant" });
      document.getElementById(requestPanelId)?.scrollTo({ top: kept.panel, behavior: "instant" });
    }
    if (opened) scrollToPlace(opened, target);
    const active = document.activeElement;
    // A remounted dialog can focus its initial heading before this effect restores the user's place.
    const initialFocus = kept && active?.matches("[data-recheck-initial-focus]") && active.closest("dialog[open]")?.contains(target);
    if (target && (active === document.body || initialFocus)) target.focus({ preventScroll: Boolean(kept ?? opened) });
  }, [access]);

  return <AccessContext value={{ access, recheck, preparing, confirming }}>
    {status && <FactoryAccessStatus lang={lang} />}
    {children}
  </AccessContext>;
}

/** The open request, over the dimmed list. The list stays in use, so this is no modal dialog and holds no focus. */
export function FactoryRequestPanel({ lang, closeHref, children }: {
  lang: "ar" | "en";
  /** Where its close link goes, for Escape. */
  closeHref: string;
  children: ReactNode;
}) {
  const { preparing, confirming } = useContext(AccessContext);
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      // Closing discards a quote draft, which one key must not do. In a field, Escape belongs to the field.
      if (preparing.current || confirming.current || (event.target instanceof Element && event.target.closest("input, select, textarea"))) return;
      location.assign(closeHref);
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [closeHref, preparing, confirming]);
  return <div id={requestPanelId} className={drawer.panel}>{children}</div>;
}

/** Says that access is being checked, or that it could not be. */
export function FactoryAccessStatus({ lang }: { lang: "ar" | "en" }) {
  const { access, recheck } = useContext(AccessContext);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return <>
    {(access === "starting" || access === "checking") && <p role="status">{t("جارٍ التحقق من الجلسة…", "Checking session…")}</p>}
    {access === "failed" && <div className={styles.accessFailed}>
      <p role="alert">{t("تعذّر التحقق من الجلسة.", "Couldn’t verify the session.")}</p>
      <button type="button" className={`${styles.protected} ${styles.retry}`} onClick={() => void recheck()}>{t("إعادة المحاولة", "Retry")}</button>
    </div>}
  </>;
}

export const useFactoryAccess = () => useContext(AccessContext);

/** For a page whose first load failed: loads the same address again. */
export function FactoryLoadRetry({ lang }: { lang: "ar" | "en" }) {
  return <button type="button" className={`${styles.protected} ${styles.retry}`} onClick={() => location.reload()}>
    {lang === "ar" ? "إعادة المحاولة" : "Retry"}
  </button>;
}

/** Asks the server for the page again, which keeps a quote draft that is open. */
export function FactoryFilesRetry({ lang, headingId }: { lang: "ar" | "en"; headingId: string }) {
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const button = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  // This goes when the files are there. The keyboard then goes on from their heading.
  useLayoutEffect(() => {
    focused.current = loading && document.activeElement === button.current;
  }, [loading]);
  useEffect(() => () => {
    if (focused.current && document.activeElement === document.body) document.getElementById(headingId)?.focus();
  }, [headingId]);
  return <button ref={button} type="button" className={`${styles.protected} ${styles.retry}`} aria-disabled={loading}
    onClick={() => { if (!loading) startLoading(() => router.refresh()); }}>
    {loading ? lang === "ar" ? "جارٍ التحميل…" : "Loading…" : lang === "ar" ? "إعادة المحاولة" : "Retry"}
  </button>;
}

/** In the page only while access is confirmed. */
export function FactoryProtected({ children }: { children: ReactNode }) {
  return useContext(AccessContext).access === "ready" && children;
}

export function FactoryProtectedRequest({ lang, title, status, back, children, rejection, draft, listHref }: {
  lang: "ar" | "en";
  title: ReactNode;
  status: ReactNode;
  back: ReactNode;
  rejection?: LocalRejection;
  children: ReactNode;
  draft: boolean;
  listHref: string;
}) {
  const { access, recheck, preparing, confirming } = useContext(AccessContext);
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const [saved, setSaved] = useState(false);
  const [changed, setChanged] = useState(0);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const onOpen = useCallback((open: boolean) => { confirming.current = open; }, [confirming]);

  function onResult(outcome: "saved" | "ended" | "changed") {
    if (outcome === "ended") {
      void recheck(true).then(allowed => { if (allowed) router.refresh(); });
      return;
    }
    if (outcome === "saved") {
      preparing.current = false;
      setSaved(true);
    }
    else setChanged(value => value + 1);
    router.refresh();
  }

  useLayoutEffect(() => {
    if (access === "ready" && (saved || changed)) heading.current?.focus();
  }, [access, saved, changed, status]);

  return <>
    <header className={drawer.header}>
      {back}
      <h2 id="factory-linked-request" ref={heading} tabIndex={-1}>
        {access === "ready" ? title : lang === "ar" ? "طلب التصنيع" : "Manufacturing request"}
      </h2>
      {access === "ready" && status}
    </header>
    <FactoryAccessStatus lang={lang} />
    {access === "ready" && children}
    {saved && access === "ready" && <p role="status">{t("تم رفض الطلب.", "Request rejected.")}</p>}
    {changed > 0 && !saved && access === "ready" && <p role="status">{t("تم تحديث الطلب.", "Request updated.")}</p>}
    <div className={drawer.foot}>{draft && !saved && access !== "ended" && <FactoryQuoteDraft lang={lang} readable={access === "ready"} recheck={recheck}
      onPreparingChange={open => { preparing.current = open; }} onBackToList={() => location.assign(listHref)} />}
    {access === "ready" && !saved && (draft || rejection) && <footer className={drawer.actions}>
      <button type="button" disabled aria-describedby="factory-request-actions">
        <MessageCircleText size={20} aria-hidden="true" />{t("مراسلة التاجر", "Message merchant")}
      </button>
      {rejection ? <FactoryRequestRejection key={changed} lang={lang} rejection={rejection} onOpen={onOpen} onResult={onResult} />
        : <button type="button" className={drawer.reject} disabled aria-describedby="factory-request-actions">
          <X size={20} aria-hidden="true" />{t("رفض الطلب", "Reject request")}
        </button>}
      <p id="factory-request-actions">{rejection
        ? t("المراسلة غير متاحة هنا بعد.", "Messaging isn’t available here yet.")
        : t("المراسلة ورفض الطلب غير متاحين هنا بعد.", "Messaging and rejecting aren’t available here yet.")}</p>
    </footer>}</div>
  </>;
}
