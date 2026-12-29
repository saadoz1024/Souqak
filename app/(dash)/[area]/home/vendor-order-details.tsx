import type { Locale } from "../../../../lib/catalog";
import type { StoreOrderDetails } from "../../../../lib/server/orders";
import { countPieces, day, money } from "../../../../lib/supplier-format";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import own from "./vendor-order-drawer.module.css";
import { VendorOrderDrawer } from "./vendor-order-drawer";

/** One order, to read. The frame also draws the customer, the payment, pictures and three actions. The first two are the customer's
 * and stay out (VEN-005), and the rest is not part of it. Null: this store has no such order, and nothing says why. */
export function VendorOrderDetails({ lang, order, state, closeHref }: {
  lang: Locale;
  order: StoreOrderDetails | null;
  /** The state in the words of the list. */
  state: { key: string; word: string } | null;
  closeHref: string;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (!order) return <VendorOrderDrawer lang={lang} closeHref={closeHref}>
    <p role="status">{t("لم نعثر على هذا الطلب.", "We couldn’t find this order.")}</p>
  </VendorOrderDrawer>;
  const pieces = order.lines.reduce((sum, { quantity }) => sum + quantity, 0);
  return <VendorOrderDrawer lang={lang} closeHref={closeHref} number={order.number}
    status={state && <span className={own.state} data-state={state.key}>{state.word}</span>}>
    <dl className={drawer.facts}>
      <div className={drawer.wide}><dt>{t("تاريخ الطلب", "Order date")}</dt>
        <dd><time dateTime={order.placedAt}>{day(order.placedAt, lang)}</time></dd></div>
    </dl>
    <h3>{t("المنتجات", "Products")} (<bdi>{order.lines.length}</bdi>)</h3>
    <ul className={drawer.lines}>{order.lines.map(line => {
      const option = lang === "ar" ? line.optionAr : line.optionEn;
      return <li key={line.line}><div>
        {option && <span className={drawer.tag}><bdi>{option}</bdi></span>}
        <p><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi></p>
        <div className={drawer.price}>
          <span className={drawer.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity}</bdi></span>
          <span><small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small>
            <b><bdi>{money(line.amountMinor, lang)}</bdi></b></span>
        </div>
      </div></li>;
    })}</ul>
    <h3>{t("ملخص الطلب", "Order summary")}</h3>
    <dl className={drawer.sum}>
      <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countPieces(pieces, lang)})</dt><dd><bdi>{money(order.itemsMinor, lang)}</bdi></dd></div>
      {order.discountMinor > 0 && <div className={drawer.good}><dt>{t("التوفير", "Savings")}</dt>
        <dd><bdi>-{money(order.discountMinor, lang)}</bdi></dd></div>}
      <div className={`${own.apart} ${order.shippingMinor ? "" : drawer.good}`}><dt>{t("الشحن", "Shipping")}</dt>
        <dd>{order.shippingMinor ? <bdi>{money(order.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
      {order.taxMinor > 0 && <div><dt>{t("الضريبة", "Tax")}</dt><dd><bdi>{money(order.taxMinor, lang)}</bdi></dd></div>}
      <div className={drawer.total}><dt>{t("الإجمالي", "Total")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
    </dl>
  </VendorOrderDrawer>;
}
