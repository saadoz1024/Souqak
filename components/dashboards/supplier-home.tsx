"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type Ref } from "react";
import {
  ArrowDownUp, ArrowLeft, ArrowRight, Bell, Boxes, CalendarDays, ChevronLeft,
  ChevronRight, ClipboardList, Download, FileText, Search, X,
} from "lucide-react";
import type { DemoItem, DemoKpi, DemoPoint, DemoTab } from "../../lib/demo-contract";
import type { DashboardHomeProps } from "./home-contract";
import Drawer from "./drawer";
import SupplierOrdersTable from "./supplier-orders-table";
import SupplierQuoteJourney from "./supplier-quote-journey";
import SupplierQuotePreview from "./supplier-quote-preview";
import { SupplierQuotesLink } from "./supplier-quotes-link";
import { supplierPreviewQuoteId } from "../../lib/supplier-quote-preview-contract";
import styles from "./supplier-home.module.css";

type Lang = DashboardHomeProps["lang"];
type OpenItem = (tab: DemoTab, item: DemoItem, trigger: HTMLButtonElement) => void;

const labels = {
  ar: {
    home: "الرئيسية", title: "لوحة المورّد", sample: "بيانات توضيحية", asOf: "حتى",
    shortcuts: "إجراءات سريعة", activity: "النشاط اليومي", all: "الكل", more: "عرض الكل",
    previous: "اليوم السابق", next: "اليوم التالي", search: "بحث بالاسم أو الرقم أو الوصف",
    filters: "تصفية حسب الحالة", newest: "الأحدث أولًا", oldest: "الأقدم أولًا",
    empty: "لا توجد سجلات في هذه الفترة.", noMatch: "لا توجد نتائج مطابقة.",
    clear: "مسح البحث", reset: "مسح عوامل التصفية", count: "عدد النتائج",
    id: "الرقم", date: "التاريخ", status: "الحالة", amount: "القيمة", qty: "الكمية",
    openOrder: "عرض حالة الطلب", days: "يوم", currency: "ر.س", other: "حالة أخرى",
    quotes: "طلبات عروض الأسعار", orders: "أحدث الطلبات", products: "المنتجات", notifications: "التنبيهات",
    noSeries: "لا تتوفر بيانات يومية لهذه الفترة.", selected: "اليوم المحدد",
    exportUnavailable: "التصدير غير متاح في العرض التجريبي",
    orderDetails: "تفاصيل الطلب", orderDate: "تاريخ الطلب", requestedQuantity: "الكمية المطلوبة",
    orderValue: "القيمة", orderFieldUnavailable: "غير متوفر",
  },
  en: {
    home: "Home", title: "Supplier dashboard", sample: "Illustrative data", asOf: "As of",
    shortcuts: "Quick actions", activity: "Daily activity", all: "All", more: "View all",
    previous: "Previous day", next: "Next day", search: "Search by name, ID or description",
    filters: "Filter by status", newest: "Newest first", oldest: "Oldest first",
    empty: "No records in this period.", noMatch: "No matching results.",
    clear: "Clear search", reset: "Clear filters", count: "Results",
    id: "ID", date: "Date", status: "Status", amount: "Amount", qty: "Quantity",
    openOrder: "View order status", days: "days", currency: "SAR", other: "Other status",
    quotes: "Quote requests", orders: "Recent orders", products: "Products", notifications: "Alerts",
    noSeries: "No daily data for this period.", selected: "Selected day",
    exportUnavailable: "Export unavailable in this demo",
    orderDetails: "Order details", orderDate: "Order date", requestedQuantity: "Requested quantity",
    orderValue: "Order value", orderFieldUnavailable: "Unavailable",
  },
};

const statusLabels: Record<string, [string, string]> = {
  new: ["جديد", "New"], open: ["مفتوح", "Open"], pending: ["قيد الانتظار", "Pending"],
  requested: ["مطلوب", "Requested"], received: ["مستلم", "Received"], sent: ["مرسل", "Sent"],
  draft: ["مسودة", "Draft"], quoted: ["تم التسعير", "Quoted"], accepted: ["مقبول", "Accepted"],
  declined: ["مرفوض", "Declined"], rejected: ["مرفوض", "Rejected"], closed: ["مغلق", "Closed"],
  expired: ["منتهي الصلاحية", "Expired"], approved: ["معتمد", "Approved"], ready: ["جاهز", "Ready"],
  preparing: ["قيد التجهيز", "Preparing"], processing: ["قيد المعالجة", "Processing"],
  shipped: ["تم الشحن", "Shipped"], delivered: ["تم التسليم", "Delivered"],
  fulfilled: ["منفّذ", "Fulfilled"], completed: ["مكتمل", "Completed"], cancelled: ["ملغى", "Cancelled"],
  active: ["نشط", "Active"], inactive: ["غير نشط", "Inactive"], available: ["متاح", "Available"],
  published: ["منشور", "Published"], in_stock: ["متوفر", "In stock"], low_stock: ["مخزون منخفض", "Low stock"],
  low: ["منخفض", "Low"], out_of_stock: ["نفد المخزون", "Out of stock"], sold_out: ["نفدت الكمية", "Sold out"],
  unread: ["غير مقروء", "Unread"], read: ["مقروء", "Read"], alert: ["تنبيه", "Alert"],
  info: ["معلومة", "Information"], warning: ["تحذير", "Warning"], urgent: ["عاجل", "Urgent"],
};

function statusLabel(status: string, lang: Lang) {
  const key = status.replaceAll("-", "_");
  return Object.hasOwn(statusLabels, key) ? statusLabels[key][lang === "ar" ? 0 : 1] : labels[lang].other;
}

function number(value: number, lang: Lang, unit: DemoKpi["unit"] = "count") {
  const amount = unit === "halalas" ? value / 100 : value;
  const formatted = amount.toLocaleString(lang === "ar" ? "ar-SA-u-nu-latn" : "en", { maximumFractionDigits: 2 });
  const text = labels[lang];
  if (unit === "halalas") return formatted + " " + text.currency;
  if (unit === "percent") return formatted + "%";
  if (unit === "days") return formatted + " " + text.days;
  return formatted;
}

function date(value: string, lang: Lang, year = false) {
  return new Date(value).toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", {
    day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC",
  });
}

function icon(id: string) {
  switch (id) {
    case "quotes": return FileText;
    case "products": return Boxes;
    case "notifications": return Bell;
    default: return ClipboardList;
  }
}

function Trend({ points, lang }: { points: DemoPoint[]; lang: Lang }) {
  const fill = useId().replaceAll(":", "");
  const [index, setIndex] = useState(points.length - 1);
  const text = labels[lang];
  const selected = Math.max(0, Math.min(index, points.length - 1));
  const point = points[selected];
  if (!point) return <p className={styles.empty}>{text.noSeries}</p>;
  const ceiling = Math.max(1, ...points.map(p => p.value));
  const x = (i: number) => points.length === 1 ? 200 : 8 + i * 384 / (points.length - 1);
  const y = (value: number) => 132 - 118 * value / ceiling;
  const line = points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ");
  const summary = date(point.date, lang, true) + " · " + number(point.value, lang);
  return (
    <section className={styles.chart} data-testid="supplier-chart" aria-label={text.activity}>
      <h2>{text.activity}</h2>
      <div className={styles.chartControls} dir="ltr">
        <button type="button" aria-label={text.previous} disabled={selected === 0}
          onClick={() => setIndex(selected - 1)}><ChevronLeft aria-hidden="true" size={18} /></button>
        <output dir={lang === "ar" ? "rtl" : "ltr"} aria-label={text.selected}>{summary}</output>
        <button type="button" aria-label={text.next} disabled={selected === points.length - 1}
          onClick={() => setIndex(selected + 1)}><ChevronRight aria-hidden="true" size={18} /></button>
      </div>
      <svg viewBox="0 0 400 140" role="img" aria-label={text.activity + " · " + summary}>
        <defs>
          <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".21" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[14, 73, 132].map(row => <path key={row} d={`M8 ${row}H392`} stroke="var(--line)" strokeDasharray="4 4" />)}
        <polygon points={`${x(0)},132 ${line} ${x(points.length - 1)},132`} fill={`url(#${fill})`} />
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d={`M${x(selected)} 132V${y(point.value)}`} stroke="currentColor" strokeDasharray="3 3" />
        <circle cx={x(selected)} cy={y(point.value)} r="5" fill="white" stroke="currentColor" strokeWidth="3" />
      </svg>
      <div className={styles.axis} dir="ltr">
        <bdi>{date(points[0].date, lang)}</bdi>
        {points.length > 1 && <bdi>{date(points[points.length - 1].date, lang)}</bdi>}
      </div>
    </section>
  );
}

function Status({ value, lang }: { value: string; lang: Lang }) {
  return <span className={styles.status} data-status={value}>{statusLabel(value, lang)}</span>;
}

function Rows({ tab, items, lang, open }: {
  tab: DemoTab; items: DemoItem[]; lang: Lang; open: OpenItem;
}) {
  const Next = lang === "ar" ? ChevronLeft : ChevronRight;
  return (
    <ul className={styles.rows}>
      {items.map(item => (
        <li key={item.id}>
          <button type="button" data-testid={"row-" + item.id} aria-haspopup="dialog"
            onClick={event => open(tab, item, event.currentTarget)}>
            <span className={styles.identity}>
              <strong>{item.title[lang]}</strong>
              <small><bdi>{item.id}</bdi> · {date(item.date, lang)}</small>
            </span>
            <span className={styles.measure}>
              {item.amountHalalas !== undefined && <bdi>{number(item.amountHalalas, lang, "halalas")}</bdi>}
              {item.quantity !== undefined && <small>{labels[lang].qty} · {number(item.quantity, lang)}</small>}
            </span>
            <Status value={item.status} lang={lang} />
            <Next size={17} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function byNewest(a: DemoItem, b: DemoItem) {
  return b.date.localeCompare(a.date);
}

function Overview({ data, lang, onTab, open }: DashboardHomeProps & { open: OpenItem }) {
  const text = labels[lang];
  const Next = lang === "ar" ? ArrowLeft : ArrowRight;
  const tabs = ["quotes", "orders", "products", "notifications"].flatMap(id =>
    data.tabs.filter(tab => tab.id === id)
  );
  return (
    <>
      <div className={styles.metrics}>
        {data.kpis.map(kpi => {
          const Icon = icon(kpi.tab);
          return (
            <button key={kpi.id} type="button" data-testid={"kpi-" + kpi.id}
              data-tab={kpi.tab} data-status={kpi.status} onClick={() => onTab(kpi.tab, kpi.status)}>
              <span className={styles.glyph}><Icon size={23} aria-hidden="true" /></span>
              <span className={styles.metricText}>
                <span>{kpi.label[lang]}</span>
                <strong><bdi>{number(kpi.value, lang, kpi.unit)}</bdi></strong>
              </span>
            </button>
          );
        })}
      </div>
      <section className={styles.shortcuts}>
        <h2>{text.shortcuts}</h2>
        <div>
          {tabs.map(tab => {
            const Icon = icon(tab.id);
            return (
              <button type="button" key={tab.id} data-testid={"quick-" + tab.id} onClick={() => onTab(tab.id)}>
                <Icon aria-hidden="true" size={20} />
                <span>{tab.label[lang]}</span>
                <Next size={16} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>
      <div className={styles.activity}>
        {tabs.map(tab => {
          const items = [...tab.items].sort(byNewest).slice(0, 3);
          return (
            <section key={tab.id} className={styles.feature}>
              <div className={styles.sectionTitle}>
                <h2>{tab.id === "quotes" ? text.quotes : tab.id === "orders" ? text.orders : tab.label[lang]}</h2>
                <button type="button" aria-label={text.more + " · " + tab.label[lang]} onClick={() => onTab(tab.id)}>
                  {text.more}<Next aria-hidden="true" size={15} />
                </button>
              </div>
              {items.length ? <Rows tab={tab} items={items} lang={lang} open={open} />
                : <p className={styles.empty}>{text.empty}</p>}
            </section>
          );
        })}
        <Trend key={data.period + data.asOf} points={data.series} lang={lang} />
      </div>
    </>
  );
}

type ListFilters = {
  query: string;
  oldest: boolean;
  orderPage?: { number: number; status: string };
};

function List({ tab, lang, status, onTab, open, orders, filters, setFilters, linkedOrderTrigger }: {
  tab: DemoTab; lang: Lang; status: string; onTab: DashboardHomeProps["onTab"]; open: OpenItem;
  orders: boolean; filters: ListFilters; setFilters: (filters: ListFilters) => void;
  linkedOrderTrigger: Ref<HTMLButtonElement>;
}) {
  const text = labels[lang];
  const { query, oldest } = filters;
  const setQuery = (query: string) => setFilters({ query, oldest });
  const search = useRef<HTMLInputElement>(null);
  const filter = status === "all" ? "" : status;
  const statuses = Array.from(new Set(tab.items.map(item => item.status)));
  const needle = query.trim().toLocaleLowerCase();
  const matches = tab.items.filter(item => {
    if (filter && item.status !== filter) return false;
    return [item.id, item.title.ar, item.title.en, item.detail.ar, item.detail.en]
      .some(value => value.toLocaleLowerCase().includes(needle));
  }).sort(byNewest);
  if (oldest) matches.reverse();

  function filterStatus(value?: string) {
    if (orders && (value ?? "") !== filter) setFilters({ query, oldest });
    onTab(tab.id, value);
  }

  function reset() {
    setQuery("");
    if (filter) onTab(tab.id);
    search.current?.focus();
  }

  return (
    <section className={styles.list} aria-label={tab.label[lang]} data-frame={orders ? "S010" : undefined}>
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <Search size={19} aria-hidden="true" />
          <input type="search" ref={search} value={query} aria-label={text.search}
            placeholder={text.search} onChange={event => setQuery(event.currentTarget.value)} />
          {query && (
            <button type="button" aria-label={text.clear}
              onClick={() => { setQuery(""); search.current?.focus(); }}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <button type="button" className={styles.sort} data-testid="sort-date" onClick={() => setFilters({ query, oldest: !oldest })}>
          <ArrowDownUp size={17} aria-hidden="true" />{oldest ? text.oldest : text.newest}
        </button>
      </div>
      <div className={styles.filters} role="group" aria-label={text.filters}>
        <button type="button" data-testid="show-all" aria-pressed={!filter}
          onClick={() => filterStatus()}>{text.all}</button>
        {statuses.map(value => (
          <button key={value} type="button" data-testid={"filter-" + value} aria-pressed={filter === value}
            onClick={() => filterStatus(value)}>{statusLabel(value, lang)}</button>
        ))}
      </div>
      <p className={styles.count} role="status">{text.count} · {number(matches.length, lang)}</p>
      {matches.length ? (orders ? (
        <SupplierOrdersTable lang={lang} items={matches} title={tab.label[lang]}
          linkedOrderTrigger={linkedOrderTrigger}
          requestedPage={filters.orderPage?.status === status ? filters.orderPage.number : 1}
          onPage={page => setFilters({ query, oldest, orderPage: { number: page, status } })}
          format={(value, money) => number(value, lang, money ? "halalas" : "count")}
          formatDate={value => date(value, lang, true)}
          renderStatus={value => <Status value={value} lang={lang} />}
          onOpen={(record, button) => open(tab, record, button)} />
      ) : <Rows tab={tab} items={matches} lang={lang} open={open} />) : (
        <div className={styles.empty}>
          <p>{filter || needle ? text.noMatch : text.empty}</p>
          {(filter || needle) && <button type="button" data-testid="reset-filters" onClick={reset}>{text.reset}</button>}
        </div>
      )}
    </section>
  );
}

function ItemDetail({ lang, item, tab, orderSummary, close, onFollowOrder }: {
  lang: Lang; item: DemoItem; tab: DemoTab; orderSummary: boolean; close: () => void;
  onFollowOrder?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const text = labels[lang];
  return (
    <Drawer lang={lang} title={item.title[lang]} onClose={close}>
      <div className={styles.detail}>
        <div className={styles.sectionTitle}>
          <h2>{orderSummary ? text.orderDetails : tab.label[lang]}</h2>
          <Status value={item.status} lang={lang} />
        </div>
        <p>{item.detail[lang]}</p>
        <dl>
          <div><dt>{text.id}</dt><dd><bdi>{item.id}</bdi></dd></div>
          <div><dt>{orderSummary ? text.orderDate : text.date}</dt><dd>{date(item.date, lang, true)}</dd></div>
          {(orderSummary || item.quantity !== undefined) && (
            <div>
              <dt>{orderSummary ? text.requestedQuantity : text.qty}</dt>
              <dd>{item.quantity === undefined ? text.orderFieldUnavailable : number(item.quantity, lang)}</dd>
            </div>
          )}
          {(orderSummary || item.amountHalalas !== undefined) && (
            <div>
              <dt>{orderSummary ? text.orderValue : text.amount}</dt>
              <dd>{item.amountHalalas === undefined ? text.orderFieldUnavailable : number(item.amountHalalas, lang, "halalas")}</dd>
            </div>
          )}
        </dl>
        {tab.id === "orders" && item.id === "o1" && <a href="/supplier" onClick={onFollowOrder}>{text.openOrder}</a>}
        <small>{text.sample}</small>
      </div>
      {tab.id === "quotes" && item.id === supplierPreviewQuoteId && (
        <SupplierQuotePreview key={item.id} lang={lang} quoteId={item.id} />
      )}
    </Drawer>
  );
}

function Content(props: DashboardHomeProps) {
  const { lang, data, onTab, tab, status } = props;
  const text = labels[lang];
  const current = data.tabs.find(section => section.id === tab);
  const [selection, setSelection] = useState<{ section: string; id: string } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const section = data.tabs.find(group => group.id === selection?.section);
  const item = section?.items.find(record => record.id === selection?.id);
  const quoteJourney = data.supplierQuoteJourney && section?.id === "quotes" && item?.id === supplierPreviewQuoteId;
  const orders = current?.id === "orders" && data.supplierOrdersPreview === true;
  const [returnView] = useState<ListFilters | undefined>(() =>
    orders && typeof window !== "undefined" ? history.state?.supplierOrdersReturn : undefined,
  );
  const [filters, setFilters] = useState<ListFilters>(returnView ?? { query: "", oldest: false });
  const linkedOrderTrigger = useRef<HTMLButtonElement>(null);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

  function followOrder(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Only the entry that opened the linked status page needs this view.
    history.replaceState({ ...history.state, supplierOrdersReturn: filters }, "");
  }

  useLayoutEffect(() => {
    if (returnView) linkedOrderTrigger.current?.focus();
  }, [returnView]);

  useEffect(() => {
    if (!orders) return;
    let restoringFocus = false;
    let frame = 0;
    function restore(event: PageTransitionEvent) {
      if (!event.persisted || !history.state?.supplierOrdersReturn) return;
      restoringFocus = true;
      trigger.current = null;
      setSelection(null);
    }
    function sessionReturned() {
      if (!restoringFocus) return;
      restoringFocus = false;
      // The workspace unhides the list after the session check completes.
      frame = requestAnimationFrame(() => linkedOrderTrigger.current?.focus());
    }
    window.addEventListener("pageshow", restore);
    window.addEventListener("souqak-session-returned", sessionReturned);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("souqak-session-returned", sessionReturned);
      cancelAnimationFrame(frame);
    };
  }, [orders]);

  const open: OpenItem = (group, record, button) => {
    trigger.current = button;
    setSelection({ section: group.id, id: record.id });
  };

  useLayoutEffect(() => {
    if (!selection && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [selection]);

  return (
    <div className={styles.root} data-testid="supplier-home" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <div hidden={quoteJourney} inert={quoteJourney}>
        <SupplierQuotesLink lang={lang} />
        <div className={styles.heading}>
          <div>
            {current && (
              <button type="button" className={styles.back} data-testid="supplier-overview"
                onClick={() => onTab("home")}><Back size={18} aria-hidden="true" />{text.home}</button>
            )}
            <h1>{current ? current.label[lang] : text.title}</h1>
            {orders && (
              <button type="button" className={styles.back} disabled>
                <Download size={18} aria-hidden="true" />{text.exportUnavailable}
              </button>
            )}
          </div>
          <p><CalendarDays size={17} aria-hidden="true" />{text.sample} · {text.asOf} {date(data.asOf, lang, true)}</p>
        </div>
        {current ? (
          <List tab={current} lang={lang} status={status} onTab={onTab} open={open}
            orders={orders} filters={filters} setFilters={setFilters}
            linkedOrderTrigger={linkedOrderTrigger} />
        ) : <Overview {...props} open={open} />}
      </div>
      {quoteJourney && <SupplierQuoteJourney lang={lang} onExit={() => setSelection(null)} />}
      {!quoteJourney && section && item && <ItemDetail lang={lang} item={item} tab={section}
        orderSummary={orders && section.id === "orders"} close={() => setSelection(null)}
        onFollowOrder={orders ? followOrder : undefined} />}
    </div>
  );
}

export default function SupplierHome(props: DashboardHomeProps) {
  const { data, tab } = props;
  if (data.area !== "supplier") return null;
  return <Content key={[data.asOf, data.period, tab].join(":")} {...props} />;
}
