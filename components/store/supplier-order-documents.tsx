import type { Locale } from "../../lib/catalog";
import drawer from "./supplier-drawer.module.css";

/** What the server answered: the references, or why there are none to show. */
export type OrderDocuments = string[] | "denied" | "failed";

/** The reference of each document paired with this order, as plain text. Nothing here opens or downloads a document. */
export function SupplierOrderDocuments({ lang, documents }: { lang: Locale; documents: OrderDocuments }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const references = Array.isArray(documents) ? documents : [];
  const said = documents === "denied" ? t("ليست لديك صلاحية الاطلاع على مستندات الطلبات.", "You do not have the right to see order documents.")
    : documents === "failed" ? t("تعذّرت قراءة مستندات هذا الطلب الآن. افتح الطلب مرة أخرى بعد قليل.", "The documents of this order could not be read just now. Open the order again in a moment.")
    : references.length ? null : t("لا يوجد مستند متاح لهذا الطلب.", "No document is available for this order.");
  return (
    <section aria-labelledby="order-documents">
      <h3 id="order-documents">{t("المستندات", "Documents")}</h3>
      {said ? <p className={drawer.card}>{said}</p> : (
        <dl className={drawer.facts}>
          <div className={drawer.wide}><dt>{references.length > 1 ? t("مراجع المستندات", "Document references") : t("مرجع المستند", "Document reference")}</dt>
            {references.map(id => <dd key={id}><bdi dir="ltr">{id}</bdi></dd>)}</div>
        </dl>
      )}
    </section>
  );
}
