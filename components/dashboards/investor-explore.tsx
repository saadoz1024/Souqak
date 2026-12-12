"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, CalendarDays, ChevronDown, Store, X } from "lucide-react";
import type { DemoPeriod } from "../../lib/demo-contract";
import type { ComparedStore, StoreComparison } from "../../lib/demo-discovery-contract";
import styles from "./investor-explore.module.css";

type Props = {
  lang: "ar" | "en";
  period: DemoPeriod;
  load: () => Promise<StoreComparison | null>;
  selection?: [string,string];
  onSelection: (ids: [string,string]) => void;
};

type Result = StoreComparison | "denied" | "failed";
type Column = 0 | 1;

const metrics = [
  { key: "orderCount", ar: "عدد الطلبات", en: "Order count" },
  { key: "totalHalalas", ar: "إجمالي قيمة الطلبات", en: "Total order value" },
  { key: "averageOrderHalalas", ar: "متوسط قيمة الطلب", en: "Average order value" },
  { key: "activeDays", ar: "الأيام النشطة", en: "Active days" },
] as const;

async function readComparison(load: Props["load"], period: DemoPeriod): Promise<Result> {
  try {
    const data = await load();
    if (data === null) return "denied";
    if (data.period !== period || !data.illustrative || data.source !== "synthetic-order-samples") {
      return "failed";
    }
    return data;
  } catch {
    return "failed";
  }
}

function cell(store: ComparedStore, key: typeof metrics[number]["key"], lang: Props["lang"]) {
  const ar = lang === "ar";
  if (!store.available) return ar ? "غير متاح" : "Unavailable";
  if (key === "averageOrderHalalas" && store.orderCount === 0) {
    return ar ? "لا ينطبق" : "Not applicable";
  }
  const value = store[key];
  if (value === null || store.orderCount === null) return ar ? "لا توجد بيانات" : "No coverage";
  const locale = ar ? "ar-SA-u-nu-arab" : "en";
  if (key === "totalHalalas" || key === "averageOrderHalalas") {
    return (value / 100).toLocaleString(locale, { style: "currency", currency: "SAR" });
  }
  return value.toLocaleString(locale);
}

function ComparisonTable({ data, lang, selection, onSelection }: { data: StoreComparison } & Pick<Props,"lang"|"selection"|"onSelection">) {
  const ar = lang === "ar";
  // Resolve IDs only against this period's authorized rows, even if their order changed.
  const pair = [0,1].map(slot => data.items.findIndex(store=>store.id===selection?.[slot]));
  for (const slot of [0,1]) {
    if (pair[slot] === -1) pair[slot]=data.items.findIndex((_,i)=>!pair.includes(i));
  }
  const [editing, setEditing] = useState<Column | null>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);
  const options = useRef<HTMLDivElement>(null);
  const chosen = pair.map(index => data.items[index]);
  const formatDate = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });

  useEffect(() => {
    if (editing !== null) options.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
  }, [editing]);

  function closeOptions() {
    if (editing !== null) triggers.current[editing]?.focus();
    setEditing(null);
  }

  if (data.items.length < 2) {
    return (
      <p className={styles.notice} role="status">
        {ar ? "لا تتضمن هذه الفترة متجرين للمقارنة. اختر فترة أخرى." :
          "This period has fewer than two stores. Choose another period to compare."}
      </p>
    );
  }

  return (
    <section className={styles.panel} aria-labelledby="comparison-title"
      onKeyDown={event => {
        if (event.key === "Escape" && editing !== null) {
          event.preventDefault();
          closeOptions();
        }
      }}>
      <div className={styles.period}>
        <CalendarDays size={18} aria-hidden="true" />
        <span>
          <bdi>{formatDate.format(new Date(data.from))}</bdi>
          {" – "}
          <bdi>{formatDate.format(new Date(data.asOf))}</bdi>
        </span>
      </div>

      {selection && chosen.some((store, i) => store.id !== selection[i]) && (
        <p className={styles.notice} role="status" data-testid="replacement-notice">
          {ar ? "تغيّر اختيار المتاجر لأن أحدها لم يعد متاحًا. يمكنك اختيار بديل من عنوان العمود."
            : "A selected store is no longer available. We’ve shown another store. Change it from the column heading."}
        </p>
      )}
      {editing !== null && (
        <div className={styles.chooser} id="comparison-options">
          <div className={styles.between}>
            <h2>{ar ? "اختر متجرًا بدلًا من " : "Select a replacement for "}{chosen[editing].name[lang]}</h2>
            <button type="button" className={styles.close} onClick={closeOptions}
              aria-label={ar ? "إلغاء الاختيار" : "Cancel selection"}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.options} ref={options} data-testid="store-options">
            {data.items.map((store, index) => !pair.includes(index) && (
              <button type="button" key={store.id} onClick={() => {
                onSelection(editing === 0 ? [store.id, chosen[1].id] : [chosen[0].id, store.id]);
                closeOptions();
              }}>
                <Store size={17} aria-hidden="true" />
                <span>{store.name[lang]}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <table className={styles.table} aria-labelledby="comparison-title">
        <thead>
          <tr>
            <th scope="col">{ar ? "المؤشر" : "Metric"}</th>
            {chosen.map((store, index) => (
              <th scope="col" key={index}>
                {data.items.length > 2 ? (
                  <button type="button" ref={node => { triggers.current[index] = node; }}
                    data-testid={"change-store-" + index}
                    aria-expanded={editing === index}
                    aria-controls={editing === index ? "comparison-options" : undefined}
                    aria-label={(ar ? "تغيير المتجر، " : "Change store, ") + store.name[lang]}
                    onClick={() => setEditing(editing === index ? null : index === 0 ? 0 : 1)}>
                    <span>{store.name[lang]}</span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                ) : <span>{store.name[lang]}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.map(metric => (
            <tr key={metric.key} data-testid={"comparison-" + metric.key}>
              <th scope="row">{metric[lang]}</th>
              {chosen.map(store => (
                <td key={store.id}>
                  <bdi>{cell(store, metric.key, lang)}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.note} aria-live="polite">
        {ar ? "بيانات طلبات تجريبية فقط. تُطبَّق الفترة على الطلبات وتبقى كل المتاجر المتاحة للاختيار. اليوم النشط هو يوم سُجّل فيه طلب واحد على الأقل." :
          "Synthetic order samples only. The period filters orders across all eligible stores. An active day has at least one order."}
        {chosen.some(store => !store.available || store.orderCount === null) &&
          (ar ? " غياب البيانات لا يعني عدم وجود طلبات." : " Missing data does not mean zero orders.")}
        {chosen.some(store => store.available && store.orderCount === 0) &&
          (ar ? " لا يُحسب المتوسط دون طلبات." : " An average requires at least one order.")}
      </p>
    </section>
  );
}

export default function InvestorExplore({ lang, period, load, selection, onSelection }: Props) {
  const ar = lang === "ar";
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    period: DemoPeriod; load: Props["load"]; attempt: number; result: Result;
  }>();

  // Never show a previous period or reader's data while a new request is pending.
  const result = response?.period === period && response.load === load && response.attempt === attempt
    ? response.result : "loading";

  useEffect(() => {
    let current = true;
    queueMicrotask(async () => {
      if (!current) return;
      const value = await readComparison(load, period);
      if (current) setResponse({ period, load, attempt, result: value });
    });
    return () => { current = false; };
  }, [load, period, attempt]);

  return (
    <div className={styles.comparison} data-testid="investor-comparison">
      <div className={styles.heading}>
        <span className={styles.icon}><ArrowLeftRight size={22} aria-hidden="true" /></span>
        <h1 id="comparison-title" tabIndex={-1}>{ar ? "مقارنة المتاجر" : "Compare stores"}</h1>
      </div>
      {typeof result === "object" ? (
        <ComparisonTable data={result} lang={lang} selection={selection} onSelection={onSelection} />
      ) : (
        <div className={styles.notice} role="status">
          {result === "denied" ? (ar ? "لا يمكنك عرض هذه المقارنة." : "You can’t view this comparison.") :
            result === "loading" ? (ar ? "جارٍ تحميل المقارنة…" : "Loading comparison…") : (
              <>
                <span>{ar ? "تعذّر تحميل المقارنة." : "Couldn’t load the comparison."}</span>
                <button type="button" onClick={() => {
                  document.getElementById("comparison-title")?.focus();
                  setAttempt(value => value + 1);
                }}>
                  {ar ? "إعادة المحاولة" : "Retry"}
                </button>
              </>
            )}
        </div>
      )}
    </div>
  );
}
