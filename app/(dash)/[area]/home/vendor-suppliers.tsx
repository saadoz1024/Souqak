import { MapPin, Package, Star } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { supplierComparison } from "./vendor-supplier-compare";
import { readDirectory } from "./vendor-supplier-directory";
import { findSuppliers, openedSupplier, supplierAddress, supplierFilter } from "./vendor-suppliers-filter";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import page from "./vendor-suppliers.module.css";

/** The stored directory of suppliers that chose to be listed, or one of them with its products when the address names it.
 * The address keeps the filter, and on a supplier's page also the comparison it was opened from. */
export async function VendorSuppliers({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const filter = supplierFilter(query);
  const single = query.supplier !== undefined;
  const asked = supplierComparison ? [query.compare ?? []].flat() : [];
  const comparison = asked.length && !single ? supplierComparison : null;
  const compared = asked.map(id => ["compare", id] as const);
  const opening = [query.supplier ?? []].flat().map(id => ["supplier", id] as const);
  const failure = t("تعذّر تحميل دليل المورّدين.", "Couldn’t load the supplier directory.");
  const opened = await openVendorPage({ query, lang, tab: "suppliers", failure,
    title: single ? t("منتجات المورّد", "Supplier products")
      : comparison?.title[lang] ?? t("استكشاف المورّدين", "Discover suppliers"),
    here: store => supplierAddress(store, filter, [...compared, ...opening]) });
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

  const supplier = openedSupplier(directory.items, query.supplier);
  const back = supplierAddress(store, filter, compared);
  if (supplier === null) return show(<div className={`${styles.empty} ${page.none}`} data-testid="not-found">
    <p role="alert">{t("لم نجد هذا المورّد.", "We couldn’t find this supplier.")}</p>
    <a className={styles.secondary} data-testid="back" href={back}>{compared.length ? t("العودة إلى المقارنة", "Back to the comparison")
      : t("العودة إلى المورّدين", "Back to suppliers")}</a>
  </div>);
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
    </section>
    <h2 id="profile-products">{t("المنتجات المدرجة", "Listed products")} <bdi>({number(supplier.products.length)})</bdi></h2>
    {supplier.products.length ? <ul className={page.products} data-testid="products" aria-labelledby="profile-products">
      {supplier.products.map((product, n) => <li key={n} className={styles.panel}>{product[lang]}</li>)}
    </ul> : <p className={styles.empty}>{noProducts}</p>}
  </>);

  if (!directory.items.length) return show(<p className={styles.empty}>
    {t("لا يوجد مورّدون متاحون حاليًا.", "No suppliers are listed yet.")}</p>);

  if (comparison) return show(<comparison.View lang={lang} store={store} filter={filter} asked={asked} suppliers={directory.items} />);

  const { items, categories, category, problem } = findSuppliers(directory.items, filter);
  const errorId = "supplier-amount-error";
  const amount = (name: "min" | "max", label: string) => <label>{label}
    <input id={"supplier-" + name} name={name} defaultValue={filter[name]} inputMode="decimal" autoComplete="off" dir="ltr"
      aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined} />
  </label>;
  const clear = <a className={styles.secondary} data-testid="clear-filters" href={supplierAddress(store)}>
    {t("مسح البحث والفلاتر", "Clear search and filters")}</a>;
  const chosen = Boolean(filter.q || category || filter.min || filter.max);

  return show(<>
    <form method="get" action="/vendor/home" role="search" className={`${styles.panel} ${page.form}`}>
      <input type="hidden" name="tab" value="suppliers" />
      <input type="hidden" name="store" value={store} />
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
        {chosen && (items.length > 0 || problem) && clear}
      </div>
    </form>
    {!problem && <p className={styles.muted}>{t("عدد النتائج", "Results")} · <bdi data-testid="supplier-count">{number(items.length)}</bdi></p>}
    {!problem && !items.length && <div className={`${styles.empty} ${page.none}`} data-testid="supplier-empty">
      <p>{t("لا توجد نتائج مطابقة.", "No matching results.")}</p>
      {clear}
    </div>}
    {supplierComparison && items.length > 0 && <supplierComparison.Bar lang={lang} store={store} filter={filter} />}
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
          {supplierComparison && <supplierComparison.Choice lang={lang} supplier={supplier} />}
          <a className={page.view} id={"open-" + supplier.id} data-testid={"open-" + supplier.id} aria-labelledby={`open-${supplier.id} name-${supplier.id}`}
            href={supplierAddress(store, filter, [["supplier", supplier.id]])}><Package aria-hidden="true" size={18} />{t("عرض المنتجات", "View products")}</a>
        </div>
      </li>)}</ul>}
  </>);
}
