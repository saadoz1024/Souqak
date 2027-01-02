import { MapPin, Package, Star } from "lucide-react";
import { headers } from "next/headers";
import { permits } from "../../../../lib/membership";
import { localReviewRequest } from "../../../../lib/server/local-inventory-enabled";
import { accountHeader } from "../../../../lib/server/request";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { ChoiceFields, ChoiceLink, SupplierChoice, SupplierChoiceBar, SupplierChoices } from "./vendor-supplier-choice";
import { comparisonTitle, SupplierComparison } from "./vendor-supplier-compare";
import { readDirectory } from "./vendor-supplier-directory";
import { choiceName, chosenSuppliers, comparedSuppliers, findSuppliers, openedSupplier, supplierAddress, supplierFilter } from "./vendor-suppliers-filter";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { VendorQuoteReview, type QuoteProduct } from "./vendor-quote-review";
import page from "./vendor-suppliers.module.css";

type CatalogProduct = Omit<QuoteProduct, "options"> & { options?: QuoteProduct["options"] | null };
const quotePageSize = 20;

async function quoteProducts(origin: string, store: string, supplierId: string, accountId: string, cookie: string, page: number):
  Promise<{ products: QuoteProduct[]; total: number } | "unavailable" | "failed"> {
  const path = "/api/vendor/quotes/" + encodeURIComponent(store) + "/products/" + encodeURIComponent(supplierId);
  const url = new URL(path, origin);
  url.search = new URLSearchParams({ page: String(page), size: String(quotePageSize) }).toString();
  try {
    const response = await fetch(url, { method: "GET", cache: "no-store", redirect: "error", headers: { cookie, [accountHeader]: accountId } });
    if ([401, 403, 404].includes(response.status)) return "unavailable";
    if (!response.ok) return "failed";
    const { result } = await response.json() as { result: { supplier: { id: string }; products: CatalogProduct[]; total: number } };
    if (result.supplier.id !== supplierId) return "unavailable";
    const products = result.products.flatMap<QuoteProduct>(({ id, nameAr, nameEn, minimum, options }) =>
      options === null || options?.length === 0 ? [] : [{
        id, nameAr, nameEn, minimum, ...(options && { options: options.map(({ id, labelAr, labelEn }) => ({ id, labelAr, labelEn })) }),
      }]);
    return { products, total: result.total };
  } catch {
    return "failed";
  }
}

/** The stored directory of suppliers that chose to be listed, one of them with its products, or two of them side by side.
 * The address decides which. It also keeps the filter, the suppliers chosen in the list, and on a supplier's page the
 * comparison it was opened from. */
export async function VendorSuppliers({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const filter = supplierFilter(query);
  const single = query.supplier !== undefined;
  const reviewing = single && query.quoteReview === "1";
  const quotePage = typeof query.quotePage === "string" && /^[1-9]\d{0,3}$/.test(query.quotePage) ? Number(query.quotePage) : 1;
  const reviewParams = (page = 1): [string, string][] => page > 1
    ? [["quoteReview", "1"], ["quotePage", String(page)]] : [["quoteReview", "1"]];
  const asked = [query.compare ?? []].flat();
  const comparing = asked.length > 0 && !single;
  const compared = asked.map(id => ["compare", id] as const);
  const choice = (ids: readonly string[]) => ids.map(id => [choiceName, id] as const);
  const opening = [query.supplier ?? []].flat().map(id => ["supplier", id] as const);
  const failure = t("تعذّر تحميل دليل المورّدين.", "Couldn’t load the supplier directory.");
  const opened = await openVendorPage({ query, lang, tab: "suppliers", failure, sameRights: reviewing,
    title: reviewing ? t("عرض سعر من المورّد", "Supplier quote") : single ? t("منتجات المورّد", "Supplier products")
      : comparing ? comparisonTitle[lang] : t("استكشاف المورّدين", "Discover suppliers"),
    here: store => supplierAddress(store, filter, [...compared, ...opening, ...choice([query[choiceName] ?? []].flat()),
      ...(reviewing ? reviewParams(quotePage) : [])]) });
  if (!opened.open) return opened.view;
  const { store, member, show, failed } = opened;

  const directory = await readDirectory(member).catch(() => undefined);
  if (directory === undefined) return failed();
  if (directory === null) return show(<p role="alert" className={styles.empty}>
    {t("دليل المورّدين غير متاح لهذا الحساب.", "The supplier directory is unavailable for this account.")}</p>);

  const number = (value: number, digits = 0) => value.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB",
    { minimumFractionDigits: digits, maximumFractionDigits: 2 });
  const money = (halalas: number) => {
    const amount = number(halalas / 100, halalas % 100 ? 2 : 0);
    return lang === "ar" ? amount + " ر.س." : "SAR " + amount;
  };
  const minimum = t("الحد الأدنى للطلب", "Minimum order");
  const noProducts = t("لا توجد منتجات مدرجة.", "No products listed.");

  // From the whole directory, so that a chosen supplier stays chosen while the filter hides it.
  const chosen = chosenSuppliers(directory.items, query[choiceName]);
  const kept = choice(chosen.map(({ id }) => id));
  const supplier = openedSupplier(directory.items, query.supplier);
  const back = supplierAddress(store, filter, [...compared, ...kept]);
  if (supplier === null) return show(<div className={`${styles.empty} ${page.none}`} data-testid="not-found">
    <p role="alert">{t("لم نجد هذا المورّد.", "We couldn’t find this supplier.")}</p>
    <a className={styles.secondary} data-testid="back" href={back}>{compared.length ? t("العودة إلى المقارنة", "Back to the comparison")
      : t("العودة إلى المورّدين", "Back to suppliers")}</a>
  </div>);
  const supplierParams = [...compared, ...opening, ...kept];
  const profile = supplierAddress(store, filter, supplierParams);
  const reviewUrl = (page = 1) => supplierAddress(store, filter, [...supplierParams, ...reviewParams(page)]);
  const origin = process.env.SOUQAK_LOCAL_VENDOR_QUOTE_REVIEW === "1" ? process.env.SOUQAK_DASHBOARD_ORIGIN : undefined;
  const incoming = supplier && origin ? await headers() : null;
  const canReview = origin && incoming && localReviewRequest(incoming, origin) &&
    permits({ userId: member.accountId, merchantId: store }, member.memberships, "vendor.quote.request", store);

  if (supplier && reviewing) {
    const returnLink = <a className={styles.secondary} href={profile}>{t("العودة إلى المورّد", "Back to supplier")}</a>;
    const unavailable = () => show(<section className={styles.panel}>
      <p role="alert">{t("معاينة طلب عرض السعر غير متاحة.", "Quote request preview is unavailable.")}</p>
      {returnLink}
    </section>);
    if (!canReview || !origin || !incoming) return unavailable();
    const found = await quoteProducts(origin, store, supplier.id, member.accountId, incoming.get("cookie") ?? "", quotePage);
    if (found === "unavailable") return unavailable();
    if (found === "failed") return show(<section className={styles.panel}>
      <p role="alert">{t("تعذّر تحميل المنتجات.", "Couldn’t load the products.")}</p>
      <div className={page.actions}>
        <a className={styles.primary} href={reviewUrl(quotePage)}>{t("إعادة المحاولة", "Retry")}</a>
        {returnLink}
      </div>
    </section>);
    return opened.showForm(<VendorQuoteReview lang={lang} supplier={supplier.name[lang]} products={found.products}
        back={profile + "#supplier-quote-preview"} previous={quotePage > 1 ? reviewUrl(quotePage - 1) : undefined}
        next={quotePage < 9999 && quotePage * quotePageSize < found.total ? reviewUrl(quotePage + 1) : undefined} />);
  }
  if (supplier) return show(<>
    <nav className={page.trail} aria-label={t("مسار الصفحة", "Breadcrumb")}>
      <a data-testid="back" href={back}>{compared.length ? t("المقارنة", "Comparison") : t("المورّدون", "Suppliers")}</a>
      <span aria-hidden="true">/</span>
      <span aria-current="page">{supplier.name[lang]}</span>
    </nav>
    <section className={`${styles.panel} ${page.profile}`} data-testid="profile" aria-labelledby="profile-name">
      <h2 id="profile-name">{supplier.name[lang]}</h2>
      <p className={`${styles.place} ${page.place}`}><MapPin aria-hidden="true" size={16} />{supplier.city[lang]} · {supplier.category[lang]}</p>
      <dl className={page.facts}>
        <div><dt><Star aria-hidden="true" size={16} />{t("التقييم", "Rating")}</dt><dd data-testid="profile-rating">{number(supplier.rating)}</dd></div>
        <div><dt>{minimum}</dt><dd data-testid="profile-minimum">{money(supplier.minimumHalalas)}</dd></div>
      </dl>
      {canReview && <div>
        <a className={styles.primary} href={reviewUrl()} id="supplier-quote-preview" data-testid="supplier-quote-preview">
          {t("معاينة طلب عرض سعر", "Preview quote request")}
        </a>
      </div>}
    </section>
    <h2 id="profile-products">{t("المنتجات المدرجة", "Listed products")} <bdi>({number(supplier.products.length)})</bdi></h2>
    {supplier.products.length ? <ul className={page.products} data-testid="products" aria-labelledby="profile-products">
      {supplier.products.map((product, n) => <li key={n} className={styles.panel}>{product[lang]}</li>)}
    </ul> : <p className={styles.empty}>{noProducts}</p>}
  </>);

  // Before the empty directory, so that a refused choice reads the same there. Only the two leave the server.
  if (comparing) return show(<SupplierComparison lang={lang} pair={comparedSuppliers(directory.items, asked)} number={number} money={money}
    back={supplierAddress(store, filter, kept)} open={id => supplierAddress(store, filter, [...compared, ["supplier", id], ...kept])} />);

  if (!directory.items.length) return show(<p className={styles.empty}>
    {t("لا يوجد مورّدون متاحون حاليًا.", "No suppliers are listed yet.")}</p>);

  const { items, categories, category, problem } = findSuppliers(directory.items, filter);
  const errorId = "supplier-amount-error";
  const amount = (name: "min" | "max", label: string) => <label>{label}
    <input id={"supplier-" + name} name={name} defaultValue={filter[name]} inputMode="decimal" autoComplete="off" dir="ltr"
      aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined} />
  </label>;
  const clear = <ChoiceLink className={styles.secondary} data-testid="clear-filters" href={supplierAddress(store)}>
    {t("مسح البحث والفلاتر", "Clear search and filters")}</ChoiceLink>;
  const filtered = Boolean(filter.q || category || filter.min || filter.max);
  const choosable = [...items, ...chosen.filter(supplier => !items.includes(supplier))]
    .map(supplier => ({ id: supplier.id, name: supplier.name[lang], shown: items.includes(supplier) }));

  return show(<SupplierChoices suppliers={choosable}>
    <form method="get" action="/vendor/home" role="search" className={`${styles.panel} ${page.form}`}>
      <input type="hidden" name="tab" value="suppliers" />
      <input type="hidden" name="store" value={store} />
      <ChoiceFields />
      <label>{t("المورّد أو المدينة أو المنتج", "Supplier, city or product")}
        <input id="supplier-q" type="search" name="q" defaultValue={filter.q} autoComplete="off" />
      </label>
      <label>{t("الفئة", "Category")}
        <select id="supplier-category" name="category" defaultValue={category}>
          <option value="">{t("كل الفئات", "All categories")}</option>
          {categories.map(option => <option key={option.en} value={option.en}>{option[lang]}</option>)}
        </select>
      </label>
      <fieldset>
        <legend>{t("الحد الأدنى للطلب (ر.س.)", "Minimum order (SAR)")}</legend>
        {amount("min", t("من", "From"))}
        {amount("max", t("إلى", "To"))}
        {problem && <p id={errorId} role="alert">{problem === "format"
          ? t("أدخل مبلغًا بالأرقام، مثل 250 أو 250.50.", "Enter an amount in numbers, such as 250 or 250.50.")
          : t("يجب ألا يزيد مبلغ «من» على مبلغ «إلى».", "“From” can’t be more than “To”.")}</p>}
      </fieldset>
      <label>{t("ترتيب النتائج", "Sort results")}
        <select id="supplier-sort" name="sort" defaultValue={filter.sort}>
          <option value="rating">{t("الأعلى تقييمًا", "Highest rating")}</option>
          <option value="minimum">{t("الأقل حدًا للطلب", "Lowest minimum")}</option>
        </select>
      </label>
      <div className={page.actions}>
        <button type="submit" className={styles.primary} data-testid="apply-filters">{t("عرض النتائج", "Show results")}</button>
        {filtered && (items.length > 0 || problem) && clear}
      </div>
    </form>
    {!problem && <p id="supplier-results" tabIndex={-1} className={styles.muted}>{t("عدد النتائج", "Results")} · <bdi data-testid="supplier-count">{number(items.length)}</bdi></p>}
    <SupplierChoiceBar lang={lang} address={supplierAddress(store, filter)} afterId={problem ? "supplier-min" : "supplier-results"} />
    {!problem && !items.length && <div className={`${styles.empty} ${page.none}`} data-testid="supplier-empty">
      <p>{t("لا توجد نتائج مطابقة.", "No matching results.")}</p>
      {clear}
    </div>}
    {items.length > 0 && <ul className={`${styles.suppliers} ${page.list}`}>{items.map(supplier =>
      <li key={supplier.id} className={styles.panel} data-testid={"supplier-" + supplier.id}>
        <div className={styles.between}>
          <h2 id={"name-" + supplier.id}>{supplier.name[lang]}</h2>
          <span className={styles.rating}><Star aria-hidden="true" size={16} />{t("التقييم", "Rating")} {number(supplier.rating)}</span>
        </div>
        <p className={`${styles.place} ${page.place}`}><MapPin aria-hidden="true" size={16} />{supplier.city[lang]} · {supplier.category[lang]}</p>
        <p className={page.labels}>{supplier.products.length ? supplier.products.map(product => product[lang]).join(t("، ", ", "))
          : noProducts}</p>
        <p className={styles.minimum}>{minimum} <strong>{money(supplier.minimumHalalas)}</strong></p>
        <div className={page.ways}>
          <SupplierChoice lang={lang} id={supplier.id} nameId={"name-" + supplier.id} />
          <ChoiceLink className={page.view} id={"open-" + supplier.id} data-testid={"open-" + supplier.id} aria-labelledby={`open-${supplier.id} name-${supplier.id}`}
            href={supplierAddress(store, filter, [["supplier", supplier.id]])}><Package aria-hidden="true" size={18} />{t("عرض المنتجات", "View products")}</ChoiceLink>
        </div>
      </li>)}</ul>}
  </SupplierChoices>);
}
