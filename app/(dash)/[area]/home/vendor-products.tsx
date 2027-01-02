import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Eye, ImageOff, Search } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { countProducts } from "../../../../lib/count";
import { productReviewStep } from "../../../../lib/product-review";
import { localProductReview } from "../../../../lib/server/local-product-review";
import { findProducts, type FoundProducts } from "../../../../lib/server/products";
import { readProductChoice } from "../../../../lib/server/vendor-product-choice";
import { mayExportProducts } from "../../../../lib/server/vendor-product-export";
import { money } from "../../../../lib/supplier-format";
import page from "./vendor-notifications.module.css";
import { openVendorPage, storeOf, vendorLang, type VendorQuery } from "./vendor-page";
import { ProductChoiceBar, ProductChoiceField, ProductChoiceLink, ProductChoices, ProductExportActions, ProductTick } from "./vendor-product-choice";
import { numbersIn, withChoice, writtenChoice } from "./vendor-product-choice-address";
import { openProduct, ProductLink } from "./vendor-product-details";
import { VendorProductSummary } from "./vendor-product-summary";
import { VendorProductReview } from "./vendor-product-review";
import own from "./vendor-products.module.css";

export const statuses = {
  published: { ar: "منشور", en: "Published" },
  waiting: { ar: "بانتظار الموافقة", en: "Waiting for approval" },
  draft: { ar: "مسودة", en: "Draft" },
  archived: { ar: "مؤرشف", en: "Archived" },
} as const;
const periods = {
  all: { ar: "كل الوقت", en: "All time" },
  "7d": { ar: "7 أيام", en: "7 days" },
  "30d": { ar: "30 يومًا", en: "30 days" },
  "90d": { ar: "90 يومًا", en: "90 days" },
} as const;
type Status = keyof typeof statuses;
type Period = keyof typeof periods;
const statusNames = Object.keys(statuses) as Status[];
const periodNames = Object.keys(periods) as Period[];

/** The stored products of one store, to find, read and choose, and one of them when "product" is in the address. Nothing
 * here changes a product, also not choosing it, and no row leads to the sample product at /vendor, which is not one of them. */
export async function VendorProducts({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const reviewEnabled = localProductReview(await headers());
  const review = productReviewStep(query.review);
  if (query.review !== undefined && (!reviewEnabled || !review || !storeOf(query))) notFound();
  const reviewTitle = t("معاينة منتج جديد", "Review a new product");
  const searchLabel = t("ابحث باسم المنتج", "Search by product name");
  const categoryLabel = t("الفئة", "Category");
  const unavailable = t("غير متاح هنا", "Unavailable here");
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const status = statusNames.find(name => name === query.status) ?? "";
  const period = periodNames.find(name => name === query.period) ?? "all";
  const at = typeof query.page === "string" && /^[1-9][0-9]{0,5}$/.test(query.page) ? Number(query.page) : 1;

  function address(store: string, { words = search, state = status, time = period, number = 1, product = [] }:
    { words?: string; state?: string; time?: Period; number?: number; product?: string | string[] } = {}) {
    const params = new URLSearchParams({ tab: "products" });
    if (store) params.set("store", store);
    if (words) params.set("search", words);
    if (state) params.set("status", state);
    if (time !== "all") params.set("period", time);
    if (number > 1) params.set("page", String(number));
    for (const id of [product].flat()) params.append("product", id);
    return `/vendor/home?${params}`;
  }

  // As the address has it. Who chose it and whether the products are still there is asked below.
  const keepChoice = (path: string) => withChoice(path, writtenChoice(query.choose));
  const title = t("المنتجات", "Products");
  const asked = query.product;
  const reviewAddress = (store: string) => address(store, { number: at }) + "&review=basics";
  const opened = await openVendorPage({ query, lang, tab: "products", title: review ? reviewTitle : title,
    sameRights: true, productReview: !!review,
    here: store => review ? reviewAddress(store) : keepChoice(address(store, { number: at, product: asked })),
    failure: t("تعذّر تحميل المنتجات.", "Couldn’t load products.") });
  if (!opened.open) return opened.view;
  const { store, member, choiceSession, show, failed, denied } = opened;
  if (review) {
    if (review !== "basics") redirect(reviewAddress(store));
    return opened.showForm(<VendorProductReview key={choiceSession + ":" + store}
      lang={lang} title={reviewTitle} exitHref={address(store, { number: at }) + "#vendor-product-review-entry"} />, <></>);
  }
  const product = asked === undefined ? null : await openProduct({ lang, asked, back: keepChoice(address(store, { number: at })), page: opened });
  if (product && "view" in product) return product.view;

  const found = await findProducts(member, { search, status, period, page: at });
  if (!found.ok && found.code === "denied") return denied();
  // Only the words can be refused: the rest of the address was read above.
  if (!found.ok && found.code !== "invalid") return failed();
  const list = found.ok ? found.value : null;
  if (list && at > 1 && !list.items.length) redirect(keepChoice(address(store,
    { number: Math.max(1, Math.ceil(list.total / list.size)), product: asked })));

  // Also without a choice: the first one is made for the holder.
  const choice = await readProductChoice(member, numbersIn(query.choose), { search: list ? search : "", status, period });
  if (!choice.ok) return choice.code === "denied" ? denied() : failed();
  const { holder, items: chosen } = choice.value;
  // Every product that is not archived is in exactly one of the others, so they add up to the first.
  const pills = list ? [
    { state: "", name: t("الكل", "All"), count: list.counts.all },
    ...statusNames.map(state => ({ state, name: statuses[state][lang], count: list.counts[state] })),
  ].filter(({ state, count }) => count > 0 || state === "" || state === "published" || state === "draft" || state === status) : [];

  // Refused words show no product at all, so they hide every chosen one.
  return show(<ProductChoices key={holder} holder={holder} session={choiceSession} store={store} rows={list?.items.map(({ number }) => number) ?? []}
    chosen={list ? chosen : chosen.map(({ number }) => ({ number, shown: false }))}><section className={own.list} aria-label={title}>
    {list && <VendorProductSummary lang={lang} counts={list.counts} />}
    <div className={`${styles.panel} ${own.filterCard}`}>
      <form className={own.find} action="/vendor/home" role="search">
        <input type="hidden" name="tab" value="products" />
        <input type="hidden" name="store" value={store} />
        {status && <input type="hidden" name="status" value={status} />}
        {period !== "all" && <input type="hidden" name="period" value={period} />}
        <ProductChoiceField />
        <label id="product-search-label" htmlFor="product-search">{searchLabel}</label>
        <div className={own.field}>
          <input id="product-search" type="search" name="search" defaultValue={search} maxLength={200} dir="auto"
            placeholder={searchLabel} aria-labelledby="product-search-label" aria-invalid={!list || undefined} aria-describedby={list ? undefined : "product-search-problem"} />
          <button type="submit" className={`${styles.secondary} ${own.searchButton}`}><Search size={18} aria-hidden="true" />{t("بحث", "Search")}</button>
        </div>
        {!list && <p id="product-search-problem" role="alert">{search.length > 200
          ? t("اكتب 200 حرف أو أقل.", "Use 200 characters or fewer.")
          : t("احذف الرموز غير المقروءة من البحث.", "Remove unreadable characters from the search.")}</p>}
      </form>
      {list && <div className={own.filters}>
        <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية حسب الحالة", "Filter by status")}>
          {pills.map(({ state, name, count }) => <ProductChoiceLink key={state} href={address(store, { state })}
            aria-current={state === status ? "true" : undefined}>{name}&nbsp;<bdi data-count={state || "all"}>{count}</bdi></ProductChoiceLink>)}
        </nav>
        <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية حسب تاريخ الإنشاء", "Filter by creation date")}>
          {periodNames.map(name => <ProductChoiceLink key={name} href={address(store, { time: name })}
            aria-current={name === period ? "true" : undefined}>{periods[name][lang]}</ProductChoiceLink>)}
        </nav>
      </div>}
    </div>
    {list ? results(list) : <ProductChoiceBar lang={lang} />}
    {(search || status || period !== "all") && <p><ProductChoiceLink href={address(store, { words: "", state: "", time: "all" })}>
      {t("مسح البحث والفلاتر", "Clear search and filters")}</ProductChoiceLink></p>}
  </section>{product?.drawer}</ProductChoices>, reviewEnabled && <a id="vendor-product-review-entry"
    className={styles.primary} href={reviewAddress(store)}><Eye size={18} aria-hidden="true" />{reviewTitle}</a>);

  function results({ items, total, size, counts, undated }: FoundProducts) {
    const last = Math.max(1, Math.ceil(total / size));
    const first = (at - 1) * size;
    const narrowed = search || status || period !== "all";
    const windowStart = Math.max(2, Math.min(at - 1, last - 3));
    const pages = last <= 5 ? Array.from({ length: last }, (_, index) => index + 1)
      : [1, windowStart, windowStart + 1, windowStart + 2, last];
    const currentPage = t(`صفحة ${at} من ${last}`, `Page ${at} of ${last}`);
    const Previous = lang === "ar" ? ChevronRight : ChevronLeft;
    const Next = lang === "ar" ? ChevronLeft : ChevronRight;
    return <div className={own.resultList}>
      <p className={`${styles.results} ${own.range}`} role="status" data-testid="product-total" data-total={total}>{total > size
        ? t(`عرض ${first + 1} إلى ${first + items.length} من ${countProducts(total, lang)}`,
          `Showing ${first + 1} to ${first + items.length} of ${countProducts(total, lang)}`)
        : countProducts(total, lang)}
        {!status && counts.archived > 0 && ` · ${t("«الكل» لا يشمل المؤرشف", "“All” leaves out archived products")}`}</p>
      {period !== "all" && undated > 0 && <p className={own.note} data-testid="undated" data-undated={undated}>
        <span>{t(`خارج هذه الفترة لعدم تسجيل تاريخ الإنشاء: ${countProducts(undated, lang)}.`,
          `Left out of this period because no creation date is recorded: ${countProducts(undated, lang)}.`)}</span>
        <ProductChoiceLink href={address(store, { time: "all" })}>{t("عرض كل الوقت", "Show all time")}</ProductChoiceLink>
      </p>}
      <div className={own.tableCard}>
        <ProductChoiceBar lang={lang}>
          {mayExportProducts(member) && <ProductExportActions lang={lang} store={store} accountId={member.accountId}
            filters={{ search, status, period }} hasMatches={total > 0} />}
        </ProductChoiceBar>
        {items.length ? <div className={own.tableScroll} role="region" aria-label={t("صفوف المنتجات", "Product rows")} tabIndex={0}>
          <table className={`${styles.records} ${own.products}`} aria-label={title}>
            <thead><tr>
              <th scope="col">{t("المنتج", "Product")}</th><th scope="col">{t("السعر", "Price")}</th>
              <th scope="col">{categoryLabel}</th><th scope="col">{t("الحالة", "Status")}</th>
              <th scope="col">{t("الإجراءات", "Actions")}</th>
            </tr></thead>
            <tbody>{items.map(item => <tr key={item.id} data-product={item.id}>
              <td><div className={own.pick}>
                <ProductTick number={item.number} nameId={"name-" + item.id} />
                <span className={own.thumbnail} role="img" aria-label={t("صورة المنتج غير متاحة هنا", "Product image unavailable here")}>
                  <ImageOff size={19} aria-hidden="true" />
                </span>
                <div className={own.identity}>
                  <bdi id={"name-" + item.id} className={own.name}>{lang === "ar" ? item.nameAr : item.nameEn}</bdi>
                  <div className={own.metadata}>
                    <span>{t("رمز المنتج غير متاح هنا", "SKU unavailable here")}</span><bdi>#{item.number}</bdi>
                  </div>
                </div>
              </div></td>
              <td className={own.price} data-label={t("السعر", "Price")}><bdi>{money(item.priceMinor, lang)}</bdi></td>
              <td className={own.category} data-label={categoryLabel}>{unavailable}</td>
              <td data-label={t("الحالة", "Status")}><span className={own.status} data-status={item.status}>{statuses[item.status][lang]}</span></td>
              <td><ProductLink lang={lang} id={item.id} nameId={"name-" + item.id} href={address(store, { number: at, product: item.id })} /></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className={styles.empty}>{narrowed || counts.archived
          ? t("لا توجد منتجات مطابقة.", "No matching products.") : t("لا توجد منتجات في هذا المتجر.", "This store has no products.")}</p>}
      </div>
      {last > 1 && <nav className={`${page.links} ${own.pagination}`} aria-label={t("صفحات المنتجات", "Product pages")}>
        {at > 1 && <ProductChoiceLink href={address(store, { number: at - 1 })}><Previous size={16} aria-hidden="true" />{t("السابق", "Previous")}</ProductChoiceLink>}
        <span className={own.pageCount}>{currentPage}</span>
        <div className={own.numberedPages}>
          {pages.map((number, index) => <div key={number} className={own.pageEntry}>
            {index > 0 && number - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
            {number === at
              ? <span className={own.currentPage} aria-current="page"><span aria-hidden="true">{number}</span><span className={`${own.visuallyHidden} spoken`}>{currentPage}</span></span>
              : <ProductChoiceLink href={address(store, { number })} aria-label={t(`صفحة ${number}`, `Page ${number}`)}>{number}</ProductChoiceLink>}
          </div>)}
        </div>
        {at < last && <ProductChoiceLink href={address(store, { number: at + 1 })}>{t("التالي", "Next")}<Next size={16} aria-hidden="true" /></ProductChoiceLink>}
      </nav>}
    </div>;
  }
}
