import { Star } from "lucide-react";
import type { ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import type { SupplierProfile } from "../../../../lib/demo-contract";
import { OpeningLink } from "./vendor-supplier-choice";
import compare from "./vendor-supplier-compare.module.css";
import page from "./vendor-suppliers.module.css";

export const comparisonTitle: Record<Locale, string> = { ar: "مقارنة المورّدين", en: "Compare suppliers" };

/** Two suppliers side by side, or one and the same answer for every choice that is not two listed suppliers.
 * No value is marked as the better one. The explicit roles keep it a table for a screen reader on the phone, where the
 * rows are laid out as grids. */
export function SupplierComparison({ lang, pair, back, open, number, money }: {
  lang: Locale;
  pair: readonly SupplierProfile[] | null;
  /** The list with its filter and choice. */
  back: string;
  /** The address of one supplier's own page. */
  open: (id: string) => string;
  number: (value: number) => string;
  money: (halalas: number) => string;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const trail = (link: ReactNode) => <nav className={page.trail} aria-label={t("مسار الصفحة", "Breadcrumb")}>
    {link}
    <span aria-hidden="true">/</span>
    <span aria-current="page">{comparisonTitle[lang]}</span>
  </nav>;
  const suppliers = t("المورّدون", "Suppliers");
  if (!pair) return <>
    {trail(<a href={back}>{suppliers}</a>)}
    <div className={`${styles.empty} ${page.none}`}>
      <p role="alert" data-testid="compare-problem">{t("تعذّرت هذه المقارنة. اختر مورّدَين من القائمة.",
        "We couldn’t make this comparison. Choose two suppliers from the list.")}</p>
      <a className={styles.secondary} data-testid="compare-back" href={back}>{t("العودة إلى المورّدين", "Back to suppliers")}</a>
    </div>
  </>;
  const rows: [field: string, name: string, value: (supplier: SupplierProfile) => ReactNode][] = [
    ["category", t("الفئة", "Category"), ({ category }) => category[lang]],
    ["city", t("المدينة", "City"), ({ city }) => city[lang]],
    ["rating", t("التقييم", "Rating"), ({ rating }) => <span className={compare.rating}><Star aria-hidden="true" size={16} />{number(rating)}</span>],
    ["minimum", t("الحد الأدنى للطلب", "Minimum order"), ({ minimumHalalas }) => <strong>{money(minimumHalalas)}</strong>],
    ["products", t("المنتجات المدرجة", "Listed products"), ({ products }) => products.length
      ? <ul>{products.map((product, n) => <li key={n}>{product[lang]}</li>)}</ul>
      : <span className={styles.muted}>{t("لا توجد منتجات مدرجة.", "No products listed.")}</span>],
  ];
  return <>
    {trail(<a data-testid="compare-back" href={back}>{suppliers}</a>)}
    <div className={`${styles.panel} ${compare.table}`} data-testid="compare-result">
      <table role="table" aria-label={comparisonTitle[lang]}>
        <thead role="rowgroup"><tr role="row">
          <td role="cell"><span className={compare.spoken}>{t("المورّد", "Supplier")}</span></td>
          {pair.map(({ id, name }) => <th key={id} role="columnheader" scope="col" data-testid={`compare-${id}-name`}>
            <OpeningLink id={"open-" + id} href={open(id)}>{name[lang]}</OpeningLink>
          </th>)}
        </tr></thead>
        <tbody role="rowgroup">{rows.map(([field, name, value]) => <tr key={field} role="row">
          <th role="rowheader" scope="row">{name}</th>
          {pair.map(supplier => <td key={supplier.id} role="cell" data-testid={`compare-${supplier.id}-${field}`}>{value(supplier)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
