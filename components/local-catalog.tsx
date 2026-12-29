"use client";

import {
  createContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isProduct, type Product } from "../lib/catalog";

type Update = { revision: string; products: Product[] };
type DiscountHistoryView = { top: number; focus?: string };
export const CatalogUpdate = createContext<Update | null>(null);
/** Checks the open catalog again. Null outside the database mode. It is a new object after each check
 * that was asked for, so a read that waits for one starts again, also when the revision stayed the same. */
type CatalogCheck = { again: () => void };
export const CatalogRecheck = createContext<CatalogCheck | null>(null);

// A document restored from browser history can outlive the public projection.
export function LocalCatalog({
  revision,
  available,
  canonicalSlug,
  children,
}: {
  revision: string;
  available: boolean;
  canonicalSlug?: string;
  children: ReactNode;
}) {
  const view = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const discountHistoryView = useRef<DiscountHistoryView | null>(null);
  const [validation, setValidation] = useState<{
    state: "ready" | "checking" | "failed";
    update: Update | null;
  }>({ state: "ready", update: null });
  const { state, update } = validation;
  const checkAgain = useRef<() => void>(() => {});
  const [recheck, setRecheck] = useState<CatalogCheck>(() => ({
    again: () => checkAgain.current(),
  }));
  // A fast response may batch checking and ready into one commit. Undo
  // the synchronous hide only after React has rendered the fresh prices.
  useLayoutEffect(() => {
    const root = view.current;
    if (!root) return;
    root.hidden = validation.state !== "ready";
    if (validation.state === "checking") return;
    const restored = discountHistoryView.current;
    discountHistoryView.current = null;
    const savedFocus = restored?.focus ? document.getElementById(restored.focus) : null;
    let target = returnFocus.current;
    if (restored) {
      target = savedFocus?.checkVisibility?.()
        ? savedFocus
        : root.querySelector<HTMLElement>("#main");
      if (validation.state === "ready") window.scrollTo(0, restored.top);
    }
    returnFocus.current = null;
    // Keep the original node and its native selection, even after repricing.
    if (
      validation.state === "ready" &&
      target &&
      root.contains(target) &&
      document.activeElement === document.body &&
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
  }, [validation]);
  useEffect(() => {
    let current: Update | null = null;
    let currentAvailable = available;
    let pending: AbortController | undefined;
    // Back can wait for a document response long before pagehide fires.
    const navigation = (window as Window & { navigation?: EventTarget })
      .navigation;
    let leaving = false;
    let asked = false;
    function cancelFocus() {
      returnFocus.current = null;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Tab") cancelFocus();
    }
    function leave(event: Event) {
      cancelFocus();
      const { destination } = event as Event & {
        destination?: { sameDocument: boolean };
      };
      if (destination?.sameDocument) return;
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
    }
    async function validate() {
      if (leaving || document.hidden) return;
      hide();
      const request = new AbortController();
      pending = request;
      const timer = window.setTimeout(() => request.abort(), 8000);
      try {
        const slug = canonicalSlug ?? new URLSearchParams(location.search).get("product");
        const query =
          slug === null ? "" : "?" + new URLSearchParams({ product: slug });
        const response = await fetch("/api/catalog" + query, {
          cache: "no-store",
          credentials: canonicalSlug ? "omit" : "same-origin",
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
                  credentials: canonicalSlug ? "omit" : "same-origin",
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
        if (asked) {
          asked = false;
          setRecheck((last) => ({ ...last }));
        }
      } catch {
        if (pending === request)
          setValidation({ state: "failed", update: current });
      } finally {
        window.clearTimeout(timer);
        if (pending === request) pending = undefined;
      }
    }
    checkAgain.current = () => {
      asked = true;
      void validate();
    };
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
      if (!saved) return;
      discountHistoryView.current = saved;
      void validate();
    }
    // A tab may regain focus between server paint and hydration.
    if (canonicalSlug || new URLSearchParams(location.search).has("product")) void validate();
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
      cancelFocus();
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
      discountHistoryView.current = null;
      document.removeEventListener("visibilitychange", visibility);
      pending?.abort();
      pending = undefined;
    };
  }, [revision, available, canonicalSlug]);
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
          <CatalogRecheck.Provider value={recheck}>
            {state !== "failed" && children}
          </CatalogRecheck.Provider>
        </CatalogUpdate.Provider>
      </div>
    </>
  );
}
