import { Factory } from "lucide-react";
import type { Locale, Text } from "../../lib/catalog";
import { countPieces, day } from "../../lib/supplier-format";
import { draftAddress, factoriesAddress } from "../../lib/supplier-manufacturing-draft";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import css from "./supplier-manufacturing.module.css";

/** Of list_requests, only what is shown here. */
export type DraftList = {
  page: number; pageSize: number; total: number;
  items: { id: string; number: string; category: Text | null; productType: Text | null; sku: string | null; quantity: number | null; createdAt: string }[];
};

/** The open drafts of one store. No factory sees any of them. */
export function SupplierManufacturingDrafts({ lang, store, storeName, list }: { lang: Locale; store: string; storeName: Text; list: DraftList }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { items, page, pageSize, total } = list, pages = Math.max(1, Math.ceil(total / pageSize));
  const none = <span className={css.none}>{t("لم يُكتب بعد", "Not written yet")}</span>;
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div><h1>{t("مسودات طلبات التصنيع", "Manufacturing request drafts")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("لم تُرسل، ولا يراها أي مصنع", "Not sent, and no factory sees them")}</p></div>
        <a className={quotes.main} href={factoriesAddress(store)}><Factory size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("اختر مصنعًا لمسودة جديدة", "Choose a factory for a new draft")}</span></a>
      </div>
      <section className={shared.panel} aria-label={t("المسودات", "Drafts")}>
        {items.length ? <ul className={css.drafts}>{items.map(one => (
          <li key={one.id}><a href={draftAddress(store, { draft: one.id })}>
            <span><b>{one.productType ? <bdi>{one.productType[lang]}</bdi> : none}</b><small><bdi>#{one.number}</bdi>{one.category && <> · <bdi>{one.category[lang]}</bdi></>}{one.sku && <> · <bdi>{one.sku}</bdi></>}</small></span>
            <span>{one.quantity === null ? none : countPieces(one.quantity, lang)}</span>
            <span>{day(one.createdAt, lang)}</span>
          </a></li>
        ))}</ul> : <p className={shared.empty}>{total ? t("لا توجد مسودات في هذه الصفحة.", "There are no drafts on this page.") : t("لا توجد مسودات محفوظة في هذا المتجر.", "This store has no saved drafts.")}</p>}
      </section>
      {(pages > 1 || page > 1) && <nav className={css.pages} aria-label={t("صفحات المسودات", "Pages of drafts")}>
        {page > 1 && <a className={quotes.line} href={draftAddress(store, { page: Math.min(page - 1, pages) })}>{t("السابق", "Previous")}</a>}
        <span>{t(`صفحة ${page} من ${pages}`, `Page ${page} of ${pages}`)}</span>
        {page < pages && <a className={quotes.line} href={draftAddress(store, { page: page + 1 })}>{t("التالي", "Next")}</a>}
      </nav>}
    </div>
  );
}
