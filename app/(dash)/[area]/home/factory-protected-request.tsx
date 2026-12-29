"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import FactoryQuoteDraft from "../../../../components/dashboards/factory-quote-draft";
import styles from "../../../../components/dashboards/factory-home.module.css";

type Access = "starting" | "ready" | "checking" | "failed" | "ended";

const AccessContext = createContext<{ access: Access; recheck: () => Promise<boolean> }>({
  access: "starting", recheck: async () => false,
});

/** Rechecks the session and the store for everything protected on the page, with one request for all of it. */
export function FactoryAccess({ lang, verifyAction, children }: {
  lang: "ar" | "en";
  verifyAction: () => Promise<"allowed" | "ended" | "failed">;
  children: ReactNode;
}) {
  const [access, setAccess] = useState<Access>("starting");
  const generation = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const shown = useRef(false);
  const arrived = useRef(false);
  const place = useRef<{ id: string; top: number } | null>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const recheck = useCallback(() => {
    if (pending.current) return pending.current;
    const issued = generation.current;
    const current = verifyAction().then(result => {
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
      if (shown.current) place.current = { id: document.activeElement?.id ?? "", top: window.scrollY };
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
      if (event.persisted) location.reload();
    }
    const poll = window.setInterval(() => {
      if (!document.hidden) void recheck();
    }, 60_000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", returned);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", restored);
    void recheck();
    return () => {
      generation.current++;
      pending.current = null;
      window.clearInterval(poll);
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
    const target = document.getElementById(kept ? kept.id : arrived.current ? "" : location.hash.slice(1));
    arrived.current = true;
    if (kept) window.scrollTo({ top: kept.top, behavior: "instant" });
    if (target && document.activeElement === document.body) target.focus({ preventScroll: Boolean(kept) });
  }, [access]);

  return <AccessContext value={{ access, recheck }}>
    {(access === "starting" || access === "checking") && <p role="status">{t("جارٍ التحقق من الجلسة…", "Checking session…")}</p>}
    {access === "failed" && <div>
      <p role="alert">{t("تعذّر التحقق من الجلسة.", "Couldn’t verify the session.")}</p>
      <button type="button" className={styles.protected} onClick={() => void recheck()}>{t("إعادة المحاولة", "Retry")}</button>
    </div>}
    {children}
  </AccessContext>;
}

/** In the page only while access is confirmed. */
export function FactoryProtected({ children }: { children: ReactNode }) {
  return useContext(AccessContext).access === "ready" && children;
}

export function FactoryProtectedRequest({ lang, title, children, draft, listHref }: {
  lang: "ar" | "en";
  title: ReactNode;
  children: ReactNode;
  draft: boolean;
  listHref: string;
}) {
  const { access, recheck } = useContext(AccessContext);
  return <>
    <h2 id="factory-linked-request" tabIndex={-1}>
      {access === "ready" ? title : lang === "ar" ? "طلب التصنيع" : "Manufacturing request"}
    </h2>
    {access === "ready" && children}
    {draft && access !== "ended" && <FactoryQuoteDraft lang={lang} readable={access === "ready"} recheck={recheck}
      onBackToList={() => location.assign(listHref)} />}
  </>;
}
