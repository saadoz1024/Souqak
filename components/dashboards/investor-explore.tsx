"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeftRight, CalendarDays, ChevronDown, Store, X } from "lucide-react";
import type { DemoPeriod } from "../../lib/demo-contract";
import type { StoreComparison } from "../../lib/demo-discovery-contract";
import InvestorReport from "./investor-report";
import { comparisonCell, comparisonDate, metrics, readComparison } from "./investor-report-data";
import type { ComparisonLoader, ComparisonPair } from "./investor-report-data";
import styles from "./investor-explore.module.css";

type Props = {
  lang: "ar" | "en";
  period: DemoPeriod;
  load: ComparisonLoader;
  selection?: ComparisonPair;
  onSelection: (ids: ComparisonPair) => void;
};

type Result = StoreComparison | "denied" | "failed" | "missing";
type ReportRead = Exclude<Result, "failed">;
type Column = 0 | 1;
type Request = { period: DemoPeriod; load: ComparisonLoader; requiredPair?: ComparisonPair };

type TableProps = Omit<Props, "period"> & {
  data: StoreComparison;
  onReportOpen: (pair: ComparisonPair) => void;
  onReportRead: (result: ReportRead) => void;
};

function ComparisonTable({ data, lang, load, selection, onSelection, onReportOpen, onReportRead }: TableProps) {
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
    <section className={`${styles.panel} ${styles.comparisonPanel}`} aria-labelledby="comparison-title"
      onKeyDown={event => {
        if (event.key === "Escape" && editing !== null) {
          event.preventDefault();
          closeOptions();
        }
      }}>
      <div className={styles.reportToolbar}>
        <div className={styles.period}>
          <CalendarDays size={18} aria-hidden="true" />
          <span>
            <bdi>{comparisonDate(data.from, lang)}</bdi>
            {" – "}
            <bdi>{comparisonDate(data.asOf, lang)}</bdi>
          </span>
        </div>
        <InvestorReport key={JSON.stringify(chosen.map(store => store.id))} lang={lang}
          firstId={chosen[0].id} secondId={chosen[1].id} period={data.period} load={load}
          onOpen={onReportOpen} onRead={onReportRead} />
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
                  <bdi>{comparisonCell(store, metric.key, lang)}</bdi>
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
  const heading = useRef<HTMLHeadingElement>(null);
  const [reportPair, setReportPair] = useState<ComparisonPair>();
  const [request, setRequest] = useState<Request>({ period, load });
  const [response, setResponse] = useState<{
    request: Request; result: Result; reportInvalid?: boolean;
  }>();

  // A→B→A must start a new read even if B never returned.
  const matchingScope = request.period === period && request.load === load;
  if (!matchingScope) setRequest({ period, load, requiredPair: reportPair });
  const current = matchingScope && response?.request === request ? response : undefined;
  const result = current?.result ?? "loading";

  useLayoutEffect(() => {
    let active = true;
    queueMicrotask(async () => {
      if (!active) return;
      const value = await readComparison(request.load, request.period, request.requiredPair);
      if (active) setResponse({ request, result: value });
    });
    return () => { active = false; };
  }, [request]);

  useLayoutEffect(() => {
    // The workspace checks the session before it reveals the dashboard on return.
    const revalidate = () => flushSync(() => setRequest({ period, load, requiredPair: reportPair }));
    window.addEventListener("souqak-session-returned", revalidate);
    return () => window.removeEventListener("souqak-session-returned", revalidate);
  }, [period, load, reportPair]);

  function openReport(pair: ComparisonPair) {
    setReportPair(pair);
    onSelection(pair);
  }

  function selectPair(pair: ComparisonPair) {
    setReportPair(undefined);
    onSelection(pair);
  }

  const acceptReportRead = useCallback((result: ReportRead) => {
    // Update the summary while the modal still conceals it.
    setResponse({ request, result, reportInvalid: typeof result === "string" });
  }, [request]);

  useLayoutEffect(() => {
    if (current?.reportInvalid) heading.current?.focus({ preventScroll: true });
  }, [current]);

  return (
    <div className={styles.comparison} data-testid="investor-comparison">
      <div className={styles.heading}>
        <span className={styles.icon}><ArrowLeftRight size={22} aria-hidden="true" /></span>
        <h1 id="comparison-title" ref={heading} tabIndex={-1}>{ar ? "مقارنة المتاجر" : "Compare stores"}</h1>
      </div>
      {typeof result === "object" ? (
        <ComparisonTable data={result} lang={lang} load={load} selection={reportPair ?? selection}
          onSelection={selectPair} onReportOpen={openReport} onReportRead={acceptReportRead} />
      ) : (
        <div className={styles.notice} role="status">
          {result === "denied" ? (ar ? "لا يمكنك عرض هذه المقارنة." : "You can’t view this comparison.") :
            result === "loading" ? (ar ? "جارٍ تحميل المقارنة…" : "Loading comparison…") : (
              <>
                <span>{result === "missing"
                  ? (ar ? "لم يعد أحد المتجرين المحددين متاحًا للتقرير." : "A selected store is no longer available for the report.")
                  : (ar ? "تعذّر تحميل المقارنة." : "Couldn’t load the comparison.")}</span>
                <button type="button" onClick={() => {
                  heading.current?.focus();
                  setRequest({ period, load, requiredPair: reportPair });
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
