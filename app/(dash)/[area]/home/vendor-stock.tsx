import { CircleCheck, CircleHelp, CircleX, Search, TriangleAlert } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { countProducts } from "../../../../lib/count";
import type { StockList } from "../../../../lib/server/supplier-stock";
import { listVendorStock } from "../../../../lib/server/vendor-stock";
import { countPieces, money } from "../../../../lib/supplier-format";
import { stockWords, type StockState } from "../../../../lib/supplier-inventory";
import page from "./vendor-notifications.module.css";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import own from "./vendor-products.module.css";
import css from "./vendor-stock.module.css";

/** One wording for a quantity that nobody entered, which is not the same as zero. */
const words: typeof stockWords = { ...stockWords, unknown: ["لم تُدخل كميتها", "No quantity entered"] };
const states = Object.keys(words) as StockState[];
/** So that a state is not told by its colour alone. */
const icons = { in: CircleCheck, low: TriangleAlert, out: CircleX, unknown: CircleHelp };
const size = 10;

/** Instead of the numbers, for a person who may open the vendor home but not see stock. */
export const noStockRight = (lang: "ar" | "en") => lang === "ar" ? "لا يمكنك رؤية مخزون هذا المتجر. اطلب صلاحية رؤية المخزون من مالك المتجر."
  : "You can’t see this store’s stock. Ask the store’s owner for the right to see stock.";

/** How many of each product one store has. Nothing here changes a product or a number. A page of its own and no column of
 * the products, because it asks for one right more. */
export async function VendorStock({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const search = typeof query.search === "string" ? query.search.replace(/[\p{Cc}\p{Cs}\uFFFD]/gu, "").slice(0, 100).trim() : "";
  const state = states.find(name => name === query.stock) ?? "";
  const asked = typeof query.page === "string" && /^[1-9][0-9]{0,5}$/.test(query.page) ? Number(query.page) : 1;

  function address(store: string, { find = search, stock = state, number = 1 }: { find?: string; stock?: string; number?: number } = {}) {
    const params = new URLSearchParams({ tab: "stock" });
    if (store) params.set("store", store);
    if (find) params.set("search", find);
    if (stock) params.set("stock", stock);
    if (number > 1) params.set("page", String(number));
    return `/vendor/home?${params}`;
  }

  const title = t("المخزون", "Stock");
  const opened = await openVendorPage({ query, lang, tab: "stock", title, stock: true, here: store => address(store, { number: asked }),
    failure: t("تعذّر تحميل المخزون.", "Couldn’t load the stock.") });
  if (!opened.open) return opened.view;
  const { store, member, show, failed, denied } = opened;

  const found = await listVendorStock(member, { search, stock: state, page: asked, size });
  if (!found.ok) return found.code === "denied" ? denied(noStockRight(lang)) : failed();
  const { items, total, page: at, threshold, counts } = found.value;
  const last = Math.max(1, Math.ceil(total / size)), first = (at - 1) * size;

  return show(<section className={styles.panel} aria-label={title}>
    <form className={own.find} action="/vendor/home" role="search">
      <input type="hidden" name="tab" value="stock" />
      <input type="hidden" name="store" value={store} />
      {state && <input type="hidden" name="stock" value={state} />}
      <label htmlFor="stock-search">{t("ابحث باسم المنتج", "Search by product name")}</label>
      <div className={own.field}>
        <input id="stock-search" type="search" name="search" defaultValue={search} maxLength={100} dir="auto" />
        <button type="submit" id="stock-find" className={styles.primary}><Search size={18} aria-hidden="true" />{t("بحث", "Search")}</button>
      </div>
    </form>
    <nav className={`${styles.filters} ${page.filters}`} aria-label={t("تصفية حسب المخزون", "Filter by stock")}>
      {(["", ...states] as const).map(name => name === "low" && threshold === null
        ? <span key={name} className={css.unset} data-count="low" aria-current={state === "low" ? "true" : undefined}>{t("مخزون منخفض: لم يُحدد", "Low stock: not set")}</span>
        : <a key={name} id={`stock-filter-${name || "all"}`} href={address(store, { stock: name })} aria-current={name === state ? "true" : undefined}>
          {name ? t(...words[name]) : t("الكل", "All")}&nbsp;<bdi className={css.count} data-count={name || "all"}>{counts[name || "all"].toLocaleString("en-US")}</bdi></a>)}
    </nav>
    {search && <p className={css.whole}>{t("الأعداد بجانب الفلاتر لكل منتجات المتجر، وليست لنتائج البحث.", "The numbers beside the filters count the whole store, not the search results.")}</p>}
    <p className={css.limit} data-threshold={threshold ?? "none"}>
      <span>{threshold === null ? t("لم يُحدد بعد متى يُعد المخزون منخفضًا، لذلك لا يظهر أي منتج كمخزون منخفض.", "Nobody has set yet when stock counts as low, so no product is shown as low.")
        : threshold === 1 ? t("المخزون المنخفض: قطعة واحدة متبقية.", "Low stock: 1 piece left.")
        : t(`المخزون المنخفض: عندما يكون عدد القطع المتبقية من 1 إلى ${threshold.toLocaleString("en-US")}.`, `Low stock: 1 to ${countPieces(threshold, lang)}.`)}</span>
      <a id="stock-settings" href={`/vendor/home?tab=settings&store=${store}`}>{threshold === null ? t("حدّده في إعدادات المتجر", "Set it in the store settings") : t("إعدادات المتجر", "Store settings")}</a>
    </p>
    <p className={styles.results} role="status" data-testid="stock-total" data-total={total}>{total > size
      ? t(`عرض ${first + 1} إلى ${first + items.length} من ${countProducts(total, lang)}`, `Showing ${first + 1} to ${first + items.length} of ${countProducts(total, lang)}`)
      : countProducts(total, lang)}</p>
    {items.length ? table(items) : <p className={styles.empty}>{search || state
      ? t("لا توجد منتجات مطابقة.", "No matching products.") : t("لا توجد منتجات في هذا المتجر.", "This store has no products.")}</p>}
    {last > 1 && <nav className={`${page.links} ${css.more}`} aria-label={t("صفحات المخزون", "Stock pages")}>
      {at > 1 && <a id="stock-previous" href={address(store, { number: at - 1 })}>{t("السابق", "Previous")}</a>}
      <span className={own.pages}>{t(`صفحة ${at} من ${last}`, `Page ${at} of ${last}`)}</span>
      {at < last && <a id="stock-next" href={address(store, { number: at + 1 })}>{t("التالي", "Next")}</a>}
    </nav>}
    {(search || state) && <p className={css.more}><a id="stock-clear" href={address(store, { find: "", stock: "" })}>{t("مسح البحث والفلاتر", "Clear search and filters")}</a></p>}
  </section>);

  function table(rows: StockList["items"]) {
    return <table className={`${styles.records} ${own.products} ${css.stock}`} aria-label={title}>
      <thead><tr>
        <th scope="col">{t("المنتج", "Product")}</th><th scope="col">{t("السعر", "Price")}</th>
        <th scope="col">{t("الكمية في المخزون", "Quantity in stock")}</th><th scope="col">{t("حالة المخزون", "Stock state")}</th>
      </tr></thead>
      <tbody>{rows.map(item => { const Icon = icons[item.state]; return <tr key={item.id} data-product={item.id} data-state={item.state}>
        <td><span className={css.name}><bdi className={own.name}>{lang === "ar" ? item.nameAr : item.nameEn}</bdi><small><bdi>#{item.number}</bdi></small></span></td>
        <td data-label={t("السعر", "Price")}><bdi>{money(item.priceMinor, lang)}</bdi></td>
        <td data-label={t("الكمية", "Quantity")}>{item.stock === null ? <span aria-hidden="true">—</span> : countPieces(item.stock, lang)}</td>
        <td data-label={t("الحالة", "State")}><span className={`${own.status} ${css.state}`} data-state={item.state}><Icon size={14} aria-hidden="true" />{t(...words[item.state])}</span></td>
      </tr>; })}</tbody>
    </table>;
  }
}
