import { ChevronLeft, ChevronRight, Eye, FileClock, PackageMinus, ReceiptText, ShoppingCart } from "lucide-react";
import type { Locale } from "../../lib/catalog";
import type { SupplierWork } from "../../lib/server/supplier-home";
import { countPieces, day, money } from "../../lib/supplier-format";
import { inventoryAddress, readInventory, settingsAddress, stockWords } from "../../lib/supplier-inventory";
import { ordersAddress, readOrders, stageWords } from "../../lib/supplier-orders";
import { quotesAddress, readQuotes, statuses, statusWords, type Status } from "../../lib/supplier-quotes";
import { ReadAgain } from "./read-again";
import shared from "./products.module.css";
import drawer from "./supplier-drawer.module.css";
import css from "./supplier-home.module.css";

const none = new URLSearchParams();

/** The supplier's home, S001. Every number is one that the list behind it counts too, and opens that list. */
export function SupplierHome({ lang, store, storeName, work }: {
  lang: Locale;
  store: string;
  storeName: { ar: string; en: string };
  work: SupplierWork;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const count = (value: number) => <bdi>{value.toLocaleString("en-US")}</bdi>;
  const { quotes, requests, newOrders, stock } = work;
  const quotesOf = (status: Status, quote = "") => quotesAddress(store, readQuotes(none), { status, quote });
  const lowStock = inventoryAddress(store, readInventory(none), { stock: "low" });
  const most = Math.max(...statuses.map(status => quotes[status] ?? 0));
  const Next = lang === "ar" ? ChevronLeft : ChevronRight;
  const unset = stock.threshold === null;
  const quoteCard = (status: Status) => ({ key: status, group: t("عروض الأسعار", "Quotes"), words: statusWords[status], value: quotes[status] ?? 0, href: quotesOf(status) });
  const cards = [
    { ...quoteCard("requested"), Icon: FileClock },
    { ...quoteCard("offered"), Icon: ReceiptText },
    { key: "orders", Icon: ShoppingCart, group: t("الطلبات", "Orders"), words: stageWords.new, value: newOrders, href: ordersAddress(store, readOrders(none), { stage: "new" }) },
    { key: "low", Icon: PackageMinus, group: t("المنتجات", "Products"), words: stockWords.low,
      value: unset ? null : stock.low, href: unset ? settingsAddress(store) : lowStock },
  ];
  const head = (id: string, title: string, href?: string) => (
    <div className={css.cardHead}><h2 id={id}>{title}</h2>
      {href && <a href={href} aria-label={t("عرض الكل: ", "Show all: ") + title}>{t("عرض الكل", "Show all")}<Next size={16} strokeWidth={1.5} aria-hidden="true" /></a>}</div>
  );

  return (
    <div className={shared.page}>
      <ReadAgain />
      <div className={shared.head}>
        <div>
          <h1>{t("أهلاً بك", "Welcome")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("ما ينتظرك في متجرك الآن", "What is waiting for you in your store now")}</p>
        </div>
      </div>

      <ul className={drawer.figures + " " + css.figures}>
        {cards.map(({ key, Icon, group, words, value, href }) => (
          <li key={key} data-card={key}><span className={drawer.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><a className={css.whole} href={href} aria-label={`${group}: ${t(...words)}, ${value?.toLocaleString("en-US") ?? t("لم يُحدد. افتح إعدادات المتجر", "Not set. Open the store settings")}`}>{group}: {t(...words)}</a>
              <b>{value === null ? <span className={css.unset}>{t("لم يُحدد", "Not set")}</span> : count(value)}</b></span></li>
        ))}
      </ul>

      <section className={css.card} aria-labelledby="requests">
        {head("requests", t("طلبات عرض السعر الجديدة", "New quote requests"), requests.length ? quotesOf("requested") : undefined)}
        {requests.length ? (
          <div className={shared.panel + " " + css.table}>
            <table className={shared.list + " " + css.list} role="table" aria-labelledby="requests">
              <thead role="rowgroup"><tr role="row">
                {[t("التاجر", "Trader"), t("رقم العرض", "Quote number"), t("القيمة", "Value"), t("تاريخ الطلب", "Request date"), t("الإجراءات", "Actions")]
                  .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {requests.map(one => (
                  <tr role="row" key={one.id} data-quote={one.id}>
                    <td role="cell" data-l={t("التاجر", "Trader")}><span className={shared.cutText} title={one.partner.name[lang]}><bdi>{one.partner.name[lang]}</bdi></span></td>
                    <td role="cell" data-l={t("رقم العرض", "Quote number")}><b><bdi>{one.number}</bdi></b></td>
                    <td role="cell" data-l={t("القيمة", "Value")}>{one.totalMinor === null ? "-" : <bdi>{money(one.totalMinor, lang)}</bdi>}</td>
                    <td role="cell" data-l={t("تاريخ الطلب", "Request date")}>{day(one.createdAt, lang)}</td>
                    <td role="cell" data-l={t("الإجراءات", "Actions")}><a className={shared.act + " " + css.see} href={quotesOf("requested", one.id)}
                      aria-label={t("عرض تفاصيل العرض ", "Show the details of quote ") + one.number}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={css.none}>{t("لا يوجد طلب ينتظر عرضك الآن.", "No request is waiting for your quote now.")}</p>}
      </section>

      <div className={css.lower}>
        <section className={css.card} aria-labelledby="states">
          {head("states", t("عروض الأسعار حسب الحالة", "Quotes by status"))}
          {most ? (
            <ul className={css.bars}>
              {statuses.map(status => (
                <li key={status} data-status={status}><a href={quotesOf(status)}><span>{t(...statusWords[status])}</span>
                  <span className={css.track} aria-hidden="true"><span style={{ inlineSize: 100 * (quotes[status] ?? 0) / most + "%" }} /></span>
                  <b>{count(quotes[status] ?? 0)}</b></a></li>
              ))}
            </ul>
          ) : <p className={css.none}>{t("لا توجد عروض أسعار في هذا المتجر بعد.", "This store has no quotes yet.")}</p>}
        </section>

        <section className={css.card} aria-labelledby="stock">
          {head("stock", t("تنبيهات المخزون", "Inventory alerts"), stock.items.length ? lowStock : undefined)}
          {unset ? <p className={css.none}>{t("لم يُحدد بعد متى يُعد المخزون منخفضًا.", "Nobody has set yet when stock counts as low.")}{" "}
            <a href={settingsAddress(store)}>{t("افتح إعدادات المتجر", "Open the store settings")}</a></p>
            : stock.items.length ? (
              <ul className={css.alerts}>
                {stock.items.map(one => (
                  <li key={one.id} data-product={one.id}><div><b><bdi>{lang === "ar" ? one.nameAr : one.nameEn}</bdi></b>
                    <small>{t("الكمية المتبقية:", "Quantity left:")} {countPieces(one.stock, lang)}</small></div>
                    <span className={shared.pill + " " + shared.wait}>{t(...stockWords.low)}</span></li>
                ))}
              </ul>
            ) : <p className={css.none}>{t("لا يوجد منتج بمخزون منخفض.", "No product is low in stock.")}</p>}
          {stock.unknown && !unset && <p className={css.note}>{t("المنتجات التي لم تُدخل كميتها غير محسوبة هنا.", "Products without an entered quantity are not counted here.")}</p>}
        </section>
      </div>
    </div>
  );
}
