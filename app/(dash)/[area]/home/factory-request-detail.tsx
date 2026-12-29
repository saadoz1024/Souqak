import styles from "../../../../components/dashboards/factory-home.module.css";
import type { FactoryRequest, Label } from "../../../../lib/server/manufacturing";

const timelineActions: Record<string, Label> = {
  create: { ar: "أُنشئ الطلب", en: "Request created" },
  edit: { ar: "عُدّل الطلب", en: "Request edited" },
  delete: { ar: "حُذف الطلب", en: "Request deleted" },
  send: { ar: "أُرسل الطلب إلى المصنع", en: "Request sent to factory" },
  withdraw: { ar: "سُحب الطلب", en: "Request withdrawn" },
  accept: { ar: "قُبل عرض السعر", en: "Quote accepted" },
  close: { ar: "أُغلق الطلب", en: "Request closed" },
  review: { ar: "بدأت مراجعة الطلب", en: "Request review started" },
  ready: { ar: "الطلب جاهز للتسعير", en: "Request ready for quote" },
  quote: { ar: "أُرسل عرض السعر", en: "Quote sent" },
  reject: { ar: "رُفض الطلب", en: "Request rejected" },
  plan: { ar: "خُطط لدفعة إنتاج", en: "Production batch planned" },
  start: { ar: "بدأت خطوة إنتاج", en: "Production step started" },
  finish: { ar: "اكتملت خطوة إنتاج", en: "Production step finished" },
  handover: { ar: "سُلّمت دفعة إنتاج", en: "Production batch handed over" },
  receive: { ar: "استُلمت دفعة إنتاج", en: "Production batch received" },
  end: { ar: "أُنهي التصنيع", en: "Manufacturing ended" },
  complete: { ar: "اكتمل التصنيع", en: "Manufacturing completed" },
};

const speeds = {
  economy: { ar: "اقتصادي", en: "Economy" },
  normal: { ar: "عادي", en: "Standard" },
  fast: { ar: "سريع", en: "Fast" },
};

const packaging = {
  none: { ar: "بدون تغليف", en: "No packaging" },
  basic: { ar: "أساسي", en: "Basic" },
  custom: { ar: "مخصص", en: "Custom" },
};

export function FactoryRequestDetail({ request, lang }: { request: FactoryRequest; lang: keyof Label }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const locale = lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB";
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Asia/Riyadh" });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
  const spec = request.specification;
  const fields = [
    [t("الفئة", "Category"), spec.category?.[lang]],
    [t("رمز المنتج", "Product code"), spec.sku],
    [t("الكمية", "Quantity"), spec.quantity],
    [t("المقاسات", "Sizes"), spec.sizes],
    [t("اللون", "Color"), spec.color?.[lang]],
    [t("نوع القماش", "Fabric type"), spec.fabric?.[lang]],
    [t("الطباعة", "Print"), spec.print?.[lang]],
    [t("سرعة التنفيذ", "Production speed"), spec.speed && speeds[spec.speed][lang]],
    [t("التغليف", "Packaging"), spec.packaging && packaging[spec.packaging][lang]],
    [t("تاريخ الطلب", "Request date"), <time dateTime={request.sentAt}>{date.format(new Date(request.sentAt))}</time>],
    [t("التاريخ المطلوب", "Requested date"), spec.wishedOn &&
      <time dateTime={spec.wishedOn}>{date.format(new Date(spec.wishedOn))}</time>],
    [t("المتطلبات", "Requirements"), spec.requirements],
    [t("ملاحظات", "Notes"), spec.notes],
  ] as const;

  return <>
    <section className={styles.detail} aria-labelledby="factory-request-specifications">
      <h3 id="factory-request-specifications">{t("مواصفات الطلب", "Request specifications")}</h3>
      <dl>{fields.map(([label, value]) => value != null && value !== "" &&
        <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
    </section>
    <section className={styles.detail} aria-labelledby="factory-request-timeline">
      <h3 id="factory-request-timeline">{t("سجل الطلب", "Request timeline")}</h3>
      {request.timeline.length ? <ol className={styles.noticeList} role="list">{request.timeline.map(({ action, at }, index) =>
        <li key={index} className={styles.bar}>
          <span>{Object.hasOwn(timelineActions, action) ? timelineActions[action][lang] : t("تم تحديث الطلب", "Request updated")}</span>
          <time dateTime={at}>{dateTime.format(new Date(at))}</time>
        </li>)}</ol> : <p className={styles.empty}>{t("لا توجد تحديثات لهذا الطلب.", "No updates for this request.")}</p>}
    </section>
  </>;
}
