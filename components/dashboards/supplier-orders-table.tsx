import { Eye } from "lucide-react";
import type { ReactNode, Ref } from "react";
import type { DemoItem } from "../../lib/demo-contract";
import styles from "./supplier-orders-table.module.css";

const copy = {
  ar: {
    columns: ["رقم الطلب", "التاجر", "المنتجات", "الكمية المطلوبة", "الحالة", "القيمة", "تاريخ الطلب", "الإجراءات"],
    missing: "غير متوفر",
    view: "عرض تفاصيل الطلب",
  },
  en: {
    columns: ["Order number", "Merchant", "Products", "Requested quantity", "Status", "Value", "Order date", "Actions"],
    missing: "Unavailable",
    view: "View order details",
  },
};

type Props = {
  lang: "ar" | "en";
  items: readonly DemoItem[];
  title: string;
  format: (value: number, money?: boolean) => string;
  formatDate: (value: string) => string;
  renderStatus: (value: string) => ReactNode;
  onOpen: (item: DemoItem, trigger: HTMLButtonElement) => void;
  linkedOrderTrigger: Ref<HTMLButtonElement>;
};

export default function SupplierOrdersTable({ lang, items, title, format, formatDate, renderStatus, onOpen, linkedOrderTrigger }: Props) {
  const text = copy[lang];
  const missing = <span aria-label={text.missing}>—</span>;

  return (
    <table className={styles.table} aria-label={title} role="table">
      <thead role="rowgroup">
        <tr role="row">
          {text.columns.map(column => <th key={column} scope="col" role="columnheader">{column}</th>)}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map(item => {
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
  );
}
