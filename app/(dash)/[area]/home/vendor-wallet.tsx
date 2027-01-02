import { Eye } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import { day, money } from "../../../../lib/supplier-format";
import { listWallet, readWalletTransaction, walletFilter, walletStatuses, type WalletTransaction } from "../../../../lib/server/vendor-wallet";
import panel from "../../../../components/dashboards/vendor-home.module.css";
import { openVendorPage, vendorLang, type VendorQuery } from "./vendor-page";
import { WalletReference } from "./wallet-reference";
import styles from "./vendor-wallet.module.css";

const words = {
  ar: {
    wallet: "المحفظة", transactions: "المعاملات التجريبية", detail: "تفاصيل المعاملة",
    status: "حالة المعاملة", all: "الكل", paid: "تم الدفع", transit: "قيد التحويل", rejected: "مرفوض",
    operation: "العملية", order: "رقم الطلب", amount: "المبلغ", date: "تاريخ الطلب", actions: "الإجراءات",
    earnings: "تحويل أرباح الطلبات", fee: "رسوم خدمة المنصة",
    open: "عرض التفاصيل", back: "العودة إلى المعاملات", pages: "صفحات المعاملات",
    next: "التالي", previous: "السابق", empty: "لا توجد معاملات بهذه الحالة.",
    missing: "لم نعثر على هذه المعاملة.", failure: "تعذّر تحميل المحفظة. حاول مرة أخرى.",
    denied: "تحتاج إلى صلاحية الشؤون المالية لعرض المحفظة.",
  },
  en: {
    wallet: "Wallet", transactions: "Synthetic transactions", detail: "Transaction details",
    status: "Transaction status", all: "All", paid: "Paid", transit: "In transfer", rejected: "Rejected",
    operation: "Transaction", order: "Order number", amount: "Amount", date: "Request date", actions: "Actions",
    earnings: "Order earnings transfer", fee: "Platform service fee",
    open: "View details", back: "Back to transactions", pages: "Transaction pages",
    next: "Next", previous: "Previous", empty: "No transactions match this filter.",
    missing: "We couldn’t find this transaction.", failure: "Couldn’t load the wallet. Try again.",
    denied: "You need finance access to view this wallet.",
  },
};

function facts(row: WalletTransaction, lang: Locale) {
  const t = words[lang];
  return [
    { label: t.operation, content: <span className={styles.operation}>{t[row.operation]}</span> },
    { label: t.order, content: <bdi className={styles.order}>#{row.orderNumber}</bdi> },
    { label: t.amount, content: <bdi className={styles.amount}>{money(row.amountMinor, lang)}</bdi> },
    { label: t.date, content: <time dateTime={row.recordedAt}>{day(row.recordedAt, lang)}</time> },
    { label: t.status, content: <span className={styles.status} data-status={row.status}>{t[row.status]}</span> },
  ];
}

export async function VendorWallet({ query }: { query: VendorQuery }) {
  const lang = await vendorLang();
  const t = words[lang];
  const filter = walletFilter(query);
  const selected = typeof query.transaction === "string" ? query.transaction : undefined;
  const address = (store: string, page = filter.page, transaction?: string, status = filter.status) => {
    const params = new URLSearchParams({ tab: "wallet" });
    if (store) params.set("store", store);
    if (status) params.set("status", status);
    if (page > 1) params.set("page", String(page));
    if (transaction) params.set("transaction", transaction);
    return "/vendor/home?" + params;
  };
  const view = await openVendorPage({
    query, lang, tab: "wallet", title: t.wallet, failure: t.failure, here: store => address(store, filter.page, selected),
  });
  if (!view.open) return view.view;
  const { store, member } = view;

  if (query.transaction !== undefined) {
    const result = await readWalletTransaction(member, selected);
    if (!result.ok && result.code === "denied") return view.denied(t.denied);
    if (!result.ok && result.code !== "invalid" && result.code !== "missing") return view.failed();
    return view.show(<section className={`${panel.panel} ${styles.wallet}`} aria-labelledby="wallet-detail">
      <a className={styles.action} href={address(store)}>{t.back}</a>
      <h2 id="wallet-detail">{t.detail}</h2>
      {result.ok ? <>
        <dl className={styles.facts}>{facts(result.value.transaction, lang).map(({ label, content }) =>
          <div key={label}><dt>{label}</dt><dd>{content}</dd></div>)}</dl>
        <WalletReference lang={lang} enabled={result.value.exportAllowed} account={member.accountId}
          href={`/api/vendor/wallet/${encodeURIComponent(store)}/${result.value.transaction.id}/reference`} />
      </> : <p role="status">{t.missing}</p>}
    </section>);
  }

  const result = await listWallet(member, query);
  if (!result.ok) return result.code === "denied" ? view.denied(t.denied) : view.failed();
  return view.show(<section className={`${panel.panel} ${styles.wallet} ${styles.ledger}`} aria-labelledby="wallet-transactions">
    <div className={styles.ledgerHead}>
      <h2 id="wallet-transactions">{t.transactions}</h2>
      <nav className={styles.filter} aria-label={t.status}>
        {(["", ...walletStatuses] as const).map(status => <a key={status} className={styles.action}
          aria-current={filter.status === status ? "true" : undefined}
          href={address(store, 1, undefined, status)}>{status ? t[status] : t.all}</a>)}
      </nav>
    </div>
    {result.value.items.length ? <table className={styles.table} role="table" aria-labelledby="wallet-transactions">
      <colgroup><col /><col className={styles.orderColumn} /><col /><col /><col /><col className={styles.actionColumn} /></colgroup>
      <thead role="rowgroup"><tr role="row">
        {[t.operation, t.order, t.amount, t.date, t.status, t.actions].map(label =>
          <th key={label} role="columnheader" scope="col">{label}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{result.value.items.map(row => <tr key={row.id} role="row">
        {facts(row, lang).map(({ label, content }) => <td key={label} role="cell">
          <span className={styles.mobileLabel} aria-hidden="true">{label}</span>{content}
        </td>)}
        <td role="cell"><a className={styles.rowAction} aria-label={`${t.open} · ${row.orderNumber}`}
          href={address(store, filter.page, row.id)}><Eye size={16} aria-hidden="true" /></a></td>
      </tr>)}</tbody>
    </table> : <p className={styles.empty} role="status">{t.empty}</p>}
    {(filter.page > 1 || result.value.hasNext) && <nav className={styles.pages} aria-label={t.pages}>
      {filter.page > 1 && <a className={styles.action} href={address(store, filter.page - 1)}>{t.previous}</a>}
      <span aria-current="page"><bdi>{filter.page}</bdi></span>
      {result.value.hasNext && <a className={styles.action} href={address(store, filter.page + 1)}>{t.next}</a>}
    </nav>}
  </section>);
}
