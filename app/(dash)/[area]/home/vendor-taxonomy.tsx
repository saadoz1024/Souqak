import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { localTaxonomyPreview } from "../../../../lib/server/local-taxonomy-preview";
import { listTerms, readTerm, type Term } from "../../../../lib/server/taxonomy";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { CategoryNamePreview } from "./vendor-category-name-preview";
import styles from "./vendor-taxonomy.module.css";

const names = {
  category: ["الفئات", "Categories"],
  attribute: ["السمات", "Attributes"],
  brand: ["العلامات التجارية", "Brands"],
  tag: ["الوسوم", "Tags"],
} as const;
type Kind = keyof typeof names;

export async function VendorTaxonomy({ query }: { query: VendorQuery }) {
  if (!localTaxonomyPreview(await headers())) notFound();
  const lang = query.lang === "en" || query.lang === "ar" ? query.lang : await vendorLang();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const kind = typeof query.kind === "string" && Object.hasOwn(names, query.kind) ? query.kind as Kind : "category";
  const title = names[kind][lang === "ar" ? 0 : 1];
  const failure = t("تعذّر تحميل القائمة.", "The list could not be loaded.");
  function address(store: string, view: Kind, filters: Record<string, string> = {}) {
    return "/vendor/home?" + new URLSearchParams({ tab: "categories", kind: view, lang, ...(store ? { store } : {}), ...filters });
  }
  const access = await openVendorPage({
    query, lang, tab: "categories", title, failure,
    here: store => address(store, kind, store === query.store ? Object.fromEntries(
      Object.entries(query).flatMap(([key, value]) => typeof value === "string" && ["term", "parent", "page"].includes(key)
        ? [[key, value]] : []),
    )) : {}),
  });
  if (!access.open) return access.view;
  const { store, member } = access;
  const termName = (term: Pick<Term, "nameAr" | "nameEn">) => t(term.nameAr, term.nameEn);
  const unavailable = t("هذا العنصر غير متاح.", "This entry is unavailable.");
  const entry = (term: Term) => <a href={address(store, kind, { term: term.id })}><bdi>{termName(term)}</bdi></a>;
  const parentTitle = t("الفئة الأصل", "Parent category");
  const statusTitle = t("الحالة", "Status");
  const back = <a href={address(store, kind)}>{t("العودة إلى القائمة", "Back to list")}</a>;

  const tabs = <nav className={styles.tabs} aria-label={t("تصنيفات المتجر", "Store taxonomy")}>
    {(Object.keys(names) as Kind[]).map(view => <a key={view} href={address(store, view)}
      aria-current={kind === view ? "page" : undefined}>{names[view][lang === "ar" ? 0 : 1]}</a>)}
  </nav>;
  const missing = () => access.show(<>{tabs}<p role="status">{unavailable}</p>{back}</>);
  const breadcrumbs = (path: Term["path"]) => path.length > 0 && <ol className={styles.path}>
    {path.map(step => <li key={step.id}><a href={address(store, "category", { term: step.id })}><bdi>{termName(step)}</bdi></a></li>)}
  </ol>;

  if (query.term !== undefined) {
    const read = await readTerm(member, query.term);
    if (!read.ok) return read.code === "denied" ? access.denied() : read.code === "missing" ? missing() : access.failed();
    const term = read.value.term;
    if (!term || term.kind !== kind) return missing();
    return access.show(<>{tabs}<section className={styles.detail}>
      {breadcrumbs(term.path)}
      <h2><bdi>{termName(term)}</bdi></h2>
      {kind === "attribute" && term.values.length > 0 && <ul>
        {term.values.map(value => <li key={value.id}><bdi>{termName(value)}</bdi></li>)}
      </ul>}
      {kind === "category" && <div className={styles.tabs}>
        <a href={address(store, "category", { parent: term.id })}>{t("الفئات الفرعية", "Subcategories")}</a>
        <a href={address(store, "attribute", { parent: term.id })}>{t("السمات ضمن هذه الفئة", "Attributes in this category")}</a>
      </div>}
      {back}
    </section></>);
  }

  const parent = typeof query.parent === "string" && kind !== "brand" ? query.parent : undefined;
  const page = typeof query.page === "string" && /^[1-9][0-9]{0,5}$/.test(query.page) ? query.page : "1";
  const [listed, parentRecord] = await Promise.all([
    listTerms(member, { kind, page, parentId: parent }),
    parent ? readTerm(member, parent) : null,
  ]);
  if (parentRecord && !parentRecord.ok) return parentRecord.code === "denied" ? access.denied()
    : parentRecord.code === "missing" ? missing() : access.failed();
  if (parentRecord && parentRecord.value.term?.kind !== "category") return missing();
  if (!listed.ok) return listed.code === "denied" ? access.denied() : access.failed();
  const { items, size, total } = listed.value;
  const pageUrl = (number: number) => address(store, kind, { ...(parent ? { parent } : {}), page: String(number) });

  return access.show(<>
    <div className={styles.header}>
      {tabs}
      {kind === "category" && <CategoryNamePreview lang={lang} />}
    </div>
    {parentRecord?.value.term && <p className={styles.parent}>
      <a href={address(store, "category", { term: parentRecord.value.term.id })}><bdi>{termName(parentRecord.value.term)}</bdi></a>
    </p>}
    {items.length === 0
      ? <p role="status">{t("لا توجد عناصر في هذه القائمة.", "There are no entries in this list.")}</p>
      : kind === "brand" ? <ul className={styles.brands} aria-label={title}>
        {items.map(term => <li key={term.id}>{entry(term)}</li>)}
      </ul> : <table className={styles.table} role="table" aria-label={title}>
        <thead role="rowgroup"><tr role="row">
          <th scope="col" role="columnheader">{t("الاسم", "Name")}</th>
          <th scope="col" role="columnheader">{parentTitle}</th>
          <th scope="col" role="columnheader">{statusTitle}</th>
        </tr></thead>
        <tbody role="rowgroup">{items.map(term => <tr role="row" key={term.id}>
          <th scope="row" role="rowheader">{entry(term)}</th>
          <td role="cell" data-label={parentTitle}>{breadcrumbs(term.path) || <span aria-label={t("لا توجد فئة أصل", "No parent category")}>—</span>}</td>
          <td role="cell" data-label={statusTitle}>{term.status === "published" ? t("منشورة", "Published") : t("مسودة", "Draft")}</td>
        </tr>)}</tbody>
      </table>}
    {(Number(page) > 1 || Number(page) * size < total) && <nav className={styles.tabs}
      aria-label={t("صفحات القائمة", "List pages")}>
      {Number(page) > 1 && <a href={pageUrl(Number(page) - 1)}>{t("السابق", "Previous")}</a>}
      {Number(page) * size < total && <a href={pageUrl(Number(page) + 1)}>{t("التالي", "Next")}</a>}
    </nav>}
  </>);
}
