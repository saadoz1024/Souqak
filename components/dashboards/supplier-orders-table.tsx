import { ChevronLeft, ChevronRight, Eye } from "lucide-react";
import type { ReactNode, Ref } from "react";
import type { DemoItem } from "../../lib/demo-contract";
import styles from "./supplier-orders-table.module.css";

const pageSize = 10;

const copy = {
  ar: {
    pagination: "صفحات الطلبات", previous: "السابق", next: "التالي",
    range: "عرض {first} إلى {last} من {total} نتيجة",
    columns: ["رقم الطلب", "التاجر", "المنتجات", "الكمية المطلوبة", "الحالة", "القيمة", "تاريخ الطلب", "الإجراءات"],
    missing: "غير متوفر",
    view: "عرض تفاصيل الطلب",
  },
  en: {
    pagination: "Order pages", previous: "Previous", next: "Next",
    range: "Showing {first} to {last} of {total} results",
    columns: ["Order number", "Merchant", "Products", "Requested quantity", "Status", "Value", "Order date", "Actions"],
    missing: "Unavailable",
    view: "View order details",
  },
};

type Props = {
  lang: "ar" | "en";
  items: readonly DemoItem[];
  title: string;
  requestedPage: number;
  onPage: (page: number) => void;
  format: (value: number, money?: boolean) => string;
  formatDate: (value: string) => string;
  renderStatus: (value: string) => ReactNode;
  onOpen: (item: DemoItem, trigger: HTMLButtonElement) => void;
  linkedOrderTrigger: Ref<HTMLButtonElement>;
};

export default function SupplierOrdersTable({ lang, items, title, requestedPage, onPage, format, formatDate, renderStatus, onOpen, linkedOrderTrigger }: Props) {
  const text = copy[lang];
  const missing = <span aria-label={text.missing}>—</span>;

  const pageCount = Math.ceil(items.length / pageSize);
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, items.length);
  const Previous = lang === "ar" ? ChevronRight : ChevronLeft;
  const Next = lang === "ar" ? ChevronLeft : ChevronRight;
  const range = text.range.replace("{first}", format(start + 1))
    .replace("{last}", format(end)).replace("{total}", format(items.length));

  return (
    <>
      <table className={styles.table} aria-label={title} role="table">
        <thead role="rowgroup">
          <tr role="row">
            {text.columns.map(column => <th key={column} scope="col" role="columnheader">{column}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.slice(start, end).map(item => {
            const values = [
              missing,
              item.title[lang],
              item.quantity === undefined ? missing : <bdi>{format(item.quantity)}</bdi>,
              renderStatus(item.status),
              item.amountHalalas === undefined ? missing : <bdi>{format(item.amountHalalas, true)}</bdi>,
              <time dateTime={item.date}>{formatDate(item.date)}</time>,
            ];
            return (
              <tr key={item.id} role="row">
                <th className={styles.product} scope="row" role="rowheader">
                  <span className={styles.cardLabel} aria-hidden="true">{text.columns[0]}</span>
                  <strong><bdi>{item.id}</bdi></strong>
                </th>
                {values.map((value, index) => (
                  <td key={text.columns[index + 1]} role="cell">
                    <span className={styles.cardLabel} aria-hidden="true">{text.columns[index + 1]}</span>
                    {value}
                  </td>
                ))}
                <td className={styles.actions} role="cell">
                  <button type="button" data-testid={"row-" + item.id} aria-haspopup="dialog"
                    aria-label={text.view + " · " + item.title[lang] + " · " + item.id}
                    ref={item.id === "o1" ? linkedOrderTrigger : undefined}
                    onClick={event => onOpen(item, event.currentTarget)}>
                    <Eye size={18} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <footer className={styles.pagination}>
        <p aria-live="polite" aria-atomic="true">{range}</p>
        {pageCount > 1 && (
          <nav aria-label={text.pagination}>
            <button type="button" aria-disabled={page === 1}
              onClick={() => { if (page > 1) onPage(page - 1); }}>
              <Previous size={16} aria-hidden="true" />{text.previous}
            </button>
            <span aria-current="page">{format(page)}</span>
            <button type="button" aria-disabled={page === pageCount}
              onClick={() => { if (page < pageCount) onPage(page + 1); }}>
              {text.next}<Next size={16} aria-hidden="true" />
            </button>
          </nav>
        )}
      </footer>
    </>
  );
}
