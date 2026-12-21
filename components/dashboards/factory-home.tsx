"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownUp, ArrowUpLeft, Bell, Boxes, ChevronLeft, CircleCheck,
  ClipboardList, Clock3, CloudDownload, FileText, Search, X,
} from "lucide-react";
import type { DemoItem, DemoKpi, DemoPoint, DemoTab, FactorySpecificationRead } from "../../lib/demo-contract";
import type { DashboardHomeProps } from "./home-contract";
import Drawer from "./drawer";
import {
  FactoryOverviewPresentation, FactoryOverviewQuickAction, FactoryOverviewQuickActions,
  FactoryPresentationHeading, FactoryPresentationMetric,
} from "./factory-overview-presentation";
import { factoryRequestPage, requestPageSizes } from "./factory-pagination";
import FactoryRequestSpecifications from "./factory-request-specifications";
import { FactoryRequestsPaginationLayout, FactoryRequestsPresentation } from "./factory-requests-presentation";
import { readFactorySpecifications } from "./session";
import styles from "./factory-home.module.css";

type Lang = DashboardHomeProps["lang"];
type Navigate = DashboardHomeProps["onTab"];

const labels: Record<string, [string, string]> = {
  new: ["جديد", "New"],
  open: ["مفتوح", "Open"],
  review: ["قيد المراجعة", "Under review"],
  ready: ["جاهز للتسعير", "Ready to quote"],
  processing: ["قيد الإعداد", "In preparation"],
  completed: ["مكتمل", "Completed"],
  cancelled: ["ملغى", "Cancelled"],
  low: ["مخزون منخفض", "Low stock"],
  available: ["متاح", "Available"],
  unread: ["غير مقروء", "Unread"],
  read: ["مقروء", "Read"],
};

function statusLabel(status: string, lang: Lang) {
  const key = status.replaceAll("-", "_");
  return Object.hasOwn(labels, key) ? labels[key][lang === "ar" ? 0 : 1] : key.replaceAll("_", " ");
}

function dateLabel(date: string, lang: Lang, full = true) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", {
    day: "numeric", month: "short", year: full ? "numeric" : undefined, timeZone: "UTC",
  }).format(new Date(date));
}

function amount(value: number, unit: DemoKpi["unit"], lang: Lang) {
  const ar = lang === "ar";
  const number = new Intl.NumberFormat(ar ? "ar-u-nu-latn" : "en", { maximumFractionDigits: 2 });
  if (unit === "halalas") return number.format(value / 100) + (ar ? " ر.س" : " SAR");
  if (unit === "percent") return number.format(value) + "%";
  if (unit === "days") return number.format(value) + (ar ? " يوم" : value === 1 ? " day" : " days");
  return number.format(value);
}

function tabIcon(tab: string) {
  switch (tab) {
    case "quotes": return FileText;
    case "notifications": return Bell;
    case "products": return Boxes;
    default: return ClipboardList;
  }
}

function kpiIcon(kpi: DemoKpi) {
  switch (kpi.status) {
    case "review": return Clock3;
    case "ready": return FileText;
    case "completed": return CircleCheck;
    default: return tabIcon(kpi.tab);
  }
}

function ActivityChart({ series, lang }: { series: DemoPoint[]; lang: Lang }) {
  const gradient = useId();
  const ar = lang === "ar";
  const peak = Math.max(1, ...series.map(point => point.value));
  const top = Math.ceil(peak / 4) * 4;
  const x = (index: number) => series.length === 1 ? 300 : 8 + (index * 584) / (series.length - 1);
  const y = (value: number) => 150 - (value * 140) / top;
  const line = series.map((point, index) => `${x(index)},${y(point.value)}`).join(" ");
  const ticks = [...new Set([0, Math.floor(series.length / 2), series.length - 1])];
  const title = ar ? "طلبات التصنيع اليومية" : "Daily production requests";

  return (
    <section className={styles.card} data-testid="factory-chart">
      <div className={styles.bar}>
        <h2>{title}</h2>
        {series.length > 0 && <span className={styles.subtle}>{ar ? "عدد الطلبات" : "Request count"}</span>}
      </div>
      {series.length === 0 ? (
        <p className={styles.empty}>{ar ? "لا توجد بيانات لهذه الفترة." : "No data for this period."}</p>
      ) : (
        <>
          <div className={styles.plot} dir="ltr">
            <div className={styles.axis} aria-hidden="true">
              {[4, 3, 2, 1, 0].map(tick => <span key={tick}>{tick * top / 4}</span>)}
            </div>
            <svg viewBox="0 0 600 160" role="img" aria-label={title} preserveAspectRatio="none">
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".21" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {[10, 45, 80, 115, 150].map(row => (
                <path key={row} d={`M8 ${row}H592`} stroke="var(--line)" strokeDasharray="4 4" />
              ))}
              <polygon points={`8,150 ${line} 592,150`} fill={`url(#${gradient})`} />
              <polyline points={line} stroke="currentColor" strokeWidth="2.5" fill="none"
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {series.map((point, index) => (
                <circle key={point.date} cx={x(index)} cy={y(point.value)}
                  r={series.length < 12 || index === series.length - 1 ? 4 : 2} fill="currentColor">
                  <title>{dateLabel(point.date, lang)} · {point.value}</title>
                </circle>
              ))}
            </svg>
            <div className={styles.dates}>
              {ticks.map(index => <bdi key={index}>{dateLabel(series[index].date, lang, false)}</bdi>)}
            </div>
          </div>
          <details className={styles.daily}>
            <summary>{ar ? "عرض الأعداد اليومية" : "View daily counts"}</summary>
            <dl tabIndex={0} aria-label={title}>
              {series.map(point => (
                <div key={point.date}><dt>{dateLabel(point.date, lang)}</dt><dd>{point.value}</dd></div>
              ))}
            </dl>
          </details>
        </>
      )}
    </section>
  );
}

function Status({ item, lang }: { item: DemoItem; lang: Lang }) {
  return <span className={styles.badge} data-state={item.status}>{statusLabel(item.status, lang)}</span>;
}

function RequestAttachmentPlaceholders({ lang }: { lang: Lang }) {
  const id = useId();
  const ar = lang === "ar";
  const labels = ar ? ["نموذج مرفق ١", "نموذج مرفق ٢", "نموذج مرفق ٣"] : ["Sample attachment 1", "Sample attachment 2", "Sample attachment 3"];
  return (
    <section className={styles.attachments} aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{ar ? "المرفقات" : "Attachments"}</h2>
      <p id={`${id}-reason`} className={styles.subtle}>
        {ar ? "لا توجد ملفات مرفقة في هذه النسخة التجريبية." : "No files are attached in this demo."}
      </p>
      <ul className={styles.attachmentRows} role="list">
        {labels.map(label => (
          <li key={label}>
            <FileText className={styles.attachmentIcon} size={20} aria-hidden="true" />
            <span>{label}</span>
            <button type="button" disabled aria-label={ar ? `تنزيل ${label}` : `Download ${label}`}
              aria-describedby={`${id}-reason`}>
              <CloudDownload size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecordDetail({ item, tab, lang, close }: {
  item: DemoItem; tab: DemoTab; lang: Lang; close: () => void;
}) {
  const ar = lang === "ar";
  const known = tab.id === "requests" && item.id === "r1";
  const [details, setDetails] = useState<FactorySpecificationRead | null>();
  useEffect(() => {
    if (tab.id !== "requests") return;
    let active: AbortController;

    function load() {
      const controller = new AbortController();
      active = controller;
      void readFactorySpecifications(item.id, controller.signal).then(result => {
        if (!controller.signal.aborted) setDetails(result);
      }).catch(() => {
        if (!controller.signal.aborted) setDetails(null);
      });
    }

    function returned() {
      active.abort();
      // Clear the old permission result before the workspace becomes visible.
      flushSync(() => setDetails(undefined));
      load();
    }

    load();
    window.addEventListener("souqak-session-returned", returned);
    return () => {
      window.removeEventListener("souqak-session-returned", returned);
      active.abort();
    };
  }, [item.id, tab.id]);
  const selection = details?.requestId === item.id && details.factorySpecifications
    ? { date: details.date, factorySpecifications: details.factorySpecifications }
    : null;
  return (
    <Drawer lang={lang} onClose={close} title={item.title[lang]}>
      <div className={styles.detail}>
        <div className={styles.bar}>
          <h2>{tab.label[lang]}</h2>
          <Status item={item} lang={lang} />
        </div>
        <p>{item.detail[lang]}</p>
        <dl>
          <div><dt>{ar ? "المرجع" : "Reference"}</dt><dd><bdi dir="ltr">{item.id}</bdi></dd></div>
          {!selection && <div><dt>{ar ? "التاريخ" : "Date"}</dt><dd>{dateLabel(item.date, lang)}</dd></div>}
          {item.quantity !== undefined && (
            <div><dt>{ar ? "الكمية" : "Quantity"}</dt><dd>{amount(item.quantity, "count", lang)}</dd></div>
          )}
          {item.amountHalalas !== undefined && (
            <div><dt>{ar ? "القيمة" : "Amount"}</dt><dd>{amount(item.amountHalalas, "halalas", lang)}</dd></div>
          )}
        </dl>
        {known && (
          <a className={styles.protected} href="/factory">
            {ar ? "التحقق من حالة الطلب وصلاحية المرفق" : "Check request status and attachment access"}
            <ArrowUpLeft size={18} aria-hidden="true" />
          </a>
        )}
        {tab.id === "requests" && (
          <>
            <FactoryRequestSpecifications selection={details === undefined ? undefined : selection} lang={lang} />
            <RequestAttachmentPlaceholders lang={lang} />
            <footer className={styles.unavailableActions}>
              <p className={styles.subtle}>
                {ar ? "إجراءات الطلب غير متاحة في هذه النسخة التجريبية." : "Request actions are unavailable in this demo."}
              </p>
              <div>
                <button type="button" disabled>{ar ? "إنشاء عرض سعر" : "Create quote"}</button>
                <button type="button" disabled>{ar ? "مراسلة التاجر" : "Message merchant"}</button>
                <button type="button" disabled>{ar ? "رفض الطلب" : "Reject request"}</button>
              </div>
            </footer>
          </>
        )}
        <p className={styles.subtle}>{ar ? "بيانات تجريبية للقراءة فقط." : "Read-only sample data."}</p>
      </div>
    </Drawer>
  );
}

const defaultRequestFilters = { query: "", oldest: false };
type RequestFilters = typeof defaultRequestFilters;

function updateRequestList(changes: Record<string, string>, replace = false, filters?: RequestFilters) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  const state = { factoryRequestFilters: filters ?? history.state?.factoryRequestFilters };
  if (url.href === location.href) {
    if (filters) history.replaceState(state, "");
  } else if (replace) history.replaceState(state, "", url);
  else history.pushState(state, "", url);
}

function RequestPagination({ pagination, lang }: {
  pagination: ReturnType<typeof factoryRequestPage<DemoItem>>; lang: Lang;
}) {
  const ar = lang === "ar";
  const { page, pageCount, size, total, first, last } = pagination;
  const pages = [...new Set([1, page - 1, page, page + 1, pageCount])]
    .filter(number => number >= 1 && number <= pageCount)
    .sort((a, b) => a - b);

  function go(number: number) {
    if (number !== page && number >= 1 && number <= pageCount) {
      updateRequestList({ page: number === 1 ? "" : String(number) });
    }
  }

  return (
    <FactoryRequestsPaginationLayout className={styles.pagination}
      count={<p role="status" aria-atomic="true">
        {ar ? `عرض ${first}–${last} من ${total}` : `Showing ${first}–${last} of ${total}`}
      </p>}
      navigation={<nav aria-label={ar ? "صفحات طلبات التصنيع" : "Manufacturing request pages"}>
        <button type="button" aria-disabled={page === 1} onClick={() => go(page - 1)}>
          {ar ? "السابق" : "Previous"}
        </button>
        {total > 0 && pages.map((number, index) => (
          <span key={number} className={styles.pageNumber}>
            {index > 0 && number - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
            <button type="button" aria-current={number === page ? "page" : undefined}
              aria-label={ar ? `الصفحة ${number}` : `Page ${number}`} onClick={() => go(number)}>
              {number}
            </button>
          </span>
        ))}
        <button type="button" aria-disabled={page === pageCount} onClick={() => go(page + 1)}>
          {ar ? "التالي" : "Next"}
        </button>
      </nav>}
      pageSize={<label>
        {ar ? "طلبات لكل صفحة" : "Requests per page"}
        <select value={size} onChange={event => {
          const value = event.currentTarget.value;
          updateRequestList({ page: "", pageSize: value === String(requestPageSizes[0]) ? "" : value });
        }}>
          {requestPageSizes.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>}
    />
  );
}

function RecordList({ tab, lang, status, onTab, preview = false, requestParams, heading }: {
  tab: DemoTab; lang: Lang; status: string; onTab: Navigate; preview?: boolean;
  requestParams?: Pick<URLSearchParams, "get">;
  heading?: ReactNode;
}) {
  const ar = lang === "ar";
  const [{ query, oldest }, setFilters] = useState(defaultRequestFilters);
  const [selected, setSelected] = useState<DemoItem | null>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const statuses = [...new Set(tab.items.map(item => item.status))];
  const filter = status === "all" ? "" : status;
  const needle = query.trim().toLowerCase();
  const rows = tab.items.filter(item =>
    (!filter || item.status === filter) &&
    [item.id, item.title[lang], item.detail[lang]].some(value => value.toLowerCase().includes(needle)),
  ).sort((a, b) => oldest ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
  const pagination = requestParams && factoryRequestPage(rows, requestParams);
  const visible = pagination?.items ?? (preview ? rows.slice(0, tab.id === "notifications" ? 3 : 4) : rows);
  const current = visible.find(item => item === selected);
  const compact = preview && tab.id !== "requests";
  const hasQuantity = !compact && tab.items.some(item => item.quantity !== undefined);
  const hasAmount = !compact && tab.items.some(item => item.amountHalalas !== undefined);
  const isRequests = requestParams !== undefined;

  useLayoutEffect(() => {
    if (!isRequests) return;
    const restoreFilters = () => setFilters(history.state?.factoryRequestFilters ?? defaultRequestFilters);
    restoreFilters();
    window.addEventListener("popstate", restoreFilters);
    return () => window.removeEventListener("popstate", restoreFilters);
  }, [isRequests]);

  useLayoutEffect(() => {
    if (!current && origin.current) {
      if (requestParams && !origin.current.isConnected) search.current?.focus();
      else origin.current.focus();
      origin.current = null;
      if (requestParams) setSelected(null);
    }
  }, [current, requestParams]);

  function changeStatus(value = "") {
    if (!requestParams) onTab(tab.id, value);
    else if (filter !== value) updateRequestList({ status: value, page: "" });
  }

  function reset() {
    setFilters(defaultRequestFilters);
    if (requestParams) updateRequestList({ ...(filter && { status: "" }), page: "" }, !filter, defaultRequestFilters);
    else if (filter) changeStatus();
    search.current?.focus();
  }

  function changeLocalFilters(filters: RequestFilters) {
    setFilters(filters);
    if (requestParams) updateRequestList({ page: "" }, true, filters);
  }

  const searchField = !preview && (
    <label className={styles.search}>
      <Search size={19} aria-hidden="true" />
      <input type="search" ref={search} value={query} onChange={event => {
        changeLocalFilters({ query: event.currentTarget.value, oldest });
      }}
        aria-label={ar ? "البحث في النتائج" : "Search results"}
        placeholder={ar ? "المرجع أو الاسم أو الوصف" : "Reference, name or description"} />
    </label>
  );
  const filters = !preview && (
    <div className={styles.chips} role="group" aria-label={ar ? "الحالة" : "Status"}>
      <button aria-pressed={!filter} onClick={() => changeStatus()}>{ar ? "الكل" : "All"}</button>
      {statuses.map(value => (
        <button key={value} data-filter={value} aria-pressed={filter === value}
          onClick={() => changeStatus(value)}>{statusLabel(value, lang)}</button>
      ))}
      {(filter || query || oldest) && (
        <button className={styles.reset} data-testid="factory-reset" onClick={reset}>
          <X size={16} aria-hidden="true" />{ar ? "مسح الفلاتر" : "Clear filters"}
        </button>
      )}
    </div>
  );
  const results = (
    <section className={styles.card} aria-label={tab.label[lang]}>
      <div className={styles.bar}>
        {preview ? <h2>{tab.id === "requests" ? (ar ? "أحدث طلبات التصنيع" : "Recent requests") : tab.label[lang]}</h2>
          : <h2 aria-live={pagination ? undefined : "polite"}>{ar ? "النتائج" : "Results"} · {rows.length}</h2>}
        {preview ? (
          <button className={styles.link} onClick={() => onTab(tab.id)}>
            {ar ? "عرض الكل" : "View all"}<ChevronLeft size={16} aria-hidden="true" />
          </button>
        ) : (
          <button className={styles.sort} onClick={() => changeLocalFilters({ query, oldest: !oldest })}>
            <ArrowDownUp size={16} aria-hidden="true" />
            {oldest ? (ar ? "الأقدم أولاً" : "Oldest first") : (ar ? "الأحدث أولاً" : "Newest first")}
          </button>
        )}
      </div>
      {!preview && !heading && (
        <div className={styles.filters}>
          {searchField}
          {filters}
        </div>
      )}
      {visible.length === 0 ? (
        <p className={styles.empty}>{query || filter
          ? (ar ? "لا توجد نتائج مطابقة. جرّب مسح الفلاتر." : "No matches. Try clearing filters.")
          : (ar ? "لا توجد سجلات لهذه الفترة." : "No records for this period.")}</p>
      ) : (
        <table className={compact ? styles.compact : styles.records} aria-label={tab.label[lang]}>
          <thead>
            <tr>
              <th scope="col">{tab.label[lang]}</th>
              {!compact && <th scope="col">{ar ? "التاريخ" : "Date"}</th>}
              {hasQuantity && <th scope="col">{ar ? "الكمية" : "Quantity"}</th>}
              {hasAmount && <th scope="col">{ar ? "القيمة" : "Amount"}</th>}
              <th scope="col">{ar ? "الحالة" : "Status"}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(item => (
              <tr key={item.id}>
                <td>
                  <button className={styles.record} data-testid={`row-${item.id}`} data-status={item.status}
                    aria-haspopup="dialog" onClick={event => {
                      origin.current = event.currentTarget;
                      setSelected(item);
                    }}>
                    <span>{item.title[lang]}<small><bdi dir="ltr">{item.id}</bdi>
                      {compact && <> · {dateLabel(item.date, lang, false)}</>}
                    </small></span>
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                </td>
                {!compact && <td data-label={ar ? "التاريخ" : "Date"}>{dateLabel(item.date, lang)}</td>}
                {hasQuantity && <td data-label={ar ? "الكمية" : "Quantity"}>
                  {item.quantity === undefined ? "—" : amount(item.quantity, "count", lang)}
                </td>}
                {hasAmount && <td data-label={ar ? "القيمة" : "Amount"}>
                  {item.amountHalalas === undefined ? "—" : amount(item.amountHalalas, "halalas", lang)}
                </td>}
                <td><Status item={item} lang={lang} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {current && <RecordDetail key={current.id} tab={tab} item={current} lang={lang} close={() => setSelected(null)} />}
    </section>
  );
  if (!heading) return results;
  return (
    <FactoryRequestsPresentation lang={lang} heading={heading} search={searchField} filters={filters}
      pagination={pagination && <RequestPagination pagination={pagination} lang={lang} />}>
      {results}
    </FactoryRequestsPresentation>
  );
}

export default function FactoryHome({ lang, data, tab, status, onTab }: DashboardHomeProps) {
  const ar = lang === "ar";
  const params = useSearchParams();
  const home = tab === "home";
  const current = data.tabs.find(section => section.id === tab);
  const title = home ? (ar ? "لوحة المصنع" : "Factory dashboard") : current?.label[lang];
  const shortcuts = ["requests", "products", "quotes", "notifications"]
    .flatMap(id => data.tabs.filter(section => section.id === id));
  const requests = shortcuts.find(section => section.id === "requests");
  const notifications = shortcuts.find(section => section.id === "notifications");
  const list = (section: DemoTab) => (
    <RecordList key={section.id} tab={section} lang={lang} onTab={onTab} status="" preview />
  );
  const heading = <FactoryPresentationHeading title={title ?? (ar ? "القسم غير متاح" : "Section unavailable")}
    description={<>{ar ? "بيانات توضيحية · حتى" : "Illustrative data · As of"} {dateLabel(data.asOf, lang)}</>} />;
  const isRequests = current?.id === "requests";

  return (
    <div className={styles.home} data-testid="factory-home" dir={ar ? "rtl" : "ltr"} lang={lang}>
      {!home && !isRequests && heading}
      {home ? (
        <FactoryOverviewPresentation lang={lang} heading={heading}
          metrics={data.kpis.length > 0 && data.kpis.map(kpi => {
            const Icon = kpiIcon(kpi);
            return <FactoryPresentationMetric key={kpi.id} id={kpi.id} tab={kpi.tab} status={kpi.status}
              label={kpi.label[lang]} value={amount(kpi.value, kpi.unit, lang)} icon={<Icon size={21} />}
              onClick={() => onTab(kpi.tab, kpi.status)} />;
          })}
          quickActions={shortcuts.length > 0 && (
            <FactoryOverviewQuickActions title={ar ? "إجراءات سريعة" : "Quick actions"}>
              {shortcuts.map(section => {
                const Icon = tabIcon(section.id);
                return <FactoryOverviewQuickAction key={section.id} label={section.label[lang]}
                  icon={<Icon size={21} />} onClick={() => onTab(section.id)} />;
              })}
            </FactoryOverviewQuickActions>
          )}
          recentRequests={requests && list(requests)}
          dailyRequests={<ActivityChart series={data.series} lang={lang} />}
          notifications={notifications && list(notifications)}
          productAndQuotePreviews={<div className={styles.pair}>
            {shortcuts.filter(section => section.id === "products" || section.id === "quotes").map(list)}
          </div>}
        />
      ) : current ? (
        <RecordList key={current.id + ":" + data.period} tab={current} lang={lang} status={status} onTab={onTab}
          requestParams={isRequests ? params : undefined} heading={isRequests ? heading : undefined} />
      ) : (
        <button className={styles.link} onClick={() => onTab("home")}>{ar ? "العودة إلى اللوحة" : "Back to dashboard"}</button>
      )}
    </div>
  );
}
