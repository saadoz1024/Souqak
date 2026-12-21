"use client";
import { useContext, useState, useEffect, useLayoutEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, X, Heart, LayoutGrid, Ellipsis } from "lucide-react";
import { Choice } from "./choice";
import { SearchField } from "./search-field";
import type { Locale, Product } from "../lib/catalog";
import { visibleLabels } from "../lib/labels";
import { Cart, useBasket, DevicePrivacy } from "./basket";
import { Footer } from "./footer";
import { useResults } from "./use-results";
import { CatalogHistory, CatalogUpdate } from "./local-catalog";
import { filterProducts, hasOnlyDiscountChange, priceRange } from "../lib/filters";
import { Home } from "./home";
import { Cards, Detail, DetailImagePreview, Results, formLink } from "./products";

type CloseTouch = Pick<Touch, "identifier" | "clientX" | "clientY">;

function isCloseTap(start: CloseTouch, touch: CloseTouch) {
  return touch.identifier === start.identifier &&
    Math.hypot(touch.clientX - start.clientX, touch.clientY - start.clientY) <= 10;
}

export function Storefront({
  local,
  initialLocale,
  initialList,
  revision,
  expires,
  products,
}: {
  local?: boolean;
  initialLocale: Locale;
  initialList?: Product[];
  revision: string;
  expires?: number;
  products: Product[];
}) {
  const update = useContext(CatalogUpdate);
  if (update) ({ products, revision } = update);
  const labels = visibleLabels(products);
  const { categories } = labels;
  const categoryInfo = new Map<string, { image: string; count: number }>();
  for (const { category, image } of products) {
    const cover = categoryInfo.get(category);
    if (cover) cover.count++;
    else categoryInfo.set(category, { image, count: 1 });
  }
  const router = useRouter();
  useEffect(() => {
    if (local) return;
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
  }, [router, expires, local]);
  const [lang, setLang] = useState(initialLocale);
  const ar = lang === "ar",
    t = (a: string, e: string) => (ar ? a : e);
  const basket = useBasket(products);
  const current = useSearchParams();
  const params = new URLSearchParams(current);
  const id = params.get("product");
  const selected = products.find((p) => p.slug === id);
  const galleryProduct = selected?.image.trim() ? selected : undefined;
  const [panel, setPanel] = useState("");
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const galleryTrigger = useRef<HTMLButtonElement>(null);
  const galleryCloseTouch = useRef<CloseTouch | null>(null);
  useEffect(() => {
    if (panel === "gallery" && !galleryProduct) dialog.current?.close();
  }, [panel, galleryProduct]);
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
  const discountRead = useRef<AbortController | null>(null);
  const detailReturn = useRef<{ href: string; top: number; cardId: string } | null>(null);
  async function go(url: string, paginate = false, trigger?: HTMLAnchorElement) {
    const destination = new URL(url, location.href);
    const pageView = paginate ? { top: 0, focus: "results-title" } : null;
    const restorePage = () => {
      if (pageView) setRestore({ ...pageView, key: destination.searchParams.toString() });
    };
    // Local documents are dynamic. Native history restores the exact search
    // and never resolves a new detail from a previous client projection.
    if (local) {
      detailReturn.current = null;
      discountRead.current?.abort();
      discountRead.current = null;
      const from = new URL(location.href);
      if (paginate || hasOnlyDiscountChange(from, destination)) {
        const request = new AbortController();
        discountRead.current = request;
        const response = await fetch("/api/catalog", {
          cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
        }).catch(() => null);
        if (discountRead.current !== request || location.href !== from.href) return;
        discountRead.current = null;
        if (response?.ok && response.headers.get("X-Catalog-Revision") === revision) {
          // Keep the unapplied draft in this document only after checking its catalog.
          history.replaceState(
            {
              ...history.state,
              discountHistoryView: {
                top: scrollY,
                focus: document.activeElement?.id,
              },
            },
            "",
          );
          history.scrollRestoration = "manual";
          history.pushState(
            { discountHistoryView: pageView ?? { top: 0, focus: "main" } },
            "",
            url,
          );
          history.scrollRestoration = "manual";
          restorePage();
          return;
        }
      }
      if (
        from.search &&
        !from.searchParams.has("product") &&
        destination.searchParams.has("product") &&
        trigger?.matches('[data-testid="product-link"]') &&
        main.current?.contains(trigger)
      ) {
        detailReturn.current = { href: from.href, top: scrollY, cardId: trigger.id };
      }
      location.assign(url);
      return;
    }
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
    history.pushState(pageView ? { view: pageView } : null, "", url);
    restorePage();
  }
  useEffect(() => {
    let detailObserver: ResizeObserver | undefined;
    function stopDetailRestore() {
      detailObserver?.disconnect();
      detailObserver = undefined;
    }
    function restoreDetailView(event: PageTransitionEvent) {
      const view = detailReturn.current;
      detailReturn.current = null;
      const root = main.current;
      if (!event.persisted || view?.href !== location.href || !root) return;

      // Catalog revalidation temporarily hides Results, which collapses its scroll range.
      detailObserver = new ResizeObserver(() => {
        if (location.href !== view.href) return stopDetailRestore();
        if (!root.getClientRects().length) return;
        stopDetailRestore();
        const card = document.getElementById(view.cardId);
        if (!card || !root.contains(card)) return;
        if (document.activeElement === document.body) card.focus({ preventScroll: true });
        window.scrollTo(0, view.top);
      });
      detailObserver.observe(root);
    }
    function cancelDiscountRead() {
      discountRead.current?.abort();
      discountRead.current = null;
    }
    const pop = (e: PopStateEvent) => {
      if (local) {
        stopDetailRestore();
        detailReturn.current = null;
        cancelDiscountRead();
        // LocalCatalog restores the view after validation and the destination commit.
        if (e.state?.discountHistoryView)
          last.current = new URLSearchParams(location.search).toString();
        return;
      }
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
    if (local) {
      window.addEventListener("pagehide", cancelDiscountRead);
      window.addEventListener("pagehide", stopDetailRestore);
      window.addEventListener("pageshow", restoreDetailView);
      window.addEventListener("pointerdown", stopDetailRestore, true);
      window.addEventListener("keydown", stopDetailRestore, true);
    } else history.scrollRestoration = "manual";
    return () => {
      window.removeEventListener("popstate", pop);
      if (local) {
        window.removeEventListener("pagehide", cancelDiscountRead);
        window.removeEventListener("pagehide", stopDetailRestore);
        window.removeEventListener("pageshow", restoreDetailView);
        window.removeEventListener("pointerdown", stopDetailRestore, true);
        window.removeEventListener("keydown", stopDetailRestore, true);
        stopDetailRestore();
        cancelDiscountRead();
      }
    };
  }, [local]);
  const key = current.toString();
  const query = id === null && !priceRange(params).invalid ? key : "";
  const fetched = useResults(update ? "" : query, initialList, revision);
  const results =
    update && query
      ? { ...fetched, list: filterProducts(products, params) }
      : fetched;
  const catalogHistory = useContext(CatalogHistory);
  const committedKey = query && !Array.isArray(results.list) ? null : key;
  useLayoutEffect(() => {
    catalogHistory?.commit(committedKey);
  }, [catalogHistory, committedKey]);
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
  const added = basket.added;
  const addedProduct = added && products.find((p) => p.slug === added.slug);
  const inlineFeedback = !panel && addedProduct &&
    selected?.slug === addedProduct.slug;
  const addFeedback = useRef<HTMLDivElement>(null);
  const shownAddition = useRef<typeof added>(undefined);
  useEffect(() => {
    if (!inlineFeedback || shownAddition.current === added) return;
    shownAddition.current = added;
    addFeedback.current?.scrollIntoView({ block: "nearest" });
  }, [added, inlineFeedback]);

  const storageWarning = basket.error && (
    <p role="alert">
      {t(
        "تعذّر الوصول إلى الحفظ المحلي. قد تفقد تغييراتك عند إعادة التحميل.",
        "Device storage is unavailable. Reloading may lose changes.",
      )}
    </p>
  );
  const feedback = (
    <div
      className={basket.undo ? "feedback" : undefined}
      ref={inlineFeedback ? addFeedback : undefined}
      style={addedProduct && {
        maxWidth: inlineFeedback ? "100%" : "calc(100% - 24px)",
        whiteSpace: "normal",
        overflowWrap: "anywhere",
        ...(inlineFeedback && {
          position: "static",
          transform: "none",
          width: "fit-content",
          marginBlockStart: "8px",
          scrollMarginBlockEnd: "8px",
        }),
      }}
    >
      <span role="status" aria-atomic="true">
        {basket.undo &&
          (added && addedProduct ? (
            <span key={`${added.slug}:${added.total}`}>
              {t("أُضيف إلى السلة", "Added")} <bdi>{added.quantity.toLocaleString(lang)} ×</bdi>{" "}
              <bdi>{addedProduct.name[lang]}</bdi>{ar ? "." : " to your cart."}
            </span>
          ) : (
            t("تم التعديل", "Updated")
          ))}
      </span>
      {basket.undo && (
        <button onClick={basket.undo}>{t("تراجع", "Undo")}</button>
      )}
    </div>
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
        if (a && href && (href.startsWith("?") || href === "/")) {
          e.preventDefault();
          go(href, false, a);
        }
      }}
    >
      <a className="skip" href="#main">
        {t("تخطّ إلى المحتوى", "Skip to content")}
      </a>
      <header>
        <div className="stripe">
          <div className="wrap between">
            <nav aria-label={t("روابط سوقك", "Souqak links")}>
              <a href="/dashboards" className="dashboardLink">
                <LayoutGrid size={16} aria-hidden="true" />
                {t("لوحات التحكم", "Dashboards")}
              </a>
              <a
                href="/supplier/home"
                aria-label={t("لوحة المورّد", "Supplier dashboard")}
              >
                {t("المورّد", "Supplier")}
              </a>
              <a href="?shop=1">{t("مول", "Mall")}</a>
              <div
                className="navExtras"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget))
                    setMore(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && more) {
                    e.preventDefault();
                    setMore(false);
                    moreButton.current?.focus();
                  }
                }}
              >
                <button
                  type="button"
                  className="navMore"
                  ref={moreButton}
                  data-testid="more-links"
                  aria-label={t("المزيد من الروابط", "More links")}
                  aria-controls="extra-links"
                  aria-expanded={more}
                  onClick={() => setMore(!more)}
                >
                  <Ellipsis size={20} aria-hidden="true" />
                </button>
                <div id="extra-links">
                  {["membership", "about", "contact", "codes"].map((k) => (
                    <button
                      type="button"
                      key={k}
                      onClick={() => {
                        if (more) {
                          moreButton.current?.focus();
                          setMore(false);
                        }
                        open(k);
                      }}
                    >
                      {titles[k]}
                    </button>
                  ))}
                </div>
              </div>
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
            {["min", "max", "brand", "store", "rating", "discount", "sort"].map((k) => (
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
              <div className="searchCategory">
                <Choice
                  id="catalog-category"
                  categoryInfo={categoryInfo}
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
                </Choice>
              </div>
            )}
            <SearchField
              revision={revision}
              discount={params.get("discount") ?? ""}
              key={JSON.stringify(
                ["min", "max", "brand", "store", "rating"].map((k) =>
                  params.get(k),
                ),
              )}
              main={main}
              applied={params.get("q") ?? ""}
              lang={lang}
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
              <Heart
                aria-hidden="true"
                fill={saved.length ? "currentColor" : "none"}
                size={22}
              />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap" tabIndex={-1} ref={main} id="main">
        {!panel && storageWarning}
        {!panel && !selected && feedback}
        {id !== null ? (
          <Detail
            shop={shop}
            key={id}
            id={id}
            basketFeedback={!panel && selected && feedback}
            enlarge={(trigger) => {
              galleryTrigger.current = trigger;
              open("gallery");
            }}
          />
        ) : key ? (
          <Results
            shop={shop}
            params={params}
            onPage={(href) => void go(href, true)}
            onClearDiscount={local ? go : undefined}
            {...results}
            retry={() => {
              catalogHistory?.noteRetryFocus();
              results.retry();
            }}
          />
        ) : local ? (
          <section className="block offers">
            <h1>{t("المنتجات", "Products")}</h1>
            {products.length ? (
              <Cards shop={shop} list={products} surface="results" />
            ) : (
              <p role="status">
                {t(
                  "لا توجد منتجات متاحة حالياً.",
                  "No products are available right now.",
                )}
              </p>
            )}
          </section>
        ) : (
          <Home shop={shop} />
        )}
      </main>
      <Footer
        labels={local ? labels : undefined}
        open={open}
        titles={titles}
        lang={lang}
        logo={logo}
      />
      <dialog
        className={
          panel === "gallery"
            ? "enlarged"
            : panel === "cart" || panel === "saved"
              ? "collection"
              : undefined
        }
        ref={dialog}
        aria-labelledby="panel"
        onTouchStartCapture={panel === "gallery" ? (event) => {
          if (event.touches.length > 1) galleryCloseTouch.current = null;
        } : undefined}
        onClose={(event) => {
          // A queued close can arrive after this dialog reopened for another panel.
          if (event.currentTarget.open) return;
          if (panel === "gallery") {
            galleryTrigger.current?.focus({ preventScroll: true });
            galleryTrigger.current = null;
            galleryCloseTouch.current = null;
          }
          setPanel("");
        }}
      >
        <div className="between">
          <h2 id="panel">{titles[panel]}</h2>
          <button
            autoFocus
            className="icon"
            aria-label={t("إغلاق", "Close")}
            onTouchStart={panel === "gallery" ? (event) => {
              const touch = event.changedTouches[0];
              galleryCloseTouch.current = event.touches.length === 1 ? touch : null;
            } : undefined}
            onTouchMove={panel === "gallery" ? (event) => {
              const start = galleryCloseTouch.current;
              if (start && !isCloseTap(start, event.changedTouches[0])) galleryCloseTouch.current = null;
            } : undefined}
            onTouchCancel={panel === "gallery" ? () => {
              galleryCloseTouch.current = null;
            } : undefined}
            onTouchEnd={panel === "gallery" ? (event) => {
              const start = galleryCloseTouch.current;
              galleryCloseTouch.current = null;
              if (event.touches.length > 0) return;

              // Chromium can deliver a tap during a fling without synthesizing a click.
              // Handle the completed touch and suppress a compatibility click if one would follow.
              if (event.cancelable) event.preventDefault();
              const touch = event.changedTouches[0];
              const button = event.currentTarget;
              if (start && event.changedTouches.length === 1 && isCloseTap(start, touch) &&
                button.contains(button.ownerDocument.elementFromPoint(touch.clientX, touch.clientY))) {
                dialog.current?.close();
              }
            } : undefined}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {panel === "gallery" && galleryProduct ? (
          <DetailImagePreview
            key={JSON.stringify([galleryProduct.slug, galleryProduct.image])}
            p={galleryProduct}
            lang={lang}
          />
        ) : panel === "cart" || panel === "saved" ? (
          <div className="collectionBody" key={panel}>
            {panel === "cart" ? (
              <Cart basket={basket} lang={lang} products={products} />
            ) : saved.length ? (
              <Cards shop={shop} surface="saved" list={saved} />
            ) : (
              <p className="collectionEmpty">
                <Heart size={32} aria-hidden="true" />
                {t("لم تحفظ أي منتج بعد.", "You have no saved items yet.")}
              </p>
            )}
            <DevicePrivacy basket={basket} lang={lang} />
          </div>
        ) : (
          <p>{messages[panel]}</p>
        )}
        {panel && panel !== "gallery" && (
          <>
            {storageWarning}
            {feedback}
          </>
        )}
      </dialog>
    </div>
  );
}
