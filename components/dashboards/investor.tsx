"use client";

import { useEffect, useRef, useState } from "react";
import type { DashboardProps } from "./contract";
import styles from "./investor.module.css";

const labels = {
  ar: {
    title: "طلبات منشأتك", label: "إجمالي الطلبات", updated: "تم تحديث العدد.",
    refresh: "تحديث العدد", retry: "إعادة المحاولة", loading: "جارٍ تحميل عدد الطلبات…",
    scope: "يشمل العدد جميع حالات الطلبات.", empty: "لا توجد طلبات بعد",
    denied: "لا يمكنك عرض عدد الطلبات.", exit: "العودة إلى المتجر",
    failed: "تعذّر تحميل عدد الطلبات.",
  },
  en: {
    title: "Your business’s orders", label: "Total orders", updated: "Count refreshed.",
    refresh: "Refresh count", retry: "Retry", loading: "Loading order count…",
    scope: "Includes all order statuses.", empty: "No orders yet",
    denied: "You can’t view the order count.", exit: "Back to storefront",
    failed: "Couldn’t load the order count.",
  },
};

type Result = number | "denied" | "failed";

async function readCount(run: DashboardProps["run"]): Promise<Result> {
  try {
    const result = await run({ action: "investor.metrics.read" });
    if (result === null) return "denied";
    const count = result.orderCount;
    return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : "failed";
  } catch {
    return "failed";
  }
}

export default function Investor({ lang, run }: DashboardProps) {
  const copy = labels[lang];
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{
    run: DashboardProps["run"];
    revision: number;
    result: Result;
  }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const focusDenial = useRef(false);

  // A new reader or refresh invalidates the displayed number before the next paint.
  const result = response?.run === run && response.revision === revision ? response.result : "loading";
  const loading = result === "loading";
  const denied = result === "denied";
  const failed = result === "failed";

  useEffect(() => {
    let current = true;
    async function load() {
      const value = await readCount(run);
      if (!current) return;
      focusDenial.current = value === "denied" && document.activeElement === refresh.current;
      setResponse({ run, revision, result: value });
    }
    queueMicrotask(() => {
      if (current) void load();
    });
    return () => { current = false; };
  }, [run, revision]);

  useEffect(() => {
    if (denied && focusDenial.current) heading.current?.focus();
  }, [denied]);

  return (
    <section className={styles.dashboard} aria-labelledby="order-summary">
      <h1 id="order-summary" tabIndex={-1} ref={heading} className={styles.title}>
        {denied ? copy.denied : copy.title}
      </h1>
      {!denied && <p className={styles.scope}>{copy.scope}</p>}
      <div className={styles.metric}>
        <span className={styles.symbol} data-testid="order-art" aria-hidden="true">
          <svg className={styles.icon} viewBox="0 0 24 24">
            <path d="M5 4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2L5 21Z" />
            <path d="M9 8h6m-6 4h6m-6 4h3" />
          </svg>
        </span>
        {denied ? (
          <a className={styles.action} href="/">{copy.exit}</a>
        ) : (
          <>
            <div className={styles.value} role="status" aria-atomic="true">
              <p className={styles.label}>{copy.label}</p>
              {typeof result === "number" ? (
                <>
                  <bdi className={styles.count} dir="ltr" data-testid="order-count">
                    {result.toLocaleString(lang === "ar" ? "ar-EG" : "en")}
                  </bdi>
                  {result === 0 ? (
                    <p className={styles.feedback}>{copy.empty}</p>
                  ) : revision > 0 && (
                    <p className={styles.updated}>{copy.updated}</p>
                  )}
                </>
              ) : (
                <p className={styles.feedback}>{failed ? copy.failed : copy.loading}</p>
              )}
            </div>
            <button
              type="button"
              className={styles.action}
              ref={refresh}
              aria-disabled={loading}
              onClick={() => { if (!loading) setRevision(value => value + 1); }}
            >
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 4v6h-6M4 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l2 4M20 15a8.5 8.5 0 0 1-14 3l-2-4" />
              </svg>
              <span>{failed ? copy.retry : copy.refresh}</span>
            </button>
          </>
        )}
      </div>
    </section>
  );
}
