"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import FactoryQuoteDraft from "../../../../components/dashboards/factory-quote-draft";

type Access = "starting" | "ready" | "checking" | "failed" | "ended";

export function FactoryProtectedRequest({ lang, verifyAction, title, children, draft, listHref }: {
  lang: "ar" | "en";
  verifyAction: () => Promise<"allowed" | "ended" | "failed">;
  title: ReactNode;
  children: ReactNode;
  draft: boolean;
  listHref: string;
}) {
  const [access, setAccess] = useState<Access>("starting");
  const generation = useRef(0);
  const pending = useRef<Promise<boolean> | null>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const recheck = useCallback(() => {
    if (pending.current) return pending.current;
    const issued = generation.current;
    const current = verifyAction().then(result => {
      if (issued !== generation.current) return false;
      if (result === "ended") {
        // Remove the old request before reloading under the current authority.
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

  return <>
    <h2 id="factory-linked-request" tabIndex={-1}>
      {access === "ready" ? title : t("طلب التصنيع", "Manufacturing request")}
    </h2>
    {access === "ready" && children}
    {draft && access !== "ended" && <FactoryQuoteDraft lang={lang} readable={access === "ready"} recheck={recheck}
      onBackToList={() => location.assign(listHref)} />}
    {(access === "starting" || access === "checking") && <p role="status">{t("جارٍ التحقق من الجلسة…", "Checking session…")}</p>}
    {access === "failed" && <div>
      <p role="alert">{t("تعذّر التحقق من الجلسة.", "Couldn’t verify the session.")}</p>
      <button type="button" onClick={() => void recheck()}>{t("إعادة المحاولة", "Retry")}</button>
    </div>}
  </>;
}
