"use client";

import { ChevronDown, Globe, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MarketplaceCategory } from "../../../../components/marketplace-category";
import { MenuIcon } from "../../../../components/store/dashboard-icons";
import type { Locale, Product } from "../../../../lib/catalog";
import { visibleLabels } from "../../../../lib/labels";
import { signOut } from "../../../../lib/sign-in";
import { keepOpeningPlace, returningOpeningPlace } from "./opening-place";
import styles from "./vendor-frame-b.module.css";

export function VendorReviewSkipLink({ href, children }: { href: string; children: ReactNode }) {
  return <a className="dash-skip" href={href} onClick={event => {
    const main = document.getElementById(href.slice(1));
    if (!main) return;
    // The fragment would create a history entry that the review treats as a step navigation.
    event.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start" });
  }}>{children}</a>;
}

export function VendorSearchCategory({ lang }: { lang: Locale }) {
  const [desktop, setDesktop] = useState(false);
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<ReturnType<typeof visibleLabels>["categories"]>([]);

  useEffect(() => {
    const desktopWidth = window.matchMedia("(min-width: 1100px)");
    let request: AbortController | undefined;
    function updateWidth() {
      request?.abort();
      setDesktop(desktopWidth.matches);
      setCategory("");
      setCategories([]);
      if (!desktopWidth.matches) return;

      request = new AbortController();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
      fetch("/api/catalog", { signal })
        .then(async response => {
          if (!response.ok) return;
          const { items }: { items: Product[] } = await response.json();
          if (!signal.aborted) setCategories(visibleLabels(items).categories);
        })
        .catch(() => {
          // The search still works across all categories if the catalog is unavailable.
        });
    }
    updateWidth();
    desktopWidth.addEventListener("change", updateWidth);
    return () => {
      desktopWidth.removeEventListener("change", updateWidth);
      request?.abort();
    };
  }, []);

  return <div className={styles.searchCategory}>
    <MarketplaceCategory lang={lang} categories={categories} value={desktop ? category : ""}
      onChange={setCategory} fallbackFocusId="vendor-frame-marketplace-home" />
  </div>;
}

export function VendorLanguage({ lang }: { lang: Locale }) {
  const router = useRouter();
  const next = lang === "ar" ? "en" : "ar";
  return <button type="button" className={styles.language} lang={next}
    aria-label={next === "en" ? "English" : "العربية"} onClick={() => {
      document.cookie = `souqak-lang=${next}; Path=/; SameSite=Lax; Max-Age=31536000`;
      router.refresh();
    }}>
    <Globe size={16} aria-hidden="true" />{next === "en" ? "EN" : "ع"}<ChevronDown size={14} aria-hidden="true" />
  </button>;
}

export function VendorMenu({ lang, children }: { lang: Locale; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (returningOpeningPlace()?.id.startsWith("vendor-frame-")) setOpen(true);
  }, []);
  return <nav className={styles.rail} aria-label={lang === "ar" ? "لوحة التحكم" : "Dashboard"}
    onKeyDown={event => {
      if (event.key !== "Escape" || !open || !toggle.current?.getClientRects().length) return;
      event.preventDefault();
      setOpen(false);
      toggle.current.focus();
    }}>
    <button ref={toggle} type="button" className={styles.toggle}
      aria-expanded={open} aria-controls="vendor-frame-menu" onClick={() => setOpen(value => !value)}>
      {open ? <X size={20} aria-hidden="true" /> : <MenuIcon name="list" />}
      {lang === "ar" ? "قائمة المتجر" : "Store menu"}
    </button>
    <p className={styles.railTitle}>{lang === "ar" ? "لوحة التحكم" : "Dashboard"}</p>
    <div className={styles.menu} id="vendor-frame-menu" data-open={open ? "" : undefined} onClick={event => {
      if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[id^=vendor-frame-]");
      if (link) keepOpeningPlace(link);
    }}>{children}</div>
  </nav>;
}

export function VendorAccountMenu({ lang, children }: { lang: Locale; children: ReactNode }) {
  const summary = useRef<HTMLElement>(null);
  return <details className={styles.account} onKeyDown={event => {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.open) return;
    event.preventDefault();
    event.currentTarget.open = false;
    summary.current?.focus({ preventScroll: true });
  }}>
    <summary ref={summary} id="vendor-frame-account" className={styles.action}
      aria-label={lang === "ar" ? "خيارات الحساب" : "Account options"}>
      <span className={styles.avatar} aria-hidden="true" />
    </summary>
    {children}
  </details>;
}

export function VendorHeaderActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions} onFocus={({ target }) => {
    if (!target.classList.contains(styles.action) || !target.matches(":focus-visible")) return;
    const margin = parseFloat(getComputedStyle(target).scrollMarginBlockStart);
    if (!margin) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== target) return;
      const top = target.getBoundingClientRect().top;
      // Reverse Tab can stop with the control's top edge partially outside the viewport.
      if (top < margin) window.scrollBy({ top: Math.floor(top - margin), behavior: "instant" });
    });
  }}>{children}</div>;
}

export function VendorSignOut({ lang }: { lang: Locale }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function leave() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    if (await signOut()) return window.location.assign("/sign-in");
    setBusy(false);
    setFailed(true);
  }
  return <div className={styles.end}>
    {failed && <p role="alert">{lang === "ar" ? "تعذّر تسجيل الخروج. حاول مرة أخرى." : "Couldn’t sign out. Try again."}</p>}
    <button type="button" className={styles.leave} aria-disabled={busy || undefined} onClick={leave}>
      <MenuIcon name="leave" />{lang === "ar" ? "تسجيل الخروج" : "Sign out"}
    </button>
  </div>;
}
