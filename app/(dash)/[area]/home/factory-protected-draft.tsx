"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import FactoryQuoteDraft from "../../../../components/dashboards/factory-quote-draft";

type Access = "starting" | "ready" | "checking" | "failed" | "ended";

export function FactoryProtectedDraft({ lang, verifyAction, detailHref, listHref }: {
  lang: "ar" | "en";
  verifyAction: () => Promise<"allowed" | "ended" | "failed">;
  detailHref: string;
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
        // Remove private fields before another session or denial screen can open.
        flushSync(() => setAccess("ended"));
        location.replace(detailHref);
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
  }, [detailHref, verifyAction]);

  useEffect(() => {
    setAccess(previous => previous === "starting" ? "ready" : previous);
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
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", returned);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", restored);
    return () => {
      generation.current++;
      pending.current = null;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", returned);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", restored);
    };
  }, [recheck]);

  return <>
    {access !== "ended" && <FactoryQuoteDraft lang={lang} readable={access === "ready"} recheck={recheck}
      onBackToList={() => location.assign(listHref)} />}
    {(access === "starting" || access === "checking") && <p role="status">{t("جارٍ التحقق من الجلسة…", "Checking session…")}</p>}
    {access === "failed" && <div>
      <p role="alert">{t("تعذّر التحقق من الجلسة.", "Couldn’t verify the session.")}</p>
      <button type="button" onClick={() => void recheck()}>{t("إعادة المحاولة", "Retry")}</button>
    </div>}
  </>;
}
