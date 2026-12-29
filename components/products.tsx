import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, Heart, LayoutGrid, List, LoaderCircle, RotateCw, Star, ShoppingBag } from "lucide-react";
import type { Product, Locale } from "../lib/catalog";
import {
  filterProducts,
  minimumRating,
  orderBy,
  priceRange,
  selectedDiscount,
} from "../lib/filters";
import { Check, Expand, SlidersHorizontal, Zap } from "lucide-react";
import { paginateResults, pageNumbers, resultPageHref } from "../lib/search-pagination";
import { selectedBrand, visibleLabels } from "../lib/labels";
import { filterLink, selectedSpecs, type SpecFilters } from "../lib/spec-filters";
import { money, Quantity, LimitButton, type Basket } from "./basket";
import { ProductWarnings } from "./product-warnings";
import {
  AppliedFilters,
  BrandFilter,
  DiscountFilter,
  RatingFilter,
  SpecFilter,
} from "./result-filters";
import { PriceFilter } from "./price-filter";
import { Choice } from "./choice";
import { CompareButton, ProductCompare } from "./product-compare";
import { ProductShare } from "./product-share";
import styles from "./product-cards.module.css";
import "./website.css";

export type Shop = {
  products: Product[];
  lang: Locale;
  basket: Basket;
  go: (url: string) => void;
};
type Presentation = "grid" | "list";

function Save({ p, shop }: { p: Product; shop: Shop }) {
  const { basket, lang } = shop;
  const saved = basket.saved.includes(p.slug);
  return (
    <button
      type="button"
      className="save icon"
      aria-label={(lang === "ar" ? "المفضلة " : "Favorite ") + p.name[lang]}
      aria-pressed={saved}
      onClick={() => basket.toggle(p.slug)}
    >
      <Heart size={21} fill={saved ? "currentColor" : "none"} />
    </button>
  );
}
function Price({ p, lang }: { p: Product; lang: Locale }) {
  return (
    <div className="price">
      <bdi data-testid="product-price" data-halalas={p.priceHalalas}>
        {money(p.priceHalalas, lang)}
      </bdi>{" "}
      {p.originalHalalas > p.priceHalalas && <del>
        <bdi>{money(p.originalHalalas, lang)}</bdi>
      </del>}
    </div>
  );
}
export function Cards({
  shop,
  list,
  surface = "section",
  presentation = "grid",
}: {
  shop: Shop;
  list: Product[];
  surface?: "section" | "results" | "saved";
  presentation?: Presentation;
}) {
  const Title = surface === "results" ? "h2" : "h3";
  const { lang, basket } = shop,
    ar = lang === "ar";
  const { stores } = visibleLabels(list);
  const quantityPrefix = useId();
  const [selection, setSelection] = useState<string[]>([]);
  const canCompare = surface === "results" && list.length > 1;
  const first = list.find((item) => item.slug === selection[0]);
  const second = list.find((item) => item.slug === selection[1]);
  return (
    <div className={`cards ${styles.grid}`} data-presentation={presentation}>
      {list.map((p) => {
        const n = basket.items[p.slug] || 0;
        const quantityId = n > 0 ? `${quantityPrefix}-${p.slug}` : undefined;
        const seller = stores.find((store) => store.slug === p.store)?.[lang];
        const cartLabel = n >= 99
          ? ar ? "وصلت للحد الأقصى" : "Cart limit reached"
          : ar ? "أضف إلى السلة" : "Add to cart";
        return (
          <article key={p.slug} className={styles.card}>
            <a
              className={styles.link}
              id={(surface === "saved" ? "saved-item-" : "item-") + p.slug}
              data-testid="product-link"
              href={"?product=" + p.slug}
            >
              <div className={`photo ${styles.photo}`}>
                <img loading="lazy" src={p.image} alt="" />
                {p.originalHalalas > p.priceHalalas && (
                  <span className="badge">
                    <span className={styles.sr}>{ar ? "خصم " : "Discount "}</span>
                    <bdi dir="ltr">−{Math.round(100 * (1 - p.priceHalalas / p.originalHalalas))}%</bdi>
                  </span>
                )}
              </div>
              <div className={`summary ${styles.summary}`}>
                <Title><bdi>{p.name[lang]}</bdi></Title>
                <span className="between">
                  <bdi>{p.brand}</bdi>
                  {p.rating > 0 && (
                    <span
                      className={`rating ${styles.rating}`}
                      role="img"
                      aria-label={ar ? `التقييم ${p.rating} من 5` : `Rating ${p.rating} out of 5`}
                    >
                      <Star size={13} fill="currentColor" aria-hidden="true" />
                      {p.rating}
                    </span>
                  )}
                </span>
                {seller && (
                  <span className={styles.seller}>
                    {ar ? "يُباع بواسطة" : "Sold by"} <bdi>{seller}</bdi>
                  </span>
                )}
              </div>
            </a>
            <Save p={p} shop={shop} />
            <div className={`purchase ${styles.purchase}`}>
              <Price p={p} lang={lang} />
              <div className={styles.cartAction}>
                <LimitButton
                  type="button"
                  className={`primary ${styles.buy}`}
                  disabled={n >= 99}
                  aria-label={`${cartLabel} ${p.name[lang]}`}
                  aria-describedby={quantityId}
                  onClick={() => basket.quantity(p.slug, n + 1)}
                >
                  <ShoppingBag size={16} aria-hidden="true" />
                  <span>{cartLabel}</span>
                </LimitButton>
                {quantityId && (
                  <span className={styles.cartQuantity} id={quantityId}>
                    <span className={styles.sr}>{ar ? "في السلة: " : "In cart: "}</span>
                    <bdi dir="ltr">{n}</bdi>
                  </span>
                )}
              </div>
            </div>
            {canCompare && (
              <CompareButton
                product={p}
                lang={lang}
                first={first}
                onSelect={() => setSelection(
                  first?.slug === p.slug ? [] : first ? [first.slug, p.slug] : [p.slug],
                )}
              />
            )}
          </article>
        );
      })}
      {canCompare && (
        <span className={styles.sr} role="status">
          {first && !second && (ar
            ? `اختر منتجاً آخر لمقارنته مع ${first.name.ar}`
            : `Select another product to compare with ${first.name.en}`)}
        </span>
      )}
      {canCompare && first && second && (
        <ProductCompare
          pair={[first, second]}
          lang={lang}
          onClose={() => setSelection([])}
        />
      )}
    </div>
  );
}
export function formLink(form: HTMLFormElement) {
  return filterLink(new FormData(form).entries());
}

function EmptyRecovery({
  ar,
  filtered,
  query,
  href,
}: {
  ar: boolean;
  filtered: boolean;
  query: string;
  href: string;
}) {
  const hint = filtered
    ? ar
      ? "جرّب إزالة الفلاتر أو عدّل كلمات البحث."
      : "Try removing filters or changing your search terms."
    : ar
      ? "تأكّد من الإملاء أو جرّب كلمات أقل."
      : "Check the spelling or try fewer words.";
  return (
    <>
      <p>{hint}</p>
      <a
        id="empty-recovery"
        data-testid="reset"
        className="recover"
        href={href}
      >
        {filtered
          ? ar
            ? "إعادة ضبط الفلاتر"
            : "Reset filters"
          : ar
            ? "مسح البحث وعرض الكل"
            : "Clear search and show all"}
      </a>
      <button
        type="button"
        data-testid="edit-search"
        className="text"
        onClick={() => {
          const input = document.getElementById("catalog-search");
          if (input instanceof HTMLInputElement) {
            input.focus();
            input.select();
          }
        }}
      >
        {query
          ? ar
            ? "تعديل البحث"
            : "Edit search"
          : ar
            ? "بحث جديد"
            : "New search"}
      </button>
    </>
  );
}

export function Results({
  shop,
  params,
  list,
  specs,
  retry,
  onClearDiscount,
}: {
  shop: Shop;
  params: URLSearchParams;
  list: Product[] | null | undefined;
  specs?: SpecFilters;
  retry: () => void;
  onClearDiscount?: (url: string) => void;
}) {
  const { products, lang, go } = shop,
    ar = lang === "ar";
  const { categories, stores } = visibleLabels(products);
  const get = (name: string) => params.get(name) || "";
  const { invalid } = priceRange(params);
  const sort = orderBy(params);
  const brand = selectedBrand(products, get("brand"));
  const discount = selectedDiscount(params);
  const chosenSpecs = selectedSpecs(params);
  const unknown = {
    store: !!get("store") && !stores.some((s) => s.slug === get("store")),
    category:
      !!get("category") && !categories.some((c) => c.slug === get("category")),
    brand: !!get("brand").trim() && !brand,
    rating: Number.isNaN(minimumRating(params)),
    discount: discount === null,
  };
  const badFilter = Object.values(unknown).some(Boolean);
  const empty = !invalid && !badFilter && list?.length === 0;
  const pagination = list ? paginateResults(list, get("page")) : null;
  const query = get("q");
  const filterKeys = ["store", "brand", "category", "min", "max", "rating", "discount"];
  const filtered = chosenSpecs.length > 0 ||
    filterKeys.some((key) => get(key).trim() !== "");
  const recovery = new URLSearchParams();
  if (filtered && query.trim()) recovery.set("q", query);
  if (filtered && sort) recovery.set("sort", sort);
  const resetHref = "?" + (recovery.toString() || "shop=1");
  const catalogEmpty = empty && products.length === 0;
  const centered = empty && (catalogEmpty || !!query.trim() || !filtered);
  // The numbers of the other filters count only what the chosen specifications leave.
  const matching = chosenSpecs.length && specs?.matching ? new Set(specs.matching) : null;
  const inSpecs = matching ? products.filter((p) => matching.has(p.slug)) : products;
  const facet = (exclude: "price" | "brand" | "rating" | "discount") =>
    (invalid && exclude !== "price") || badFilter || list === null
      ? []
      : filterProducts(inSpecs, params, exclude);
  const [show, setShow] = useState(false);
  const [presentation, setPresentation] = useState<Presentation>("grid");
  const expanded = show || invalid || badFilter;
  const unavailable = ar ? "غير متاح" : "Unavailable";
  const sorted = (value: string) => {
    // Apply updates history before the router publishes its next render.
    const next = new URLSearchParams(location.search);
    next.set("sort", value);
    next.delete("page");
    go("?" + next);
  };
  return (
    <section className={centered ? "results emptyPage" : "results"}>
      <aside hidden={centered}>
        <div className="between">
          <h2>{ar ? "فلتر" : "Filters"}</h2>
          <button
            type="button"
            className="filterSwitch outline"
            id="toggle-filters"
            data-testid="filter-switch"
            aria-controls="filter-fields"
            aria-expanded={expanded}
            onClick={() => setShow(!expanded)}
            disabled={invalid || badFilter}
          >
            <SlidersHorizontal size={18} />
            {ar ? "فلتر" : "Filters"}
          </button>
          {!empty && (
            <a data-testid="reset" className="text" href={resetHref}>
              {filtered
                ? ar
                  ? "إعادة ضبط الفلاتر"
                  : "Reset filters"
                : ar
                  ? "إعادة ضبط"
                  : "Reset all"}
            </a>
          )}
        </div>
        <form
          key={JSON.stringify([...["q", ...filterKeys].map(get), ...chosenSpecs])}
          id="filter-fields"
          className={expanded ? "filter expanded" : "filter"}
          method="get"
          onSubmit={(e) => {
            e.preventDefault();
            const url = formLink(e.currentTarget);
            setShow(false);
            if (url === location.search) {
              if (show) document.getElementById("toggle-filters")?.focus();
              return;
            }
            go(url);
          }}
        >
          <input type="hidden" name="q" value={get("q")} />
          <input type="hidden" name="sort" value={sort || ""} />
          <PriceFilter
            lang={lang}
            params={params}
            available={facet("price")}
            matches={list}
          />
          <BrandFilter
            lang={lang}
            initial={brand ?? get("brand")}
            unknown={unknown.brand}
            list={facet("brand")}
          />
          <RatingFilter
            lang={lang}
            initial={get("rating")}
            unknown={unknown.rating}
            list={facet("rating")}
          />
          <DiscountFilter
            lang={lang}
            initial={discount}
            list={facet("discount")}
          />
          <div className="filterChoice">
            <label htmlFor="filter-category">{ar ? "القسم" : "Category"}</label>
            <Choice
              id="filter-category"
              aria-label={ar ? "القسم" : "Category"}
              aria-invalid={unknown.category}
              aria-describedby={unknown.category ? "filter-error" : undefined}
              name="category"
              defaultValue={get("category")}
            >
              {unknown.category && (
                <option disabled value={get("category")}>
                  {unavailable}
                </option>
              )}
              <option value="">{ar ? "كل الأقسام" : "All categories"}</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c[lang]}
                </option>
              ))}
            </Choice>
          </div>
          <div className="filterChoice">
            <label htmlFor="filter-store">{ar ? "المتجر" : "Store"}</label>
            <Choice
              id="filter-store"
              aria-label={ar ? "المتجر" : "Store"}
              aria-invalid={unknown.store}
              aria-describedby={unknown.store ? "filter-error" : undefined}
              name="store"
              defaultValue={get("store")}
            >
              {unknown.store && (
                <option disabled value={get("store")}>
                  {unavailable}
                </option>
              )}
              <option value="">{ar ? "جميع المتاجر" : "All stores"}</option>
              {stores.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s[lang]}
                </option>
              ))}
            </Choice>
          </div>
          <SpecFilter
            lang={lang}
            groups={specs?.groups ?? []}
            chosen={chosenSpecs}
          />
          {badFilter && (
            <p id="filter-error" role="alert">
              {ar
                ? "أحد الفلاتر غير متاح. اختر قيمة أخرى أو أعد الضبط."
                : "A filter is unavailable. Choose another value or reset the filters."}
            </p>
          )}
          <button className="primary">
            {ar ? "تطبيق الفلاتر" : "Apply filters"}
          </button>
        </form>
      </aside>
      <div
        className={empty ? "emptySearch" : undefined}
        data-testid={empty ? "empty" : undefined}
      >
        <div className={empty ? "emptyHeading" : `between sort ${styles.toolbar}`}>
          {empty && (
            <span className="emptySymbol" aria-hidden="true">
              <img src="/design/search.svg" alt="" />
            </span>
          )}
          <h1
            id="results-title"
            data-testid="result-status"
            tabIndex={-1}
            aria-live="polite"
            aria-atomic="true"
          >
            {empty ? (
              <>
                {catalogEmpty
                  ? ar
                    ? "لا توجد منتجات متاحة حاليًا"
                    : "No products are available right now"
                  : ar
                    ? "لم نجد نتائج"
                    : "No results"}
                {!catalogEmpty && query.trim() && (
                  <>
                    {ar ? " لـ «" : " for “"}
                    <bdi dir="auto">{query}</bdi>
                    {ar ? "»" : "”"}
                  </>
                )}
                <span className="emptyCount"> ({list.length})</span>
              </>
            ) : (
              <>
                {ar ? "نتائج البحث" : "Results"}{" "}
                {list && !badFilter && !invalid && (
                  <bdi className={styles.resultCount}>({list.length})</bdi>
                )}
              </>
            )}
          </h1>
          <div className={styles.toolbarActions} hidden={empty}>
            <button
              type="button"
              className="outline"
              id="offers-only"
              aria-pressed={!!discount}
              onClick={() => {
                const next = new URLSearchParams(location.search);
                if (selectedDiscount(next)) next.delete("discount");
                else next.set("discount", "any");
                next.delete("page");
                go("?" + (next.toString() || "shop=1"));
              }}
            >
              {discount ? (
                <Check size={17} aria-hidden="true" />
              ) : (
                <Zap size={17} aria-hidden="true" />
              )}
              {ar ? "العروض فقط" : "Offers only"}
            </button>
            <Choice
              hidden={empty}
              className={styles.sortChoice}
              aria-label={ar ? "ترتيب حسب" : "Sort by"}
              id="sort-products"
              data-testid="sort"
              value={sort || ""}
              onChange={(e) => sorted(e.target.value)}
            >
              <option value="">{ar ? "الأهمية" : "Relevance"}</option>
              <option value="price-asc">
                {ar ? "الأقل سعراً" : "Lowest price"}
              </option>
              <option value="price-desc">
                {ar ? "الأعلى سعراً" : "Highest price"}
              </option>
              <option value="rating">
                {ar ? "أعلى تقييم" : "Highest rated"}
              </option>
            </Choice>
            {list && list.length > 0 && !badFilter && !invalid && (
              <div className={styles.viewSwitch} role="group" aria-label={ar ? "عرض المنتجات" : "Product view"}>
                <button
                  type="button"
                  aria-label={ar ? "عرض شبكي" : "Grid view"}
                  aria-pressed={presentation === "grid"}
                  onClick={() => setPresentation("grid")}
                >
                  <LayoutGrid size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={ar ? "عرض قائمة" : "List view"}
                  aria-pressed={presentation === "list"}
                  onClick={() => setPresentation("list")}
                >
                  <List size={20} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
        {(!empty || discount || chosenSpecs.length > 0) && !invalid && !badFilter && (
          <AppliedFilters
            lang={lang}
            params={params}
            products={products}
            specs={specs}
            onClearDiscount={onClearDiscount}
          />
        )}
        {invalid || badFilter ? null : list === undefined ? (
          <p className="catalogNotice" data-testid="loading" role="status">
            <LoaderCircle size={24} aria-hidden="true" />
            {ar ? "جارٍ تحميل المنتجات…" : "Loading products…"}
          </p>
        ) : list === null ? (
          <div className="catalogNotice" role="alert">
            <CircleAlert size={24} aria-hidden="true" />
            <p>
              {ar
                ? "تعذّر تحميل المنتجات. حاول مرة أخرى."
                : "Products could not load. Try again."}
            </p>
            <button
              className="outline"
              data-testid="retry"
              onClick={() => {
                document
                  .getElementById("results-title")
                  ?.focus({ preventScroll: true });
                retry();
              }}
            >
              <RotateCw size={17} aria-hidden="true" />
              {ar ? "إعادة المحاولة" : "Retry"}
            </button>
          </div>
        ) : pagination?.items.length ? (
          <>
            <Cards
              key={pagination.items.map((product) => product.slug).join(",")}
              surface="results"
              presentation={presentation}
              list={pagination.items}
              shop={shop}
            />
            {pagination.pages > 1 && (
              <ResultPages ar={ar} params={params} page={pagination.page} pages={pagination.pages} />
            )}
          </>
        ) : catalogEmpty ? (
          <p>{ar ? "جرّب زيارة المتجر لاحقًا." : "Please check back later."}</p>
        ) : (
          <EmptyRecovery
            ar={ar}
            query={query}
            filtered={filtered}
            href={resetHref}
          />
        )}
      </div>
    </section>
  );
}
function ResultPages({ ar, params, page, pages }: {
  ar: boolean;
  params: URLSearchParams;
  page: number;
  pages: number;
}) {
  // Back returns the keyboard focus to the link that was used, and finds it by its id.
  const step = (id: string, target: number, children: ReactNode) => target < 1 || target > pages
    ? <a className={styles.pageStep} role="link" aria-disabled="true">{children}</a>
    : <a id={id} className={styles.pageStep} href={resultPageHref(params, target)}>{children}</a>;
  // W031's arrow. It points to the outer edge, so it turns with the direction of reading.
  const arrow = (left: boolean) => (
    <svg width="10" height="8" viewBox="0 0 10 8" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
      <path d="M10 4.65H1M3.7 1.45 .9 4.65l2.8 3.1" transform={left ? undefined : "matrix(-1 0 0 1 10 0)"} />
    </svg>
  );
  return (
    <nav className={styles.resultPages} aria-label={ar ? "صفحات النتائج" : "Result pages"}>
      {step("results-previous", page - 1, <>{arrow(!ar)}{ar ? "السابق" : "Previous"}</>)}
      <div className={styles.pageNumbers}>
        {pageNumbers(page, pages).map((number, index) => !number
          ? <span key={"gap-" + index} aria-hidden="true">...</span>
          : number === page
            ? <span key={number} aria-current="page">{number}</span>
            : <a key={number} id={"results-page-" + number} href={resultPageHref(params, number)}>{number}</a>)}
      </div>
      {step("results-next", page + 1, <>{ar ? "التالي" : "Next"}{arrow(ar)}</>)}
    </nav>
  );
}

function imageUnavailable(lang: Locale) {
  return lang === "ar" ? "صورة المنتج غير متاحة" : "Product image unavailable";
}

function DetailGallery({
  p,
  shop,
  enlarge,
}: {
  p: Product;
  shop: Shop;
  enlarge: (trigger: HTMLButtonElement) => void;
}) {
  const [imageState, setImageState] = useState<"loading" | "loaded" | "failed">("loading");
  const src = p.image.trim();
  return (
    <div className="gallery">
      {src && imageState !== "failed" ? (
        <img
          ref={(image) => {
            if (image?.complete) setImageState(image.naturalWidth ? "loaded" : "failed");
          }}
          src={src}
          alt={p.name[shop.lang]}
          onLoad={() => setImageState("loaded")}
          onError={() => setImageState("failed")}
        />
      ) : (
        <p className="detailImageUnavailable">{imageUnavailable(shop.lang)}</p>
      )}
      <Save shop={shop} p={p} />
      {src && imageState === "loaded" && (
        <button
          type="button"
          data-testid="enlarge"
          aria-label={shop.lang === "ar" ? "تكبير الصورة" : "Enlarge image"}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            enlarge(event.currentTarget);
          }}
          className="icon enlarge"
        >
          <Expand aria-hidden="true" size={20} />
        </button>
      )}
    </div>
  );
}

export function DetailImagePreview({ p, lang }: { p: Product; lang: Locale }) {
  const ar = lang === "ar";
  const [zoomed, setZoomed] = useState(false);
  const [failed, setFailed] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const id = useId();
  const zoomLabel = ar ? "تكبير" : "Zoom in";
  const resetLabel = ar ? "إعادة ضبط التكبير" : "Reset zoom";

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    // Start at the middle of the image in either reading direction.
    const centerY = (element.scrollHeight - element.clientHeight) / 2;
    const centerX = (element.scrollWidth - element.clientWidth) / 2;
    element.scrollTop = zoomed ? centerY : 0;
    element.scrollLeft = zoomed ? centerX * (ar ? -1 : 1) : 0;
  }, [ar, zoomed]);

  if (failed) return <p role="status">{imageUnavailable(lang)}</p>;

  return (
    <div className="detailImagePreview">
      <button
        type="button"
        className="outline"
        aria-controls={id}
        onClick={() => setZoomed(!zoomed)}
      >
        {zoomed ? resetLabel : zoomLabel}
      </button>
      <div
        id={id}
        ref={viewport}
        className="detailImageViewport"
        role="region"
        aria-label={ar ? "معاينة صورة المنتج" : "Product image preview"}
        tabIndex={zoomed ? 0 : -1}
        data-zoomed={zoomed}
      >
        <img src={p.image.trim()} alt={p.name[lang]} onError={() => setFailed(true)} />
      </div>
    </div>
  );
}

export function Detail({
  shop,
  id,
  enlarge,
  basketFeedback,
  shareOrigin,
}: {
  shop: Shop;
  id: string;
  enlarge: (trigger: HTMLButtonElement) => void;
  basketFeedback: React.ReactNode;
  shareOrigin?: string;
}) {
  const { lang, products, basket } = shop,
    ar = lang === "ar";
  const [n, set] = useState(1);
  const [panel, setPanel] = useState<"about" | "specs" | "warnings">("about");
  const specs = panel === "specs";
  const { categories, stores } = visibleLabels(products);
  const p = products.find((p) => p.slug === id);
  if (!p)
    return (
      <section data-testid="unavailable">
        <h1>{ar ? "المنتج غير متاح" : "Product unavailable"}</h1>
        <a className="outline" href="?shop=1">
          {ar ? "كل المنتجات" : "Browse products"}
        </a>
      </section>
    );
  const count = basket.items[id] || 0,
    max = 99 - count;
  const similar = products
    .filter((x) => x.slug !== id)
    .sort(
      (x, y) =>
        Number(y.category === p.category) - Number(x.category === p.category),
    )
    .slice(0, 4);
  return (
    <>
      <section className="detail">
        <DetailGallery key={p.image} p={p} shop={shop} enlarge={enlarge} />
        <div className="info">
          <h1 data-testid="product-title">{p.name[lang]}</h1>
          {shareOrigin && <ProductShare origin={shareOrigin} product={p} lang={lang} />}
          <Price p={p} lang={lang} />
          {p.rating > 0 && <span className="rating">
            <Star fill="currentColor" size={20} />
            {p.rating} / 5
          </span>}
          <p>
            {ar ? "العلامة التجارية" : "Brand"} · <bdi>{p.brand}</bdi>
          </p>
          <div className="between">
            <b>{ar ? "الكمية" : "Quantity"}</b>
            <Quantity
              lang={lang}
              n={Math.min(n, max || 1)}
              max={max}
              set={set}
            />
          </div>
          <LimitButton
            className="primary"
            data-testid="add-cart"
            disabled={!max}
            onClick={() => {
              basket.add(id, Math.min(n, max));
              set(1);
            }}
          >
            <ShoppingBag size={20} />
            {!max
              ? ar
                ? "وصلت للحد الأقصى"
                : "Cart limit reached"
              : ar
                ? "أضف إلى السلة"
                : "Add to cart"}
          </LimitButton>
          {basketFeedback}
          <h2>{ar ? "عن المتجر" : "Sold by"}</h2>
          <a id="product-store" className="merchant" href={"?store=" + p.store}>
            <img alt="" src={p.store === "clay-house" ? p.image : "/design/" + p.store + ".webp"} />
            {stores.find((s) => s.slug === p.store)?.[lang]}
          </a>
        </div>
        <div className="information">
          <div className="tabs">
            <button
              aria-pressed={panel === "about"}
              onClick={() => setPanel("about")}
            >
              {ar ? "حول المنتج" : "About this product"}
            </button>
            <button
              data-testid="specs"
              aria-pressed={specs}
              onClick={() => setPanel("specs")}
            >
              {ar ? "المواصفات" : "Specifications"}
            </button>
            <button
              type="button"
              aria-pressed={panel === "warnings"}
              onClick={() => setPanel("warnings")}
            >
              {ar ? "تحذيرات" : "Warnings"}
            </button>
          </div>
          {specs ? (
            <>
              <dl>
                <dt>{ar ? "العلامة التجارية" : "Brand"}</dt>
                <dd>
                  <bdi>{p.brand}</bdi>
                </dd>
                <dt>{ar ? "القسم" : "Category"}</dt>
                <dd>{categories.find((c) => c.slug === p.category)?.[lang]}</dd>
                <dt>{ar ? "المتجر" : "Store"}</dt>
                <dd>{stores.find((s) => s.slug === p.store)?.[lang]}</dd>
              </dl>
              <p>
                {ar
                  ? "لا تتوفر مواصفات تفصيلية لهذا المنتج."
                  : "No detailed specifications are available for this product."}
              </p>
            </>
          ) : (
            panel === "warnings" ? (
              <ProductWarnings lang={lang} />
            ) : (
              <p>{p.description[lang]}</p>
            )
          )}
        </div>
      </section>
      <section className="block">
        <h2>{ar ? "عناصر مشابهة" : "Similar items"}</h2>
        <Cards list={similar} shop={shop} />
      </section>
    </>
  );
}
