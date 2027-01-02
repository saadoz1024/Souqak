"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DemoHome, DemoPeriod } from "../../lib/demo-contract";
import { comparisonReportRevisionHeader, type StoreComparison } from "../../lib/demo-discovery-contract";
import { InvestorDemoAnalytics, InvestorDemoComparison } from "./investor-demo-analysis";
import { InvestorDemoChat } from "./investor-demo-chat";
import { InvestorDemoDirectory, InvestorDemoPortfolio } from "./investor-demo-portfolio";
import { investorDemoHref, type InvestorDemoLanguage, type InvestorDemoView } from "./investor-demo-shell";

type DemoProps = {
  lang: InvestorDemoLanguage;
  view: InvestorDemoView;
  chatBrand?: string;
  chatSession?: string;
  watchlist: boolean;
  initialPeriod: DemoPeriod;
};

function WatchlistContent({ lang, view, initialPeriod }: DemoProps) {
  const [period, setPeriod] = useState(initialPeriod);
  const [comparisonIds, setComparisonIds] = useState<[string, string]>(["", ""]);
  const analysis = view === "comparison" || view === "analytics";
  const query = analysis ? "?period=" + period : "";
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{
    query: string; revision: number; data: DemoHome | StoreComparison | "denied" | "failed";
    reportRevision: string | null;
  }>();
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const periodControlId = useId();
  const restorePeriodFocus = useRef(false);

  useLayoutEffect(() => {
    const hidePreviousResult = () => flushSync(refresh);
    const returned = () => { if (!document.hidden) hidePreviousResult(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) hidePreviousResult(); };
    document.addEventListener("visibilitychange", returned);
    window.addEventListener("focus", returned);
    window.addEventListener("pageshow", restored);
    window.addEventListener("popstate", hidePreviousResult);
    return () => {
      document.removeEventListener("visibilitychange", returned);
      window.removeEventListener("focus", returned);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("popstate", hidePreviousResult);
    };
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch("/api/local-investor/watchlist" + query, {
          cache: "no-store", signal: controller.signal,
        });
        if (!result.ok && result.status !== 404) throw new Error("Watchlist unavailable");
        const data = result.ok ? await result.json() : "denied";
        if (!controller.signal.aborted) setResponse({
          query, revision, data, reportRevision: result.headers.get(comparisonReportRevisionHeader),
        });
      } catch {
        if (!controller.signal.aborted) setResponse({ query, revision, data: "failed", reportRevision: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [query, revision]);

  const data = response?.query === query && response.revision === revision ? response.data : undefined;
  useLayoutEffect(() => {
    if (data === undefined || !restorePeriodFocus.current) return;
    if (typeof data !== "object" || view !== "comparison") {
      restorePeriodFocus.current = false;
      return;
    }
    const frame = requestAnimationFrame(() => {
      restorePeriodFocus.current = false;
      if (document.activeElement === document.body) {
        document.getElementById(periodControlId)?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [data, periodControlId, view]);
  const ar = lang === "ar";
  const hrefFor = (destination: InvestorDemoView) => investorDemoHref(destination, lang);
  if (typeof data !== "object") {
    return <>
      <p role="status">{data === "denied" ? (ar ? "لا يمكنك عرض قائمة المتابعة." : "You can’t view the watchlist.")
        : data === "failed" ? (ar ? "تعذّر تحميل قائمة المتابعة." : "Couldn’t load the watchlist.")
        : (ar ? "جارٍ تحميل قائمة المتابعة…" : "Loading watchlist…")}</p>
      {data === "failed" && <button type="button" onClick={refresh}>{ar ? "إعادة المحاولة" : "Retry"}</button>}
    </>;
  }
  if ("tabs" in data) {
    return view === "portfolio" ? <InvestorDemoPortfolio lang={lang} hrefFor={hrefFor} watchlist={data} />
      : <InvestorDemoDirectory lang={lang} hrefFor={hrefFor} watchlist={data} />;
  }
  const analysisHref = (destination: InvestorDemoView) => {
    const href = hrefFor(destination);
    return destination === "comparison" || destination === "analytics"
      ? href + (lang === "en" ? "&" : "?") + "period=" + data.period
      : href;
  };
  const props = { lang, hrefFor: analysisHref, watchlist: { data, setPeriod: (next: DemoPeriod) => {
    if (next !== period) {
      restorePeriodFocus.current = view === "comparison" && document.activeElement?.id === periodControlId;
      setPeriod(next);
      refresh();
    }
  } } };
  return view === "comparison"
    ? <InvestorDemoComparison {...props} periodControlId={periodControlId}
      selection={{ ids: comparisonIds, setIds: setComparisonIds }} reportRevision={response?.reportRevision} />
    : <InvestorDemoAnalytics {...props} />;
}

export function InvestorDemoContent({ lang, view, chatBrand, chatSession, watchlist, initialPeriod }: DemoProps) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    return () => { root.lang = previous.lang; root.dir = previous.dir; };
  }, [lang]);

  if (watchlist && view !== "chat") {
    return <WatchlistContent lang={lang} view={view} watchlist initialPeriod={initialPeriod} />;
  }
  const hrefFor = (destination: InvestorDemoView) => investorDemoHref(destination, lang);
  switch (view) {
    case "portfolio": return <InvestorDemoPortfolio lang={lang} hrefFor={hrefFor} />;
    case "directory": return <InvestorDemoDirectory lang={lang} hrefFor={hrefFor} />;
    case "chat": return chatSession
      ? <InvestorDemoChat key={chatSession} lang={lang} brandArtwork={chatBrand} session={chatSession} />
      : null;
    case "comparison": return <InvestorDemoComparison lang={lang} hrefFor={hrefFor} />;
    case "analytics": return <InvestorDemoAnalytics lang={lang} hrefFor={hrefFor} />;
  }
}
