"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isProduct, type Product } from "../lib/catalog";

type Update = { revision: string; products: Product[] };
type DiscountHistoryView = { top: number; focus?: string };
type PendingHistoryView = DiscountHistoryView & {
  href: string;
  key: string;
  temporaryFocus?: Element;
};
export const CatalogUpdate = createContext<Update | null>(null);
export const CatalogHistory = createContext<{
  commit: (key: string | null) => void;
  noteRetryFocus: () => void;
} | null>(null);

// A document restored from browser history can outlive the public projection.
export function LocalCatalog({
  revision,
  available,
  children,
}: {
  revision: string;
  available: boolean;
  children: ReactNode;
}) {
  const view = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const discountHistoryView = useRef<PendingHistoryView | null>(null);
  const committedKey = useRef<string | null>(null);
  const [validation, setValidation] = useState<{
    state: "ready" | "checking" | "failed";
    update: Update | null;
  }>({ state: "ready", update: null });
  const { state, update } = validation;
  const restoreView = useCallback(() => {
    const root = view.current;
    if (!root || root.hidden) return;
    const pending = discountHistoryView.current;
    const restored = pending?.href === location.href ? pending : null;
    // Projection validation and the destination cards can commit in either order.
    if (restored && restored.key !== committedKey.current) return;
    discountHistoryView.current = null;
    let target = returnFocus.current;
    if (restored) {
      const savedFocus = restored.focus ? document.getElementById(restored.focus) : null;
      target = savedFocus?.checkVisibility?.()
        ? savedFocus
        : root.querySelector<HTMLElement>("#main");
      window.scrollTo(0, restored.top);
    }
    returnFocus.current = null;
    // Keep the original node and its native selection, even after repricing.
    if (
      target &&
      root.contains(target) &&
      (document.activeElement === document.body ||
        document.activeElement === restored?.temporaryFocus) &&
      document.hasFocus() &&
      !document.hidden &&
      !target.matches(":disabled") &&
      !target.closest(
        '[inert], [aria-disabled="true"], [aria-hidden="true"]',
      ) &&
      target.checkVisibility?.({
        visibilityProperty: true,
        opacityProperty: true,
      })
    )
      target.focus({ preventScroll: true });
  }, []);
  const commitView = useCallback(
    (key: string | null) => {
      committedKey.current = key;
      if (discountHistoryView.current) restoreView();
    },
    [restoreView],
  );
  const catalogHistory = useMemo(
    () => ({
      commit: commitView,
      noteRetryFocus() {
        const pending = discountHistoryView.current;
        const active = document.activeElement;
        // Retry focuses the heading while loading. Keep that focus until Results return.
        if (pending?.href === location.href && active?.id === "results-title")
          pending.temporaryFocus = active;
      },
    }),
    [commitView],
  );
  // A fast response may batch checking and ready into one commit. Undo
  // the synchronous hide only after React has rendered the fresh prices.
  useLayoutEffect(() => {
    const root = view.current;
    if (!root) return;
    root.hidden = validation.state !== "ready";
    if (validation.state === "ready") restoreView();
    if (validation.state === "failed") {
      discountHistoryView.current = null;
      returnFocus.current = null;
      committedKey.current = null;
    }
  }, [validation, restoreView]);
  useEffect(() => {
    let current: Update | null = null;
    let currentAvailable = available;
    let pending: AbortController | undefined;
    // Back can wait for a document response long before pagehide fires.
    const navigation = (window as Window & { navigation?: EventTarget })
      .navigation;
    let leaving = false;
    function cancelFocus() {
      returnFocus.current = null;
      if (discountHistoryView.current)
        delete discountHistoryView.current.temporaryFocus;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Tab") cancelFocus();
    }
    function leave(event: Event) {
      returnFocus.current = null;
      const { destination, navigationType } = event as Event & {
        destination?: { sameDocument: boolean; url: string };
        navigationType?: string;
      };
      if (destination?.sameDocument) {
        if (destination.url !== location.href || navigationType === "push")
          discountHistoryView.current = null;
        return;
      }
      discountHistoryView.current = null;
      leaving = true;
      pending?.abort();
      pending = undefined;
    }
    function resume() {
      if (!leaving) return;
      leaving = false;
      void validate();
    }
    function hide() {
      const active = document.activeElement;
      if (
        !leaving &&
        view.current &&
        !view.current.hidden &&
        active instanceof HTMLElement &&
        view.current.contains(active)
      )
        returnFocus.current = active;
      pending?.abort();
      pending = undefined;
      // Hide before the browser freezes the page, even before React commits.
      if (view.current) view.current.hidden = true;
      setValidation({ state: "checking", update: current });
    }
    function pageHide() {
      hide();
      cancelFocus();
      discountHistoryView.current = null;
    }
    async function validate() {
      if (leaving || document.hidden) return;
      hide();
      const request = new AbortController();
      pending = request;
      const timer = window.setTimeout(() => request.abort(), 8000);
      try {
        const slug = new URLSearchParams(location.search).get("product");
        const query =
          slug === null ? "" : "?" + new URLSearchParams({ product: slug });
        const response = await fetch("/api/catalog" + query, {
          cache: "no-store",
          signal: request.signal,
        });
        if (pending !== request) return;
        const latest = response.headers.get("X-Catalog-Revision");
        if (
          !latest ||
          (!response.ok && !(slug !== null && response.status === 404))
        )
          throw new Error("Catalog unavailable");
        if (
          latest !== (current?.revision ?? revision) ||
          (slug !== null && response.ok !== currentAvailable)
        ) {
          // A reload can cancel Back even before the navigation event fires.
          // Refresh the whole public projection so facets and basket agree too.
          const full =
            slug === null
              ? response
              : await fetch("/api/catalog", {
                  cache: "no-store",
                  signal: request.signal,
                });
          if (pending !== request) return;
          const next = full.headers.get("X-Catalog-Revision");
          if (!full.ok || !next) throw new Error("Catalog unavailable");
          const { items, count } = await full.json();
          if (pending !== request) return;
          if (
            !Array.isArray(items) ||
            items.length !== count ||
            !items.every(isProduct) ||
            new Set(items.map((item) => item.slug)).size !== count
          )
            throw new Error("Incomplete catalog");
          current = { revision: next, products: items };
          currentAvailable = items.some((item) => item.slug === slug);
        }
        setValidation({ state: "ready", update: current });
      } catch {
        if (pending === request)
          setValidation({ state: "failed", update: current });
      } finally {
        window.clearTimeout(timer);
        if (pending === request) pending = undefined;
      }
    }
    function visibility() {
      if (document.hidden) hide();
      else void validate();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      leaving = false;
      void validate();
    }
    function restoreDiscount(event: PopStateEvent) {
      const saved: DiscountHistoryView | undefined =
        event.state?.discountHistoryView;
      const active = document.activeElement;
      discountHistoryView.current = saved
        ? {
            ...saved,
            href: location.href,
            key: new URLSearchParams(location.search).toString(),
            // Fast validation can reveal Results before the heading loses focus.
            temporaryFocus: active?.id === "results-title" ? active : undefined,
          }
        : null;
      if (!saved) return;
      void validate();
    }
    // A refresh can replace these listeners while Back validation is in flight.
    const resumeHistory =
      view.current?.hidden && discountHistoryView.current?.href === location.href;
    // A tab may regain focus between server paint and hydration.
    if (resumeHistory || new URLSearchParams(location.search).has("product"))
      void validate();
    if (navigation) {
      navigation.addEventListener("navigate", leave);
      navigation.addEventListener("navigateerror", resume);
    } else {
      window.addEventListener("beforeunload", leave);
    }
    window.addEventListener("focus", validate);
    document.addEventListener("focusin", cancelFocus, true);
    document.addEventListener("pointerdown", cancelFocus, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", restoreDiscount);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      // A revision refresh restarts these listeners within the same history entry.
      returnFocus.current = null;
      navigation?.removeEventListener("navigate", leave);
      navigation?.removeEventListener("navigateerror", resume);
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("focus", validate);
      document.removeEventListener("focusin", cancelFocus, true);
      document.removeEventListener("pointerdown", cancelFocus, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", restoreDiscount);
      document.removeEventListener("visibilitychange", visibility);
      pending?.abort();
      pending = undefined;
    };
  }, [revision, available]);
  const ar = state !== "ready" && document.documentElement.lang === "ar";
  return (
    <>
      {state === "checking" && (
        <p className="wrap" role="status">
          {ar ? "جارٍ تحميل المنتجات…" : "Loading products…"}
        </p>
      )}
      {state === "failed" && (
        <main className="wrap">
          <p role="alert">
            {ar
              ? "تعذّر تحميل المنتجات الآن."
              : "Products are temporarily unavailable."}
          </p>
          <a className="outline" href="">
            {ar ? "حاول مرة أخرى" : "Try again"}
          </a>
        </main>
      )}
      <div ref={view}>
        <CatalogUpdate.Provider value={update}>
          <CatalogHistory.Provider value={catalogHistory}>
            {state !== "failed" && children}
          </CatalogHistory.Provider>
        </CatalogUpdate.Provider>
      </div>
    </>
  );
}
