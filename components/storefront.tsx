"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Search, X, Heart } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import { visibleLabels } from "../lib/labels";
import { Cart, useBasket, DevicePrivacy } from "./basket";
import { Footer } from "./footer";
import { useResults } from "./use-results";
import { priceRange } from "../lib/filters";
import { Home } from "./home";
import { Cards, Detail, Results, formLink } from "./products";

export function Storefront({
  initialLocale,
  initialList,
  revision,
  expires,
  products,
}: {
  initialLocale: Locale;
  initialList?: Product[];
  revision: string;
  expires?: number;
  products: Product[];
}) {
  const { categories } = visibleLabels(products);
  const router = useRouter();
  useEffect(() => {
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("souqak-catalog")
        : null;
    if (channel) channel.onmessage = () => router.refresh();
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) router.refresh();
    };
    const timer = expires
      ? window.setTimeout(
          () => router.refresh(),
          Math.max(0, expires - Date.now()) + 10,
        )
      : undefined;
    window.addEventListener("pageshow", restorePage);
    return () => {
      channel?.close();
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", restorePage);
    };
  }, [router, expires]);
  const [lang, setLang] = useState(initialLocale);
  const ar = lang === "ar",
    t = (a: string, e: string) => (ar ? a : e);
  const basket = useBasket(products);
  const current = useSearchParams();
  const params = new URLSearchParams(current);
  const id = params.get("product");
  const selected = products.find((p) => p.slug === id);
  const [panel, setPanel] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const [restore, setRestore] = useState<{
    key: string;
    top: number;
    focus?: string;
  } | null>(null);
  const last = useRef(current.toString());
  const titles: Record<string, string> = {
    gallery: t("صورة المنتج", "Product image"),
    cart: t("سلة التسوق", "Shopping cart"),
    saved: t("المفضلة", "Saved items"),
    notices: t("التنبيهات", "Notifications"),
    about: t("من نحن", "About us"),
    membership: t("عضويتنا", "Membership"),
    contact: t("اتصل بنا", "Contact us"),
    codes: t("أكواد خصم", "Discount codes"),
  };
  const messages: Record<string, string> = {
    notices: t("لا توجد تنبيهات حالياً.", "You have no notifications."),
    about: t(
      "سوقك منصة سعودية تجمع المتاجر في مكان واحد. المنتجات والأسعار المعروضة هنا للتجربة.",
      "Souqak brings Saudi stores together. Products and prices in this preview are examples.",
    ),
    membership: t(
      "تتصفح كزائر. يمكنك حفظ المنتجات على هذا الجهاز. التسجيل غير متاح في النسخة التجريبية.",
      "You’re browsing as a guest. You can save items on this device. Registration is unavailable in this demo.",
    ),
    contact: t(
      "قنوات التواصل غير متاحة في النسخة التجريبية.",
      "Support channels are unavailable in this demo.",
    ),
    codes: t(
      "لا توجد أكواد حالياً. يمكنك تصفح الخصومات على المنتجات.",
      "There are no codes right now. Browse the offers on individual products.",
    ),
  };
  function open(name: string) {
    setPanel(name);
    dialog.current?.showModal();
  }
  async function go(url: string) {
    // A published session can expire or be cleared between a result and
    // its detail. Verify the public snapshot before using in-memory prices.
    const slug = new URL(url, location.href).searchParams.get("product");
    if (expires && slug) {
      const origin = location.href;
      const response = await fetch(
        "/api/catalog?" + new URLSearchParams({ product: slug }),
        { cache: "no-store", signal: AbortSignal.timeout(8000) },
      ).catch(() => null);
      if (location.href !== origin) return;
      if (
        !response?.ok ||
        response.headers.get("X-Catalog-Revision") !== revision
      ) {
        location.assign(url);
        return;
      }
    }
    setRestore(null);
    dialog.current?.close();
    history.replaceState(
      {
        ...history.state,
        view: { top: scrollY, focus: document.activeElement?.id },
      },
      "",
    );
    history.pushState(null, "", url);
  }
  useEffect(() => {
    const pop = (e: PopStateEvent) => {
      // A rapid Back can return to the same rendered key. Schedule a
      // restoration even when the router coalesces both URL changes.
      const view = e.state?.view;
      setRestore(
        view
          ? { ...view, key: new URLSearchParams(location.search).toString() }
          : null,
      );
      dialog.current?.close();
    };
    window.addEventListener("popstate", pop);
    history.scrollRestoration = "manual";
    return () => window.removeEventListener("popstate", pop);
  }, []);
  const key = current.toString();
  const query = id === null && !priceRange(params).invalid ? key : "";
  const results = useResults(query, initialList, revision);
  useEffect(() => {
    const modal = dialog.current;
    if (modal?.open && !modal.contains(document.activeElement)) {
      (
        modal.querySelector<HTMLButtonElement>(".feedback button") ??
        modal.querySelector<HTMLButtonElement>("button")
      )?.focus();
    }
  }, [basket.items, basket.saved]);
  useEffect(() => {
    // Only the destination render may consume the saved focus and scroll.
    if (
      restore &&
      (restore.key !== key || (query && results.list === undefined))
    )
      return;
    const invalid = main.current?.querySelector<HTMLInputElement>(
      '[aria-invalid="true"]',
    );
    if (invalid) {
      invalid.focus();
      last.current = key;
      setRestore(null);
      return;
    }
    if (!restore && last.current === key) return;
    last.current = key;
    if (!restore && document.activeElement?.id === "sort-products") return;
    if (restore) setRestore(null);
    const el =
      (restore?.focus && document.getElementById(restore.focus)) ||
      main.current;
    el?.focus({ preventScroll: true });
    window.scrollTo(0, restore?.top || 0);
  }, [key, query, results.list, restore]);
  function switchLang() {
    const next = ar ? "en" : "ar";
    document.documentElement.lang = next;
    document.documentElement.dir = ar ? "ltr" : "rtl";
    document.cookie =
      "souqak-lang=" + next + "; Path=/; SameSite=Lax; Max-Age=31536000";
    setLang(next);
  }
  const shop = { lang, basket, go, products };
  const logo = (
    <a href="/" className="logo">
      <img alt={t("سوقك", "Souqak")} src="/design/logo.svg" />
    </a>
  );
  const saved = products.filter((p) => basket.saved.includes(p.slug));
  const feedback = (
    <>
      {basket.error && (
        <p role="alert">
          {t(
            "تعذّر الوصول إلى الحفظ المحلي. قد تفقد تغييراتك عند إعادة التحميل.",
            "Device storage is unavailable. Reloading may lose changes.",
          )}
        </p>
      )}
      {basket.undo && (
        <div className="feedback">
          <span role="status">{t("تم التعديل", "Updated")}</span>
          <button onClick={basket.undo}>{t("تراجع", "Undo")}</button>
        </div>
      )}
    </>
  );
  return (
    <div
      onClick={(e) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey
        )
          return;
        const a = (e.target as Element).closest("a");
        const href = a?.getAttribute("href");
        if (href && (href.startsWith("?") || href === "/")) {
          e.preventDefault();
          go(href);
        }
      }}
    >
      <a className="skip" href="#main">
        {t("تخطّ إلى المحتوى", "Skip to content")}
      </a>
      <header>
        <div className="stripe">
          <div className="wrap between">
            <nav>
              <a href="?shop=1">{t("مول", "Mall")}</a>
              {["membership", "about", "contact", "codes"].map((k) => (
                <button key={k} onClick={() => open(k)}>
                  {titles[k]}
                </button>
              ))}
            </nav>
            <button
              className="lang"
              data-testid="language"
              onClick={switchLang}
              dir="ltr"
            >
              <img alt="" width="20" height="20" src="/design/flag.svg" />
              {ar ? "EN" : "العربية"}
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
        <div className="wrap header">
          {logo}
          <form
            role="search"
            className="search"
            key={JSON.stringify([params.get("q"), params.get("category")])}
            onSubmit={(e) => {
              e.preventDefault();
              go(formLink(e.currentTarget));
            }}
          >
            {["min", "max", "brand", "store", "rating", "sort"].map((k) => (
              <input
                type="hidden"
                key={k}
                name={k}
                value={params.get(k) || ""}
              />
            ))}
            {key && id === null ? (
              <input
                type="hidden"
                name="category"
                value={params.get("category") || ""}
              />
            ) : (
              <select
                aria-label={t("فئة البحث", "Search category")}
                name="category"
                defaultValue={params.get("category") || ""}
              >
                <option value="">{t("جميع الفئات", "All categories")}</option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c[lang]}
                  </option>
                ))}
              </select>
            )}
            <button aria-label={t("ابحث", "Search")}>
              <Search size={21} />
            </button>
            <input
              id="catalog-search"
              dir="auto"
              onKeyDown={(event) => {
                if (event.key !== "Escape" || event.nativeEvent.isComposing)
                  return;
                const heading = main.current?.querySelector<HTMLElement>(
                  ".emptySearch #results-title",
                );
                if (!heading) return;
                // Cancel an edit without clearing the applied search or adding history.
                event.preventDefault();
                event.currentTarget.value = params.get("q") ?? "";
                heading.focus();
              }}
              key={JSON.stringify(
                ["min", "max", "brand", "store", "rating"].map((k) =>
                  params.get(k),
                ),
              )}
              aria-label={t("البحث", "Search products")}
              name="q"
              type="search"
              data-testid="search"
              defaultValue={params.get("q") || ""}
              placeholder={t(
                "ابحث عن منتج أو علامة تجارية هنا",
                "Search for a product or brand",
              )}
            />
          </form>
          <div className="actions">
            <button
              className="icon"
              data-testid="cart"
              data-count={basket.count}
              aria-label={titles.cart + " (" + basket.count + ")"}
              onClick={() => open("cart")}
            >
              <img alt="" src="/design/cart.svg" />
              {basket.count > 0 && <span>{basket.count}</span>}
            </button>
            <button
              className="icon"
              aria-label={titles.notices}
              onClick={() => open("notices")}
            >
              <img alt="" src="/design/bell.svg" />
            </button>
            <button
              className="icon"
              data-testid="saved"
              aria-label={titles.saved}
              onClick={() => open("saved")}
            >
              {saved.length ? (
                <Heart fill="currentColor" size={22} />
              ) : (
                <img className="avatar" alt="" src="/design/avatar.webp" />
              )}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap" tabIndex={-1} ref={main} id="main">
        {!panel && feedback}
        {id !== null ? (
          <Detail
            shop={shop}
            key={id}
            id={id}
            enlarge={() => open("gallery")}
          />
        ) : key ? (
          <Results shop={shop} params={params} {...results} />
        ) : (
          <Home shop={shop} />
        )}
      </main>
      <Footer open={open} titles={titles} lang={lang} logo={logo} />
      <dialog
        className={panel === "gallery" ? "enlarged" : undefined}
        ref={dialog}
        aria-labelledby="panel"
        onClose={(event) => {
          // A queued close can arrive after this dialog reopened for another panel.
          if (!event.currentTarget.open) setPanel("");
        }}
      >
        <div className="between">
          <h2 id="panel">{titles[panel]}</h2>
          <button
            autoFocus
            className="icon"
            aria-label={t("إغلاق", "Close")}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {panel === "gallery" && selected ? (
          <img src={selected.image} alt={selected.name[lang]} />
        ) : panel === "cart" ? (
          <Cart basket={basket} lang={lang} products={products} />
        ) : panel === "saved" ? (
          saved.length ? (
            <Cards shop={shop} surface="saved" list={saved} />
          ) : (
            <p>{t("لم تحفظ أي منتج بعد.", "You have no saved items yet.")}</p>
          )
        ) : (
          <p>{messages[panel]}</p>
        )}
        {(panel === "cart" || panel === "saved") && (
          <DevicePrivacy basket={basket} lang={lang} />
        )}
        {panel && panel !== "gallery" && feedback}
      </dialog>
    </div>
  );
}
