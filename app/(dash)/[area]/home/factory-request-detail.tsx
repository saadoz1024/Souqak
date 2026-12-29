import { FileText, Star } from "lucide-react";
import type { FactoryRequest, Label } from "../../../../lib/server/manufacturing";
import { FactoryFilesRetry } from "./factory-protected-request";
import styles from "./factory-request-drawer.module.css";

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

/** F003. Each part is there only when the server has something for it. */
export function FactoryRequestDetail({ request, files, lang }: {
  request: FactoryRequest;
  /** Null when the person may not see them, undefined when they could not be loaded. */
  files: { id: string; name: string; bytes: number }[] | null | undefined;
  lang: keyof Label;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const locale = lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB";
  const date = new Intl.DateTimeFormat(locale, {
    day: "numeric", month: lang === "ar" ? "long" : "short", year: "numeric", timeZone: "Asia/Riyadh",
  });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Riyadh" });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const size = (bytes: number) => bytes < 1024 * 1024
    ? `${number.format(Math.max(1, Math.round(bytes / 1024)))} ${t("كيلوبايت", "KB")}`
    : `${number.format(bytes / 1024 / 1024)} ${t("ميجابايت", "MB")}`;
  const { specification: spec, trader } = request;
  const fabric = t("نوع القماش", "Fabric type"), total = t("إجمالي الكمية", "Total quantity");
  const fields = [
    [t("المقاسات", "Sizes"), spec.sizes],
    [t("اللون", "Color"), spec.color?.[lang]],
    [fabric, spec.fabric?.[lang]],
    [t("الطباعة", "Print"), spec.print?.[lang]],
    [t("تاريخ الطلب", "Request date"), <time dateTime={request.sentAt}>{date.format(new Date(request.sentAt))}</time>],
    [t("التاريخ المطلوب", "Requested date"), spec.wishedOn &&
      <time dateTime={spec.wishedOn}>{date.format(new Date(spec.wishedOn))}</time>],
    [t("الفئة", "Category"), spec.category?.[lang]],
    [t("رمز المنتج", "Product code"), spec.sku],
    [t("سرعة التنفيذ", "Production speed"), spec.speed && speeds[spec.speed][lang]],
    [t("التغليف", "Packaging"), spec.packaging && packaging[spec.packaging][lang]],
    [t("المتطلبات", "Requirements"), spec.requirements],
  ] as const;
  const amounts = [
    [t("الحد الأدنى (MOQ)", "Minimum (MOQ)"), request.factory.minimumUnits],
    [total, spec.quantity],
  ] as const;

  return <>
    {trader && <section className={styles.merchant} aria-label={t("التاجر", "Merchant")}>
      <p className={styles.merchantName}><bdi>{trader.name[lang]}</bdi></p>
      {trader.category && <p><bdi>{trader.category[lang]}</bdi></p>}
      <p className={styles.merchantFacts}>
        {trader.city && <bdi>{trader.city[lang]}</bdi>}
        {trader.rating > 0 && <span><Star size={17} aria-hidden="true" /> <bdi>{number.format(trader.rating)}</bdi> {t("التقييم", "Rating")}</span>}
      </p>
    </section>}
    <section className={styles.part} aria-labelledby="factory-request-specifications">
      <h3 id="factory-request-specifications">{t("مواصفات الطلب", "Request specifications")}</h3>
      <dl className={styles.rows}>{fields.map(([label, value]) => value != null && value !== "" &&
        <div key={label} className={label === fabric ? styles.marked : undefined}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
      <dl className={styles.cards}>
        {amounts.map(([label, value]) => value != null &&
          <div key={label} className={label === total ? styles.marked : undefined}><dt>{label}</dt><dd><bdi>{number.format(value)}</bdi> {t("قطعة", "units")}</dd></div>)}
        {spec.notes && <div className={styles.notes}><dt>{t("ملاحظات التاجر", "Merchant notes")}</dt><dd dir="auto">{spec.notes}</dd></div>}
      </dl>
    </section>
    {files !== null && <section className={styles.part} aria-labelledby="factory-request-files">
      <h3 id="factory-request-files" className={styles.filesHeading} tabIndex={-1}>{t("الملفات المرفقة", "Attached files")}{files && files.length > 0 && <> <bdi>({files.length})</bdi></>}</h3>
      {files === undefined ? <div className={styles.filesFailed}>
        <p role="alert">{t("تعذّر تحميل الملفات. أعد المحاولة لتحميلها.", "Couldn’t load the files. Retry to load them.")}</p>
        <FactoryFilesRetry lang={lang} headingId="factory-request-files" />
      </div>
        : files.length === 0 ? <p>{t("لا توجد ملفات مرفقة.", "No files attached.")}</p> : <>
          <ul className={styles.files} role="list">{files.map(file => <li key={file.id}>
            <FileText size={32} strokeWidth={1.5} aria-hidden="true" />
            <span><bdi>{file.name}</bdi><small>{size(file.bytes)}</small></span>
          </li>)}</ul>
          {/* The app has no file storage yet (fileServices), so a download would always be refused. */}
          <p>{t("لا يمكن فتح الملفات هنا بعد.", "Files can’t be opened here yet.")}</p>
        </>}
    </section>}
    {/* Under the files, above the actions, newest first: the owner's decision of 29 December 2026. The server sends
        only this factory's own recorded steps, already in that order. */}
    <section className={styles.part} aria-labelledby="factory-request-timeline">
      <h3 id="factory-request-timeline">{t("سجل الطلب", "Request timeline")}</h3>
      {request.timeline.length ? <ol className={styles.history} role="list">{request.timeline.map(({ action, at }, index) =>
        <li key={index}>
          <span>{Object.hasOwn(timelineActions, action) ? timelineActions[action][lang] : t("تم تحديث الطلب", "Request updated")}</span>
          <time dateTime={at}>{date.format(new Date(at))}{t("،", ",")} {time.format(new Date(at))}</time>
        </li>)}</ol> : <p>{t("لا توجد تحديثات لهذا الطلب.", "No updates for this request.")}</p>}
    </section>
  </>;
}
