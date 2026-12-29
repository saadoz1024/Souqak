import { MapPin, Star } from "lucide-react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { appDatabase } from "../../../../lib/server/db";
import { createDirectoryService } from "../../../../lib/server/directories";
import type { Member } from "../../../../lib/server/request";
import type { SupplierDirectory } from "../../../../lib/demo-contract";
import { findSuppliers, supplierFilter, supplierParams } from "./vendor-suppliers-filter";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import page from "./vendor-suppliers.module.css";
import { KeepTyped } from "./vendor-suppliers-typed";

/** The rights of the vendor home, as in vendor-page.tsx. They are asked again with the read, because one can be
 * withdrawn after the page's own check. */
const homeRights = ["vendor.order.read", "vendor.catalog.read"];

/** The listed suppliers, or null for a person without the directory's own right or a right of the home. The database
 * leaves out every unlisted profile. Throws when the directory could not be read. */
async function readDirectory({ accountId, merchantId }: Member): Promise<SupplierDirectory | null> {
  const database = await appDatabase();
  if (!database) throw Error("No database");
  // The person and the store are fixed for this request, so there is no selection that could change. The version only has
  // to be there: the database compares the membership, the store and the directory right before and after the read.
  const selected = { accountId, merchantId, membershipVersion: "request" };
  const service = createDirectoryService({ resolveSelection: () => selected }, database, homeRights);
  const read = () => service("request", "request", { action: "vendor.suppliers.read" }) as Promise<SupplierDirectory | null>;
  // It also answers null when a supplier or this person's rights changed in the middle of the read, so it is asked twice.
  // The second time checks everything again.
  // Changes during both reads still look like a refusal. That is rare, shows nothing, and ends with the next load.
  return await read() ?? await read();
}

/** The stored directory of suppliers that chose to be listed. The address keeps the filter. */
export async function VendorSuppliers({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const filter = supplierFilter(query);
  const address = (store: string, params = new URLSearchParams()) =>
    `/vendor/home?${new URLSearchParams([["tab", "suppliers"], ...(store ? [["store", store]] : []), ...params])}`;
  const failure = t("تعذّر تحميل دليل المورّدين.", "Couldn’t load the supplier directory.");
  const opened = await openVendorPage({ query, lang, tab: "suppliers", failure,
    title: t("استكشاف المورّدين", "Discover suppliers"),
    here: store => address(store, supplierParams(filter)) });
  if (!opened.open) return opened.view;
  const { store, business, member, show, showForm, failed } = opened;

  const directory = await readDirectory(member).catch(() => undefined);
  if (directory === undefined) return failed();
  if (directory === null) return show(<p role="alert" className={styles.empty}>
    {t("دليل المورّدين غير متاح لهذا الحساب.", "The supplier directory is unavailable for this account.")}</p>);
  if (!directory.items.length) return show(<p className={styles.empty}>
    {t("لا يوجد مورّدون متاحون حاليًا.", "No suppliers are listed yet.")}</p>);

  const { items, categories, category, problem } = findSuppliers(directory.items, filter);
  const number = (value: number, digits = 0) => value.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB",
    { minimumFractionDigits: digits, maximumFractionDigits: 2 });
  const money = (halalas: number) => {
    const amount = number(halalas / 100, halalas % 100 ? 2 : 0);
    return lang === "ar" ? amount + " ر.س." : "SAR " + amount;
  };
  const minimum = t("الحد الأدنى للطلب", "Minimum order");
  const errorId = "supplier-amount-error";
  const amount = (name: "min" | "max", label: string) => <label>{label}
    <input id={"supplier-" + name} name={name} defaultValue={filter[name]} inputMode="decimal" autoComplete="off" dir="ltr"
      aria-invalid={problem ? true : undefined} aria-describedby={problem ? errorId : undefined} />
  </label>;
  const clear = <a className={styles.secondary} data-testid="clear-filters" href={address(store)}>
    {t("مسح البحث والفلاتر", "Clear search and filters")}</a>;
  const chosen = Boolean(filter.q || category || filter.min || filter.max);

  return showForm(<KeepTyped>
    <p className={styles.caption}><bdi>{business.name[lang]}</bdi></p>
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
    {items.length > 0 && <ul className={`${styles.suppliers} ${page.list}`}>{items.map(supplier =>
      <li key={supplier.id} className={styles.panel} data-testid={"supplier-" + supplier.id}>
        <div className={styles.between}>
          <h2>{supplier.name[lang]}</h2>
          <span className={styles.rating}><Star aria-hidden="true" size={16} />{t("التقييم", "Rating")} {number(supplier.rating)}</span>
        </div>
        <p className={styles.place}><MapPin aria-hidden="true" size={16} />{supplier.city[lang]} · {supplier.category[lang]}</p>
        <p>{supplier.products.length ? supplier.products.map(product => product[lang]).join(t("، ", ", "))
          : t("لا توجد منتجات مدرجة.", "No products listed.")}</p>
        <p className={styles.minimum}>{minimum} <strong>{money(supplier.minimumHalalas)}</strong></p>
      </li>)}</ul>}
  </KeepTyped>);
}
