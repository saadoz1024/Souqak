import { useId, useLayoutEffect, useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import type { DemoPeriod } from "../../lib/demo-contract";
import type { StoreComparison } from "../../lib/demo-discovery-contract";
import { comparisonCell, comparisonDate, metrics, readInvestorReport, reportCoverage } from "./investor-report-data";
import type { ComparisonLoader, ComparisonPair } from "./investor-report-data";
import styles from "./investor-explore.module.css";

type Props = {
  lang: "ar" | "en";
  firstId: string;
  secondId: string;
  period: DemoPeriod;
  load: ComparisonLoader;
  onOpen: (pair: ComparisonPair) => void;
  onRead: (result: StoreComparison | "denied" | "missing") => void;
};

type Report = Extract<Awaited<ReturnType<typeof readInvestorReport>>, object>;

export default function InvestorReport({ lang, firstId, secondId, period, load, onOpen, onRead }: Props) {
  const ar = lang === "ar";
  const [result, setResult] = useState<Report | "loading" | "failed" | null>(null);
  const open = result !== null;
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const read = useRef<AbortController>(null);
  const title = useId();
  const panelId = useId();
  const coverage = useId();
  const report = typeof result === "object" ? result : null;

  function dismiss() {
    read.current?.abort();
    dialog.current?.close();
    setResult(null);
    trigger.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    if (!open) return;
    const panel = dialog.current;
    const opener = trigger.current;
    if (!panel) return;
    panel.showModal();
    close.current?.focus();
    return () => {
      const hadFocus = panel.contains(document.activeElement);
      panel.close();
      if (!hadFocus) return;
      queueMicrotask(() => {
        if (panel.open || (document.activeElement !== document.body &&
          document.activeElement !== opener)) return;
        if (opener?.isConnected) opener.focus({ preventScroll: true });
        else document.getElementById("comparison-title")?.focus({ preventScroll: true });
      });
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const pair: ComparisonPair = [firstId, secondId];
    read.current = controller;
    queueMicrotask(async () => {
      const response = await readInvestorReport(load, period, pair, controller.signal);
      if (controller.signal.aborted || response === undefined) return;
      if (response === "denied" || response === "missing") {
        onRead(response);
        return;
      }
      if (typeof response === "object") onRead(response.projection);
      setResult(response);
    });
    return () => {
      controller.abort();
      read.current = null;
    };
  }, [open, load, period, firstId, secondId, onRead]);

  return (
    <>
      <button type="button" ref={trigger} data-testid="investor-report-open"
        aria-haspopup="dialog" aria-controls={open ? panelId : undefined}
        onClick={() => {
          onOpen([firstId, secondId]);
          setResult("loading");
        }}>
        <FileText size={18} aria-hidden="true" />
        {ar ? "عرض التقرير الكامل" : "View full report"}
      </button>
      {open && (
        <dialog ref={dialog} id={panelId} data-testid="investor-report" className={styles.report}
          aria-labelledby={title} lang={lang} dir={ar ? "rtl" : "ltr"}
          onCancel={event => {
            event.preventDefault();
            dismiss();
          }}
          onKeyDown={event => {
            if (event.key === "Escape") event.stopPropagation();
            if (event.key !== "Tab") return;
            const first = event.shiftKey ? close.current : body.current;
            const next = event.shiftKey ? body.current : close.current;
            if (event.target === first) {
              event.preventDefault();
              next?.focus();
            }
          }}>
          <header className={styles.reportHeader}>
            <div>
              <h2 id={title}>{ar ? "تقرير مقارنة المتاجر" : "Store comparison report"}</h2>
              {report && <p className={styles.reportPeriod}>
                <bdi>{comparisonDate(report.projection.from, lang)}</bdi>{" – "}
                <bdi>{comparisonDate(report.projection.asOf, lang)}</bdi>
              </p>}
            </div>
            <button type="button" ref={close} data-testid="investor-report-close" className={styles.close}
              aria-label={ar ? "إغلاق التقرير" : "Close report"} onClick={dismiss}>
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <div ref={body} className={styles.reportBody} role="region" aria-labelledby={title} tabIndex={0}>
            {!report ? <p role="status">
              {result === "failed"
                ? (ar ? "تعذّر تحميل التقرير. أغلقه ثم أعد فتحه للمحاولة مجددًا." : "Couldn’t load the report. Close it and reopen to try again.")
                : (ar ? "جارٍ تحميل التقرير…" : "Loading report…")}
            </p> : <>
            <table className={styles.table} aria-labelledby={title}>
              <thead>
                <tr>
                  <th scope="col">{ar ? "المؤشر" : "Metric"}</th>
                  {report.stores.map(store => <th scope="col" key={store.id}><bdi>{store.name[lang]}</bdi></th>)}
                </tr>
              </thead>
              <tbody>
                {metrics.map(metric => (
                  <tr key={metric.key}>
                    <th scope="row">{metric[lang]}</th>
                    {report.stores.map(store => <td key={store.id}><bdi>{comparisonCell(store, metric.key, lang)}</bdi></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            <section className={styles.reportCoverage} aria-labelledby={coverage}>
              <h3 id={coverage}>{ar ? "تغطية البيانات" : "Data coverage"}</h3>
              <dl>
                {report.stores.map(store => (
                  <div key={store.id}>
                    <dt><bdi>{store.name[lang]}</bdi></dt>
                    <dd>{reportCoverage(store, lang)}</dd>
                  </div>
                ))}
              </dl>
              <p>{ar ? "النتائج مبنية على عيّنات طلبات تجريبية في الفترة المعروضة. غياب البيانات لا يعني عدم وجود طلبات." :
                "The report uses synthetic order samples for the period shown. Missing data does not mean zero orders."}</p>
              <p>{ar ? "يُحسب متوسط قيمة الطلب عند وجود طلب واحد على الأقل. اليوم النشط هو يوم سُجل فيه طلب واحد على الأقل." :
                "An average requires at least one order. An active day has at least one order."}</p>
            </section>
            </>}
          </div>
        </dialog>
      )}
    </>
  );
}
