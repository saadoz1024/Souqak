import type { Locale } from "../../lib/catalog";
import { moment } from "../../lib/supplier-alerts";
import { orderEvents, type OrderEvent } from "../../lib/supplier-order-timeline";
import type { WholesaleOrder } from "../../lib/supplier-orders";
import css from "./supplier-order-timeline.module.css";

const words: Record<OrderEvent["kind"], readonly [ar: string, en: string]> = {
  placed: ["وصل الطلب", "Order placed"],
  accepted: ["قُبل الطلب", "Order accepted"],
  parcel_made: ["جُهّز الطرد", "Parcel prepared"],
  parcel_shipped: ["شُحن الطرد", "Parcel shipped"],
  shipped: ["شُحن الطلب", "Order shipped"],
  received: ["أكّد التاجر الاستلام", "Trader confirmed receipt"],
  cancelled: ["أُلغي الطلب", "Order cancelled"],
};

/** What happened to this order, newest first, like the factory's request timeline. No notes and no names of people. */
export function SupplierOrderTimeline({ lang, order }: { lang: Locale; order: WholesaleOrder }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <section aria-labelledby="order-timeline">
      <h3 id="order-timeline">{t("سجل الطلب", "Order timeline")}</h3>
      <ol className={css.events} role="list">
        {orderEvents(order).map(({ kind, at, parcel }) => (
          <li key={kind + (parcel ?? "")} data-event={kind}>
            <b>{t(...words[kind])}{parcel && <> <bdi>{parcel}</bdi></>}</b>
            {at ? <time dateTime={at}>{moment(at, lang)}</time> : <span>{t("الوقت غير متاح هنا", "Time not available here")}</span>}
          </li>
        ))}
      </ol>
      {/* Cancelling also removes the parcels that were waiting. */}
      {order.stage === "cancelled" && <p className={css.gap}>{t("إن حدثت خطوات أخرى قبل الإلغاء فهي غير متاحة هنا.", "Any other steps before the cancellation are not available here.")}</p>}
    </section>
  );
}
