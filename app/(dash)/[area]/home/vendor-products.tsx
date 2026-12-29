import { redirect } from "next/navigation";
import { Search } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { countProducts } from "../../../../lib/count";
import { findProducts, type FoundProducts } from "../../../../lib/server/products";
import { money } from "../../../../lib/supplier-format";
import page from "./vendor-notifications.module.css";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { openProduct, ProductLink, productTitle } from "./vendor-product-details";
import own from "./vendor-products.module.css";

const statuses = {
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

/** The stored products of one store, to find and read, or one of them when "product" is in the address. Nothing here
 * changes a product, and no row leads to the sample product at /vendor, which is not one of them. */
export async function VendorProducts({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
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

  const title = t("المنتجات", "Products");
  const asked = query.product;
  const opened = await openVendorPage({ query, lang, tab: "products", title: asked === undefined ? title : productTitle[lang],
    here: store => address(store, { number: at, product: asked }),
    failure: t("تعذّر تحميل المنتجات.", "Couldn’t load products.") });
  if (!opened.open) return opened.view;
  const { store, member, show, failed, denied } = opened;
  if (asked !== undefined) return openProduct({ lang, asked, back: address(store, { number: at }), page: opened });

  const found = await findProducts(member, { search, status, period, page: at });
  if (!found.ok && found.code === "denied") return denied();
  // Only the words can be refused: the rest of the address was read above.
  if (!found.ok && found.code !== "invalid") return failed();
  const list = found.ok ? found.value : null;
  if (list && at > 1 && !list.items.length) redirect(address(store, { number: Math.max(1, Math.ceil(list.total / list.size)) }));

  return show(<section className={styles.panel} aria-label={title}>
    <form className={own.find} action="/vendor/home" role="search">
      <input type="hidden" name="tab" value="products" />
      <input type="hidden" name="store" value={store} />
      {status && <input type="hidden" name="status" value={status} />}
      {period !== "all" && <input type="hidden" name="period" value={period} />}
      <label htmlFor="product-search">{t("ابحث باسم المنتج", "Search by product name")}</label>
      <div className={own.field}>
        <input id="product-search" type="search" name="search" defaultValue={search} maxLength={200} dir="auto"
          aria-invalid={!list || undefined} aria-describedby={list ? undefined : "product-search-problem"} />
        <button type="submit" className={styles.primary}><Search size={18} aria-hidden="true" />{t("بحث", "Search")}</button>
      </div>
      {!list && <p id="product-search-problem" role="alert">{search.length > 200
        ? t("اكتب 200 حرف أو أقل.", "Use 200 characters or fewer.")
        : t("احذف الرموز غير المقروءة من البحث.", "Remove unreadable characters from the search.")}</p>}
    </form>
    {list && results(list)}
    {(search || status || period !== "all") && <p><a href={address(store, { words: "", state: "", time: "all" })}>
      {t("مسح البحث والفلاتر", "Clear search and filters")}</a></p>}
  </section>);

  function results({ items, total, size, counts, undated }: FoundProducts) {
    const last = Math.max(1, Math.ceil(total / size));
    const first = (at - 1) * size;
    // Every product that is not archived is in exactly one of the others, so they add up to the first.
    const pills = [
      { state: "", name: t("الكل", "All"), count: counts.all },
      ...statusNames.map(state => ({ state, name: statuses[state][lang], count: counts[state] })),
    ].filter(({ state, count }) => count > 0 || state === "" || state === "published" || state === "draft" || state === status);
    const chosen = search || status || period !== "all";
    return <>
      <div className={own.filters}>
        <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية حسب الحالة", "Filter by status")}>
          {pills.map(({ state, name, count }) => <a key={state} href={address(store, { state })}
            aria-current={state === status ? "true" : undefined}>{name}&nbsp;<bdi data-count={state || "all"}>{count}</bdi></a>)}
        </nav>
        <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية حسب تاريخ الإنشاء", "Filter by creation date")}>
          {periodNames.map(name => <a key={name} href={address(store, { time: name })}
            aria-current={name === period ? "true" : undefined}>{periods[name][lang]}</a>)}
        </nav>
      </div>
      <p className={styles.results} role="status" data-testid="product-total" data-total={total}>{total > size
        ? t(`عرض ${first + 1} إلى ${first + items.length} من ${countProducts(total, lang)}`,
          `Showing ${first + 1} to ${first + items.length} of ${countProducts(total, lang)}`)
        : countProducts(total, lang)}
        {!status && counts.archived > 0 && ` · ${t("«الكل» لا يشمل المؤرشف", "“All” leaves out archived products")}`}</p>
      {period !== "all" && undated > 0 && <p className={own.note} data-testid="undated" data-undated={undated}>
        <span>{t(`خارج هذه الفترة لعدم تسجيل تاريخ الإنشاء: ${countProducts(undated, lang)}.`,
          `Left out of this period because no creation date is recorded: ${countProducts(undated, lang)}.`)}</span>
        <a href={address(store, { time: "all" })}>{t("عرض كل الوقت", "Show all time")}</a>
      </p>}
      {items.length ? <table className={`${styles.records} ${own.products}`} aria-label={title}>
        <thead><tr>
          <th scope="col">{t("المنتج", "Product")}</th><th scope="col">{t("الرقم", "Number")}</th>
          <th scope="col">{t("السعر", "Price")}</th><th scope="col">{t("الحالة", "Status")}</th>
          {ProductLink && <th scope="col">{t("الإجراءات", "Actions")}</th>}
        </tr></thead>
        <tbody>{items.map(item => <tr key={item.id} data-product={item.id}>
          <td><bdi id={"name-" + item.id} className={own.name}>{lang === "ar" ? item.nameAr : item.nameEn}</bdi></td>
          <td data-label={t("الرقم", "Number")}><bdi>#{item.number}</bdi></td>
          <td data-label={t("السعر", "Price")}><bdi>{money(item.priceMinor, lang)}</bdi></td>
          <td data-label={t("الحالة", "Status")}><span className={own.status} data-status={item.status}>{statuses[item.status][lang]}</span></td>
          {ProductLink && <td><ProductLink lang={lang} id={item.id} nameId={"name-" + item.id} href={address(store, { number: at, product: item.id })} /></td>}
        </tr>)}</tbody>
      </table> : <p className={styles.empty}>{chosen || counts.archived
        ? t("لا توجد منتجات مطابقة.", "No matching products.") : t("لا توجد منتجات في هذا المتجر.", "This store has no products.")}</p>}
      {last > 1 && <nav className={page.links} aria-label={t("صفحات المنتجات", "Product pages")}>
        {at > 1 && <a href={address(store, { number: at - 1 })}>{t("السابق", "Previous")}</a>}
        <span className={own.pages}>{t(`صفحة ${at} من ${last}`, `Page ${at} of ${last}`)}</span>
        {at < last && <a href={address(store, { number: at + 1 })}>{t("التالي", "Next")}</a>}
      </nav>}
    </>;
  }
}
