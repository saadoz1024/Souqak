"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import styles from "./shopper-read.module.css";

type Kind = "orders" | "order" | "checkout";
type Language = "ar" | "en";
type View =
  | { state: "pending" | "denied" | "failed" }
  | { state: "orders"; ids: string[] }
  | { state: "order"; id: string; status: string }
  | { state: "checkout"; outcome: string };

const copy = {
  en: {
    orders: "Your orders", order: "Order status", checkout: "Checkout outcome",
    pending: "Checking access…", denied: "This information is unavailable to you.",
    failed: "Couldn’t load this information.", empty: "You have no orders.", back: "Back to your orders",
    status: { confirmed: "Confirmed", processing: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" },
    outcomes: {
      processing: "Checkout is still processing.",
      uncertain: "The checkout outcome is still unknown.",
      confirmed: "Your order is confirmed.",
      unavailable: "The checkout outcome is unavailable.",
    },
  },
  ar: {
    orders: "طلباتك", order: "حالة الطلب", checkout: "نتيجة إتمام الشراء",
    pending: "جارٍ التحقق من صلاحية الوصول…", denied: "هذه المعلومات غير متاحة لك.",
    failed: "تعذّر تحميل هذه المعلومات.", empty: "ليس لديك طلبات.", back: "العودة إلى طلباتك",
    status: { confirmed: "مؤكد", processing: "قيد المعالجة", shipped: "تم الشحن", delivered: "تم التسليم", cancelled: "ملغى" },
    outcomes: {
      processing: "لا تزال عملية الشراء قيد المعالجة.",
      uncertain: "نتيجة إتمام الشراء غير معروفة حتى الآن.",
      confirmed: "تم تأكيد طلبك.",
      unavailable: "نتيجة إتمام الشراء غير متاحة.",
    },
  },
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value) && !/\s/.test(value);
}

function decode(value: unknown, kind: Kind, id: string | undefined): View {
  const data = record(value);
  if (kind === "orders" && Array.isArray(data?.orders)) {
    const ids = data.orders.map((row) => record(row)?.id);
    if (ids.every(validId)) return { state: "orders", ids };
  }
  if (kind === "order") {
    const order = record(data?.order);
    if (order && validId(order.id) && order.id === id && typeof order.status === "string"
      && Object.hasOwn(copy.en.status, order.status)) return { state: "order", id: order.id, status: order.status };
  }
  if (kind === "checkout" && typeof data?.outcome === "string" && Object.hasOwn(copy.en.outcomes, data.outcome)) {
    return { state: "checkout", outcome: data.outcome };
  }
  return { state: "failed" };
}

export function ShopperRead({ kind, id, language }: { kind: Kind; id?: string; language: Language }) {
  const [view, setView] = useState<View>({ state: "pending" });
  const strings = copy[language];
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);
  useEffect(() => {
    let current: AbortController | undefined;
    const conceal = () => {
      current?.abort();
      flushSync(() => setView({ state: "pending" }));
    };
    const load = async () => {
      current?.abort();
      if (document.visibilityState === "hidden") return;
      if (kind !== "orders" && !validId(id)) {
        setView({ state: "denied" });
        return;
      }
      const controller = new AbortController();
      current = controller;
      const path = kind === "orders" ? "orders" : (kind === "order" ? "orders/" : "checkout-outcome/") + id;
      try {
        const response = await fetch("/api/local-shopper/" + path, {
          method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
        });
        const next: View = response.ok ? decode(await response.json(), kind, id)
          : { state: [401, 403, 404].includes(response.status) ? "denied" : "failed" };
        if (!controller.signal.aborted) setView(next);
      } catch {
        if (!controller.signal.aborted) setView({ state: "failed" });
      }
    };
    const recheck = () => {
      conceal();
      void load();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") conceal();
      else recheck();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) recheck();
    };

    void load();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", recheck);
    window.addEventListener("popstate", recheck);
    window.addEventListener("pageshow", restored);
    window.addEventListener("pagehide", conceal);
    return () => {
      current?.abort();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("popstate", recheck);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("pagehide", conceal);
    };
  }, [id, kind]);

  return (
    <main className={styles.panel} lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
      <header className={styles.header}>
        <h1>{strings[kind]}</h1>
        <a href={language === "ar" ? "?lang=en" : "?lang=ar"} lang={language === "ar" ? "en" : "ar"}>
          {language === "ar" ? "English" : "العربية"}
        </a>
      </header>
      <section aria-live="polite" aria-busy={view.state === "pending"}>
        {(view.state === "pending" || view.state === "denied" || view.state === "failed") && <p>{strings[view.state]}</p>}
        {view.state === "orders" && (view.ids.length === 0 ? <p>{strings.empty}</p> : (
          <ul className={styles.orders}>
            {view.ids.map((orderId) => (
              <li key={orderId}><a href={"/local-shopper/orders/" + orderId + "?lang=" + language}><bdi>{orderId}</bdi></a></li>
            ))}
          </ul>
        ))}
        {view.state === "order" && <p><bdi>{view.id}</bdi>{" · "}{strings.status[view.status as keyof typeof strings.status]}</p>}
        {view.state === "checkout" && <p>{strings.outcomes[view.outcome as keyof typeof strings.outcomes]}</p>}
      </section>
      {kind === "order" && <a href={"/local-shopper/orders?lang=" + language}>{strings.back}</a>}
    </main>
  );
}
