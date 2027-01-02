"use client";

import Link from "next/link";
import { CalendarDays, ChevronLeft, Download, Plus, SquarePlus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Choice } from "../choice";
import type { DemoPeriod } from "../../lib/demo-contract";
import { comparisonReportFilename, type ComparedStore, type StoreComparison } from "../../lib/demo-discovery-contract";
import comparison from "./investor-explore.module.css";
import styles from "./investor-demo-analysis.module.css";

type Lang = "ar" | "en";
type Label = Record<Lang, string>;
type Props = {
  lang: Lang;
  hrefFor: (view: "portfolio" | "directory" | "comparison" | "analytics" | "chat") => string;
  watchlist?: { data: StoreComparison; setPeriod: (period: DemoPeriod) => void };
};
type ComparisonSelection = {
  ids: [string, string];
  setIds: (ids: [string, string]) => void;
};

const stores = [
  { name: { ar: "دار السوسن", en: "Iris House" }, category: { ar: "العطور", en: "Perfume" } },
  { name: { ar: "ندى كير", en: "Dew Care" }, category: { ar: "العناية الشخصية", en: "Personal care" } },
] as const;

const products = [
  { ar: "عطر السوسن", en: "Iris eau de parfum" },
  { ar: "مجموعة عطور مصغّرة", en: "Discovery set" },
  { ar: "رذاذ المسك", en: "Musk mist" },
  { ar: "زيت عطري بالعنبر", en: "Amber perfume oil" },
];

// Each row represents one fictional order, in halalas, with a day offset from the fixture end.
const irisOrders = [
  { daysAgo: 0, amount: 2350, product: 0 }, { daysAgo: 0, amount: 1299, product: 1 },
  { daysAgo: 3, amount: 1591, product: 0 }, { daysAgo: 6, amount: 3400, product: 2 },
  { daysAgo: 12, amount: 1850, product: 3 }, { daysAgo: 18, amount: 2675, product: 0 },
  { daysAgo: 25, amount: 1950, product: 2 }, { daysAgo: 37, amount: 3150, product: 1 },
  { daysAgo: 90, amount: 1450, product: 3 },
];
const dewOrders = [
  { daysAgo: 1, amount: 6499 }, { daysAgo: 5, amount: 8900 },
  { daysAgo: 19, amount: 5200 }, { daysAgo: 56, amount: 6800 },
];
const periods = {
  "7d": { days: 7, ar: "آخر ٧ أيام", en: "Last 7 days" },
  "30d": { days: 30, ar: "آخر ٣٠ يومًا", en: "Last 30 days" },
  "90d": { days: 90, ar: "آخر ٩٠ يومًا", en: "Last 90 days" },
  all: { days: 121, ar: "كل الفترات", en: "All time" },
} satisfies Record<DemoPeriod, Label & { days: number }>;

const fixtureEnd = Date.UTC(2026, 11, 13);
const dayMs = 86_400_000;
const sampleNotice = { ar: "بيانات طلبات تجريبية فقط.", en: "Synthetic order samples only." };
const unavailable = { ar: "غير متاح في العرض التجريبي", en: "Unavailable in this demo" };
const showAll = { ar: "عرض الكل", en: "Show all" };
const metricLabels = [
  { ar: "عدد الطلبات", en: "Order count" },
  { ar: "إجمالي قيمة الطلبات", en: "Total order value" },
  { ar: "متوسط قيمة الطلب", en: "Average order value" },
  { ar: "الأيام النشطة", en: "Active days" },
];

type Order = { daysAgo: number; amount: number };
type ChartPoint = { daysAgo: number; endDaysAgo: number; amount: number };

function number(value: number, lang: Lang) {
  return value.toLocaleString(lang === "ar" ? "ar-SA-u-nu-arab" : "en");
}

function money(amount: number, lang: Lang) {
  return (amount / 100).toLocaleString(lang === "ar" ? "ar-SA-u-nu-arab" : "en", {
    style: "currency", currency: "SAR",
  });
}

function formatDate(value: number, lang: Lang) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(value);
}

function date(daysAgo: number, lang: Lang) {
  return formatDate(fixtureEnd - daysAgo * dayMs, lang);
}

function ReportingWindow({ data, lang }: { data: StoreComparison; lang: Lang }) {
  return <><time dateTime={data.from}><bdi>{formatDate(Date.parse(data.from), lang)}</bdi></time>
    {" – "}<time dateTime={data.asOf}><bdi>{formatDate(Date.parse(data.asOf), lang)}</bdi></time></>;
}

function totals(orders: readonly Order[], lang: Lang) {
  const amount = orders.reduce((sum, order) => sum + order.amount, 0);
  return [
    number(orders.length, lang),
    money(amount, lang),
    orders.length ? money(Math.round(amount / orders.length), lang) : lang === "ar" ? "لا ينطبق" : "Not applicable",
    number(new Set(orders.map(order => order.daysAgo)).size, lang),
  ];
}

function comparisonTotals(store: ComparedStore | undefined, lang: Lang) {
  return [store?.orderCount, store?.totalHalalas, store?.averageOrderHalalas, store?.activeDays].map((value, index) => {
    if (value == null) return store?.available && index === 2
      ? (lang === "ar" ? "لا ينطبق" : "Not applicable")
      : (lang === "ar" ? "غير متاح" : "Unavailable");
    return index === 1 || index === 2 ? money(value, lang) : number(value, lang);
  });
}

function chartPoints(orders: readonly Order[], days: number): ChartPoint[] {
  const step = Math.ceil(days / 15);
  return Array.from({ length: Math.ceil(days / step) }, (_, index) => {
    const daysAgo = days - 1 - index * step;
    const endDaysAgo = Math.max(0, daysAgo - step + 1);
    const amount = orders.reduce((sum, order) => (
      order.daysAgo <= daysAgo && order.daysAgo >= endDaysAgo ? sum + order.amount : sum
    ), 0);
    return { daysAgo, endDaysAgo, amount };
  });
}

function UnavailableAction({ label, reason, icon }: { label: string; reason: string; icon?: ReactNode }) {
  const reasonId = useId();
  return <div className={styles.unavailable}>
    <button type="button" disabled aria-describedby={reasonId}>{icon}{label}</button>
    <small id={reasonId}>{reason}</small>
  </div>;
}

function ChartPeriod({ lang, period, setPeriod, id, calendar }: {
  lang: Lang;
  period: DemoPeriod;
  setPeriod: (period: DemoPeriod) => void;
  id?: string;
  calendar?: boolean;
}) {
  return <div className={`${styles.period}${calendar ? ` ${styles.calendarPeriod}` : ""}`}>
    {calendar && <CalendarDays size={16} aria-hidden="true" />}
    <Choice id={id} aria-label={lang === "ar" ? "الفترة" : "Period"} value={period} onChange={event => {
      const value = event.currentTarget.value;
      if (value === "7d" || value === "30d" || value === "90d" || value === "all") setPeriod(value);
    }}>
      {Object.entries(periods).map(([value, option]) => <option value={value} key={value}>{option[lang]}</option>)}
    </Choice>
  </div>;
}

function OrderChart({ lang, series, period, setPeriod }: {
  lang: Lang;
  series: { label: string; points: ChartPoint[] }[];
  period: DemoPeriod;
  setPeriod: (period: DemoPeriod) => void;
}) {
  const headingId = useId();
  const fillId = useId();
  const [focusedIndex, setFocusedIndex] = useState<number>();
  const first = series[0]?.points ?? [];
  const last = first.length - 1;
  const selected = Math.min(focusedIndex ?? last, last);
  const point = first[selected];
  const ceiling = Math.max(1, ...series.flatMap(({ points }) => points.map(entry => entry.amount)));
  const x = (index: number) => index / last * 100;
  const y = (amount: number) => 100 - amount / ceiling * 100;
  const pointDate = !point ? "" : point.daysAgo === point.endDaysAgo ? date(point.daysAgo, lang)
    : `${date(point.daysAgo, lang)} – ${date(point.endDaysAgo, lang)}`;
  const pointValues = series.map(({ label, points }) => `${label} · ${money(points[selected].amount, lang)}`);

  return <section className={styles.panel} aria-labelledby={headingId}>
    <div className={styles.between}>
      <h2 id={headingId}>{lang === "ar" ? "إجمالي قيمة الطلبات بمرور الوقت" : "Order value over time"}</h2>
      <ChartPeriod lang={lang} period={period} setPeriod={value => {
        setFocusedIndex(undefined);
        setPeriod(value);
      }} />
    </div>
    {point ? <>
    <ul className={styles.legend}>
      {series.map(({ label }) => <li key={label}>{label}</li>)}
    </ul>
    <div className={styles.figure} dir="ltr">
      <div className={styles.axis} aria-hidden="true">
        <bdi>{money(ceiling, lang)}</bdi><bdi>{money(0, lang)}</bdi>
      </div>
      <div className={styles.plot}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".18" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[0, 20, 40, 60, 80, 100].map(level => <line key={level} y1={level} y2={level} x2="100"
            stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
          {series.map(({ label, points }, index) => {
            const line = points.map((entry, i) => `${x(i)},${y(entry.amount)}`).join(" ");
            return <g key={label} className={index === 0 ? undefined : styles.secondSeries}>
              {series.length === 1 && <polygon points={`0,100 ${line} 100,100`} fill={`url(#${fillId})`} />}
              <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>;
          })}
          <line x1={x(selected)} x2={x(selected)} y2="100" stroke="currentColor"
            strokeDasharray="4 4" opacity=".55" vectorEffect="non-scaling-stroke" />
        </svg>
        {series.map(({ label, points }, index) => <span key={label}
          className={`${styles.dot} ${index === 0 ? "" : styles.secondSeries}`} aria-hidden="true"
          style={{ left: `${x(selected)}%`, top: `${y(points[selected].amount)}%` }} />)}
      </div>
    </div>
    <input className={styles.scrub} type="range" min={0} max={last} value={selected} dir="ltr"
      aria-label={lang === "ar" ? "اختر تاريخًا في الرسم البياني" : "Choose a date on the chart"}
      aria-valuetext={[pointDate, ...pointValues].join(". ")}
      onChange={event => setFocusedIndex(event.currentTarget.valueAsNumber)} />
    <div className={styles.dates} dir="ltr" aria-hidden="true">
      <bdi>{date(first[0].daysAgo, lang)}</bdi><bdi>{date(0, lang)}</bdi>
    </div>
    <div className={styles.point}>
      <bdi>{pointDate}</bdi>
      {pointValues.map(value => <bdi key={value}>{value}</bdi>)}
    </div>
    </> : <p className={styles.caption}>{unavailable[lang]}</p>}
  </section>;
}

function StoreMark({ name, index }: { name: string; index: number }) {
  const initials = name.match(/[\p{L}\p{N}]+/gu)?.slice(0, 2)
    .map(word => Array.from(word)[0]).join("").toLocaleUpperCase();
  return <bdi className={`${styles.storeMark} ${styles.identity}`} data-slot={index}
    data-initials={initials || "•"} aria-hidden="true" />;
}

function ComparisonOrderChart({ lang, period, stores, setPeriod, periodControlId }: {
  lang: Lang;
  period: DemoPeriod;
  stores: ComparedStore[];
  setPeriod: (period: DemoPeriod) => void;
  periodControlId?: string;
}) {
  const headingId = useId();
  const ar = lang === "ar";
  const values = stores.map(store => store.available ? store.totalHalalas : null);
  const hasValues = values.some(value => value !== null);
  const ceiling = Math.max(200, Math.ceil(Math.max(0, ...values.map(value => value ?? 0)) / 200) * 200);

  return <section className={`${styles.panel} ${styles.aggregatePanel}`} aria-labelledby={headingId}>
    <div className={styles.aggregateHeader}>
      <h2 id={headingId}>{ar ? "إجمالي قيمة الطلبات حسب المتجر" : "Total order value by store"}</h2>
      <ChartPeriod lang={lang} period={period} setPeriod={setPeriod} id={periodControlId} calendar />
      {hasValues && <ul className={styles.chartStores} role="list">
        {stores.map((store, index) => {
          const value = values[index];
          return <li key={store.id} className={styles.chartStore} data-slot={index}>
            <span className={styles.legendKey} aria-hidden="true" />
            <span><bdi>{store.name[lang]}</bdi><strong><bdi>{
              value === null ? (ar ? "غير متاح" : "Unavailable") : money(value, lang)
            }</bdi></strong></span>
          </li>;
        })}
      </ul>}
    </div>
    {hasValues ? <div className={styles.aggregateChart} aria-hidden="true">
      <div className={styles.chartGrid}>
        {[ceiling, ceiling / 2, 0].map(tick => <bdi key={tick}>{money(tick, lang)}</bdi>)}
      </div>
      <div className={styles.chartColumns}>
        {stores.map((store, index) => {
          const value = values[index];
          return <div key={store.id} data-slot={index}>
            {value !== null && <span className={styles.bar} data-zero={value === 0 ? "" : undefined}
              style={{ blockSize: `${value / ceiling * 100}%` }} />}
          </div>;
        })}
      </div>
    </div> : <p className={styles.emptyChart}>{ar
      ? "لا تتوفر بيانات كاملة لرسم إجمالي قيمة الطلبات خلال هذه الفترة."
      : "There are no complete order value totals to plot for this period."}</p>}
  </section>;
}

function selectedStores(items: ComparedStore[], [firstId, secondId]: ComparisonSelection["ids"]) {
  const retainedSecond = items.find(store => store.id === secondId);
  const first = items.find(store => store.id === firstId) ?? items.find(store => store !== retainedSecond);
  const second = retainedSecond ?? items.find(store => store !== first);
  return [first, second].filter(store => store !== undefined);
}

function ComparisonReport({ lang, period, storeIds, revision }: {
  lang: Lang; period: DemoPeriod; storeIds: string[]; revision: string;
}) {
  const [status, setStatus] = useState<"loading" | "saved" | "stale" | "denied" | "failed">();
  const ar = lang === "ar";
  const labels = {
    loading: ar ? "جارٍ تجهيز التقرير…" : "Preparing report…",
    saved: ar ? "التقرير جاهز للتنزيل." : "Report ready to download.",
    stale: ar ? "تغيّرت المقارنة. حدّث الصفحة وحاول مجددًا." : "The comparison changed. Refresh the page and try again.",
    denied: ar ? "لا يمكنك تصدير التقرير لهذه المتاجر." : "You can’t export a report for these stores.",
    failed: ar ? "تعذّر تصدير التقرير. حاول مجددًا." : "Couldn’t export the report. Try again.",
  };

  async function download() {
    setStatus("loading");
    try {
      const response = await fetch("/api/local-investor/comparison-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period, storeIds, revision }),
      });
      if (!response.ok) {
        setStatus(response.status === 409 ? "stale" : response.status === 404 ? "denied" : "failed");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = comparisonReportFilename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setStatus("saved");
    } catch {
      setStatus("failed");
    }
  }

  return <div className={styles.unavailable}>
    <button className={styles.reportButton} type="button" disabled={status === "loading"} onClick={download}>
      <Download size={16} aria-hidden="true" />{ar ? "تصدير التقرير" : "Export report"}
    </button>
    {status && <small role="status">{labels[status]}</small>}
  </div>;
}

export function InvestorDemoComparison({ lang, watchlist, selection, periodControlId, reportRevision }: Props & {
  selection?: ComparisonSelection;
  periodControlId?: string;
  reportRevision?: string | null;
}) {
  const [demoPeriod, setDemoPeriod] = useState<DemoPeriod>("30d");
  const period = watchlist?.data.period ?? demoPeriod;
  const setPeriod = watchlist?.setPeriod ?? setDemoPeriod;
  const tableId = useId();
  const coverageId = useId();
  const coverageHeadingId = useId();
  const pickerId = useId();
  const days = periods[period].days;
  const orderSets = [irisOrders, dewOrders].map(orders => orders.filter(order => order.daysAgo < days));
  const eligibleStores = watchlist?.data.items;
  const visibleStores = eligibleStores && selectedStores(eligibleStores, selection?.ids ?? ["", ""]);
  const rows = visibleStores ? visibleStores.map(store => ({
    id: store.id, name: store.name, category: undefined,
  })) : stores.map(store => ({ ...store, id: store.name.en }));
  const cells = visibleStores ? visibleStores.map(store => comparisonTotals(store, lang))
    : orderSets.map(orders => totals(orders, lang));
  const ar = lang === "ar";
  const explainCoverage = visibleStores?.some(store => !store.available || store.orderCount === 0);
  const addStore = ar ? "إضافة متجر" : "Add store";
  const addStoreReason = ar ? "يمكن مقارنة متجرين كحد أقصى في العرض التجريبي" : "The demo supports up to two stores";
  const coverageLabel = (available: boolean) => available ? (ar ? "الفترة مغطاة" : "Period covered")
    : (ar ? "تغطية غير مكتملة" : "Incomplete coverage");

  return <div className={`${comparison.comparison} ${styles.screen}${watchlist ? ` ${styles.scoped}` : ""}`}
    data-scoped-comparison={watchlist ? "" : undefined} dir={ar ? "rtl" : "ltr"} lang={lang}>
    <header className={`${styles.between} ${styles.comparisonHeading}`}>
      <div>
        <h1>{ar ? "مقارنة المتاجر" : "Compare stores"}</h1>
          {watchlist && <p>{ar ? "قارن أداء متاجر متعددة لاتخاذ قرارات استثمارية أفضل."
            : "Compare store performance to make better investment decisions."}</p>}
        <p>{sampleNotice[lang]}</p>
      </div>
      <div className={styles.actions}>
        {!watchlist && <UnavailableAction label={addStore}
          reason={ar ? "المقارنة التجريبية تشمل متجرين فقط" : "The demo compares two stores"} />}
        {reportRevision && visibleStores?.length === 2
          ? <ComparisonReport key={JSON.stringify([reportRevision, ...visibleStores.map(store => store.id)])}
            lang={lang} period={period} storeIds={visibleStores.map(store => store.id)} revision={reportRevision} />
          : <UnavailableAction label={ar ? "تصدير التقرير" : "Export report"}
            reason={reportRevision ? (ar ? "اختر متجرين للمقارنة" : "Choose two stores to compare") : unavailable[lang]}
            icon={watchlist && <Download size={16} aria-hidden="true" />} />}
        {watchlist && <div className={styles.headingAdd}>
          <UnavailableAction label={addStore} reason={visibleStores?.length === 2 ? addStoreReason : unavailable[lang]}
            icon={<SquarePlus size={18} aria-hidden="true" />} />
        </div>}
      </div>
    </header>
    <div className={styles.storeCards}>
      {rows.map((store, index) => <article className={styles.panel} key={selection ? index : store.id}>
        {selection && eligibleStores && visibleStores?.length === 2 ? <>
          <label id={pickerId + "-label-" + index} htmlFor={pickerId + index}>
            <StoreMark name={store.name[lang]} index={index} />
            {index === 0 ? (ar ? "المتجر الأول" : "First store") : (ar ? "المتجر الثاني" : "Second store")}
          </label>
          <Choice id={pickerId + index} aria-labelledby={pickerId + "-label-" + index}
            className={styles.storeChoice} preferBelowOnPhone value={store.id} onChange={event => {
            const id = event.currentTarget.value;
            const other = visibleStores[1 - index].id;
            if (id !== other && eligibleStores.some(candidate => candidate.id === id)) {
              selection.setIds(index === 0 ? [id, other] : [other, id]);
            }
          }}>
            {eligibleStores.map(candidate => <option key={candidate.id} value={candidate.id}
              disabled={candidate.id === visibleStores[1 - index].id}>{candidate.name[lang]}</option>)}
          </Choice>
        </> : <>
          {watchlist && <StoreMark name={store.name[lang]} index={index} />}
          <h2>{store.name[lang]}</h2>{store.category && <p>{store.category[lang]}</p>}
        </>}
        {visibleStores && <p className={styles.storeCoverage}>
          {coverageLabel(visibleStores[index].available)}
        </p>}
      </article>)}
      {visibleStores?.length === 2 && <button className={styles.addStore} type="button" disabled
        aria-label={addStore} aria-describedby={pickerId + "-limit"}>
        <span className={styles.storeMark}><Plus size={22} aria-hidden="true" /></span>
        <strong>{addStore}</strong><small id={pickerId + "-limit"}>{addStoreReason}</small>
      </button>}
    </div>
    <section className={`${styles.panel} ${styles.metricPanel}`} aria-labelledby={tableId}>
      <div className={styles.between}>
        <div>
          <h2 id={tableId}>{ar ? "مقارنة" : "Comparison"}</h2>
          {watchlist && <p className={styles.caption} id={tableId + "-window"}>
            <ReportingWindow data={watchlist.data} lang={lang} />
          </p>}
        </div>
        <UnavailableAction label={showAll[lang]} reason={unavailable[lang]}
          icon={watchlist && <ChevronLeft size={14} className={styles.showAllArrow} aria-hidden="true" />} />
      </div>
      {!watchlist && <p className={styles.caption}><bdi>{date(days - 1, lang)}</bdi> – <bdi>{date(0, lang)}</bdi></p>}
      {rows.length === 0 ? <p role="status">{ar ? "لا توجد متاجر للمقارنة." : "No stores to compare."}</p>
        : <table className={`${comparison.table} ${styles.comparisonTable}`} aria-labelledby={tableId}
          aria-describedby={watchlist ? [tableId + "-window", tableId + "-active", explainCoverage && coverageId]
            .filter(Boolean).join(" ") : undefined}>
        <thead><tr><th scope="col">{ar ? "المؤشر" : "Metric"}</th>
          {rows.map((store, index) => <th scope="col" key={store.id}>
            <span className={styles.storeColumn}>
              {watchlist && <StoreMark name={store.name[lang]} index={index} />}
              <bdi>{store.name[lang]}</bdi>
            </span>
          </th>)}
        </tr></thead>
        <tbody>{[2, 0, 1, 3].map(index => <tr key={metricLabels[index].en}>
          <th scope="row">{metricLabels[index][lang]}</th>
          {rows.map((store, column) => <td key={store.id}
            className={visibleStores?.[column]?.available === false ? styles.missingMetric : undefined}>
            <bdi>{cells[column][index]}</bdi>
          </td>)}
        </tr>)}</tbody>
      </table>}
      {explainCoverage && <p className={styles.caption} id={coverageId}>{ar
        ? "صفر طلبات يعني أن البيانات تغطي الفترة ولم يُسجّل أي طلب. «غير متاح» يعني أن بيانات الفترة غير مكتملة."
        : "Zero orders means the data covers the period and records no orders. “Unavailable” means the data for the period is incomplete."}</p>}
      <p className={comparison.note} id={watchlist ? tableId + "-active" : undefined}>
        {ar ? "اليوم النشط هو يوم سُجّل فيه طلب واحد على الأقل." :
        "An active day has at least one order."}</p>
    </section>
    {visibleStores ? <div className={styles.analyticsGrid}>
      <ComparisonOrderChart lang={lang} period={period} stores={visibleStores}
        setPeriod={setPeriod} periodControlId={periodControlId} />
      {visibleStores.length > 0 && <section className={styles.panel} aria-labelledby={coverageHeadingId}>
        <h2 id={coverageHeadingId}>{ar ? "تغطية البيانات" : "Data coverage"}</h2>
        <dl className={styles.coverage}>
          {visibleStores.map(store => <div key={store.id}>
            <dt>{store.name[lang]}</dt>
            <dd>{coverageLabel(store.available)}</dd>
          </div>)}
        </dl>
      </section>}
    </div> : <OrderChart lang={lang} period={period} setPeriod={setPeriod} series={stores.map((store, index) => ({
      label: store.name[lang], points: chartPoints(orderSets[index], days),
    }))} />}
  </div>;
}

export function InvestorDemoAnalytics({ lang, hrefFor, watchlist }: Props) {
  const [demoPeriod, setDemoPeriod] = useState<DemoPeriod>("30d");
  const period = watchlist?.data.period ?? demoPeriod;
  const setPeriod = watchlist?.setPeriod ?? setDemoPeriod;
  const marketId = useId();
  const productsId = useId();
  const ar = lang === "ar";
  const days = periods[period].days;
  const orders = irisOrders.filter(order => order.daysAgo < days);
  const selected = watchlist?.data.items[0];
  const cells = watchlist ? comparisonTotals(selected, lang) : totals(orders, lang);
  const storeName = watchlist ? selected?.name[lang] : stores[0].name[lang];
  const productRows = watchlist ? [] : products.map((name, product) => {
    const matches = orders.filter(order => order.product === product);
    return { name, count: matches.length, amount: matches.reduce((sum, order) => sum + order.amount, 0) };
  }).sort((a, b) => b.count - a.count);

  return <div className={`${comparison.comparison} ${styles.screen}`} dir={ar ? "rtl" : "ltr"} lang={lang}>
    <header className={`${styles.panel} ${styles.between}`}>
      <div>
        <h1>{ar ? "تحليلات المتجر" : "Store analytics"}</h1>
        {storeName ? <h2>{storeName}</h2> : <p role="status">{ar ? "لا يوجد متجر متاح." : "No store is available."}</p>}
        {!watchlist && <p>{ar ? "الرياض، المملكة العربية السعودية" : "Riyadh, Saudi Arabia"}</p>}
        <p>{sampleNotice[lang]} {watchlist && <ReportingWindow data={watchlist.data} lang={lang} />}</p>
      </div>
      <div className={styles.actions}>
        <Link className={styles.primary} href={hrefFor("comparison")} prefetch={false}>{ar ? "قارن بمتجر آخر" : "Compare with another store"}</Link>
        <UnavailableAction label={ar ? "مراسلة صاحب المتجر" : "Message the store owner"} reason={unavailable[lang]} />
        <UnavailableAction label={ar ? "إضافة إلى المفضلة" : "Add to favorites"} reason={unavailable[lang]} />
      </div>
    </header>
    <dl className={styles.metrics}>
      {[1, 2, 0, 3].map(index => <div className={styles.panel} key={metricLabels[index].en}>
        <dt>{metricLabels[index][lang]}</dt><dd><bdi>{cells[index]}</bdi></dd>
      </div>)}
    </dl>
    <div className={styles.analyticsGrid}>
      <OrderChart lang={lang} period={period} setPeriod={setPeriod}
        series={watchlist ? [] : [{ label: stores[0].name[lang], points: chartPoints(orders, days) }]} />
      <section className={styles.panel} aria-labelledby={marketId}>
        <h2 id={marketId}>{ar ? "مقارنة سريعة مع السوق" : "Quick market comparison"}</h2>
        <table className={comparison.table} aria-labelledby={marketId}>
          <thead><tr>
            <th scope="col">{ar ? "المؤشر" : "Metric"}</th>
            <th scope="col">{ar ? "المتجر" : "Store"}</th>
            <th scope="col">{ar ? "متوسط السوق" : "Market average"}</th>
          </tr></thead>
          <tbody><tr>
            <th scope="row">{metricLabels[2][lang]}</th><td><bdi>{cells[2]}</bdi></td>
            <td>{ar ? "لا توجد بيانات" : "No coverage"}</td>
          </tr></tbody>
        </table>
        <UnavailableAction label={ar ? "عرض تقرير المقارنة بالكامل" : "View full comparison report"}
          reason={unavailable[lang]} />
      </section>
    </div>
    <section className={styles.panel} aria-labelledby={productsId}>
      <div className={styles.between}>
        <h2 id={productsId}>{ar ? "أفضل المنتجات مبيعًا" : "Best-selling products"}</h2>
        <UnavailableAction label={showAll[lang]} reason={unavailable[lang]} />
      </div>
      {watchlist ? <p className={styles.caption}>{unavailable[lang]}</p>
        : <table className={comparison.table} aria-labelledby={productsId}>
        <thead><tr>
          <th scope="col">{ar ? "المنتج" : "Product"}</th>
          <th scope="col">{metricLabels[0][lang]}</th>
          <th scope="col">{metricLabels[1][lang]}</th>
        </tr></thead>
        <tbody>{productRows.map(product => <tr key={product.name.en}>
          <th scope="row">{product.name[lang]}</th>
          <td><bdi>{number(product.count, lang)}</bdi></td><td><bdi>{money(product.amount, lang)}</bdi></td>
        </tr>)}</tbody>
      </table>}
    </section>
  </div>;
}
