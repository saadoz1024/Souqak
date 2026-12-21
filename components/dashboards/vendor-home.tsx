"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowDownUp, ArrowUpRight, Bell, Check, ChevronDown, ChevronRight, CircleDollarSign,
  MapPin, Minus, Package, Search, ShoppingBag, Star, Store, Truck, X,
} from "lucide-react";
import type {
  DemoItem, DemoKpi, DemoPoint, DemoTab, DemoText, SupplierDirectory, SupplierProfile,
} from "../../lib/demo-contract";
import type { VendorOverviewArtwork } from "../vendor-overview/artwork";
import { Card } from "../vendor-overview/card";
import { Payments } from "../vendor-overview/payments";
import overviewStyles from "../vendor-overview/overview.module.css";
import type { DashboardHomeProps } from "./home-contract";
import Drawer from "./drawer";
import { selectedVendorProducts, toggleVendorProducts, type ProductSelection } from "./vendor-home-selection";
import styles from "./vendor-home.module.css";

type Lang = DashboardHomeProps["lang"];
type Navigate = DashboardHomeProps["onTab"];
type Loader = DashboardHomeProps["loadSuppliers"];

const labels = {
  ar: {
    home: "نظرة عامة", sample: "بيانات تجريبية", suppliers: "استكشاف المورّدين",
    recent: "أحدث الطلبات", all: "الكل", showAll: "عرض الكل", quick: "وصول سريع",
    trend: "الطلبات اليومية", chart: "عرض البيانات اليومية", day: "التاريخ", count: "عدد الطلبات",
    status: "الحالة", details: "التفاصيل", value: "القيمة", quantity: "الكمية", item: "السجل",
    record: "فتح المنتج", search: "بحث في السجلات", clear: "مسح البحث والفلاتر",
    empty: "لا توجد سجلات لهذه الفترة.", noMatch: "لا توجد نتائج مطابقة.", results: "عدد النتائج",
    retry: "إعادة المحاولة", denied: "دليل المورّدين غير متاح لهذا الحساب.",
    loading: "جارٍ تحميل المورّدين…", failed: "تعذّر تحميل دليل المورّدين.",
    supplierSearch: "ابحث باسم المورّد أو المدينة أو المنتج", category: "الفئة", minimum: "الحد الأدنى للطلب",
    rating: "التقييم", city: "المدينة", offers: "المنتجات المتاحة", profile: "عرض الملف", unavailable: "الصفحة غير متاحة.",
    directory: "لا يوجد مورّدون متاحون حاليًا.", newest: "الأحدث أولًا", oldest: "الأقدم أولًا",
    sort: "ترتيب النتائج", lowest: "الأقل حدًا للطلب", highest: "الأعلى تقييمًا",
    days: "يوم", return: "رجوع", compare: "مقارنة", remove: "إزالة من المقارنة", selection: "اختر مورّدين للمقارنة",
    reset: "مسح الاختيار", noProducts: "لا توجد منتجات مدرجة.", other: "غير مصنّف", asOf: "حتى",
    period: "إجمالي الفترة", supplier: "المورّد", activity: "أحدث النشاطات",
    selectVisible: "تحديد المنتجات الظاهرة", selectProduct: "تحديد المنتج", selectedProducts: "المحدد",
    hiddenProducts: "المحدد خارج النتائج", clearProducts: "إلغاء تحديد الكل",
    refreshingProducts: "جارٍ تحديث المنتجات…",
  },
  en: {
    home: "Overview", sample: "Sample data", suppliers: "Discover suppliers",
    recent: "Recent orders", all: "All", showAll: "View all", quick: "Quick access",
    trend: "Daily orders", chart: "View daily data", day: "Date", count: "Orders",
    status: "Status", details: "Details", value: "Amount", quantity: "Quantity", item: "Record",
    record: "Open product", search: "Search records", clear: "Clear search and filters",
    empty: "No records for this period.", noMatch: "No matching results.", results: "Results",
    retry: "Try again", denied: "The supplier directory is unavailable for this account.",
    loading: "Loading suppliers…", failed: "Couldn’t load the supplier directory.",
    supplierSearch: "Search by supplier, city or product", category: "Category", minimum: "Minimum order",
    rating: "Rating", city: "City", offers: "Available products", profile: "View profile", unavailable: "Page unavailable.",
    directory: "No suppliers are listed yet.", newest: "Newest first", oldest: "Oldest first",
    sort: "Sort results", lowest: "Lowest minimum", highest: "Highest rating",
    days: "days", return: "Back", compare: "Compare", remove: "Remove from comparison", selection: "Choose two suppliers to compare",
    reset: "Clear selection", noProducts: "No products listed.", other: "Unclassified", asOf: "As of",
    period: "Period total", supplier: "Supplier", activity: "Recent activity",
    selectVisible: "Select visible products", selectProduct: "Select product", selectedProducts: "Selected",
    hiddenProducts: "Hidden by filters", clearProducts: "Clear selection",
    refreshingProducts: "Refreshing products…",
  },
};

const statuses: Record<string, string> = {
  new: "جديد", pending: "قيد الانتظار", processing: "قيد المعالجة", preparing: "قيد التجهيز",
  confirmed: "مؤكد", packed: "جاهز للشحن", ready: "جاهز", shipped: "تم الشحن", delivered: "تم التسليم",
  completed: "مكتمل", cancelled: "ملغى", canceled: "ملغى", returned: "مرتجع", refunded: "مسترد",
  paid: "مدفوع", unpaid: "غير مدفوع", failed: "متعذر", active: "نشط", inactive: "غير نشط",
  published: "منشور", draft: "مسودة", archived: "مؤرشف", hidden: "مخفي", available: "متاح",
  low: "منخفض", "low-stock": "مخزون منخفض", "out-of-stock": "نفد المخزون", "in-stock": "متوفر",
  read: "مقروء", unread: "غير مقروء", alert: "تنبيه", info: "معلومات", open: "مفتوح", closed: "مغلق",
  "in-transit": "قيد النقل", "in-progress": "قيد التنفيذ", delayed: "متأخر", resolved: "تم الحل",
  "pending-payment": "بانتظار الدفع", "out-for-delivery": "قيد التوصيل", "ready-to-ship": "جاهز للشحن",
  "under-review": "قيد المراجعة", "in-review": "قيد المراجعة", scheduled: "مجدول", sold: "مباع",
  reserved: "محجوز", live: "منشور", sent: "مُرسل", approved: "معتمد", rejected: "مرفوض",
};

function statusLabel(value: string, lang: Lang) {
  const key = value.toLowerCase().replaceAll("_", "-");
  if (lang === "ar") return statuses[key] ?? labels.ar.other;
  return key.replaceAll("-", " ").replace(/^./, first => first.toUpperCase());
}

function normal(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[\p{M}ـ]/gu, "")
    .replace(/ى/g, "ي").replace(/ة/g, "ه").trim();
}

function matches(query: string, ...fields: (DemoText | string)[]) {
  const corpus = normal(fields.map(field => typeof field === "string" ? field : field.ar + " " + field.en).join(" "));
  return normal(query).split(/\s+/).every(word => corpus.includes(word));
}

function number(value: number, lang: Lang) {
  return value.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { maximumFractionDigits: 2 });
}

function money(halalas: number, lang: Lang) {
  const formatted = (halalas / 100).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", {
    minimumFractionDigits: halalas % 100 ? 2 : 0, maximumFractionDigits: 2,
  });
  return lang === "ar" ? formatted + " ر.س." : "SAR " + formatted;
}

function metric(kpi: DemoKpi, lang: Lang) {
  if (kpi.unit === "halalas") return money(kpi.value, lang);
  const value = number(kpi.value, lang);
  if (kpi.unit === "percent") return value + (lang === "ar" ? "٪" : "%");
  return kpi.unit === "days" ? value + " " + labels[lang].days : value;
}

function date(value: string, lang: Lang, short = false) {
  return new Date(value).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: short ? undefined : "numeric", timeZone: "UTC",
  });
}

function tabIcon(id: string) {
  if (id === "products") return Package;
  if (id === "notifications") return Bell;
  if (id === "suppliers") return Store;
  return ShoppingBag;
}

function Chart({ series, lang }: { series: DemoPoint[]; lang: Lang }) {
  const t = labels[lang];
  const fill = useId();
  if (!series.length) return <section className={styles.panel}><h2>{t.trend}</h2><p>{t.empty}</p></section>;
  const top = Math.max(1, ...series.map(point => point.value));
  const step = Math.max(1, Math.ceil(top / 4));
  const total = series.reduce((sum, point) => sum + point.value, 0);
  const coords = series.map((point, index) => ({
    x: series.length === 1 ? 300 : 6 + index * 588 / (series.length - 1),
    y: 168 - (point.value / (4 * step)) * 160,
  }));
  const path = coords.map(({ x, y }, i) => (i ? "L" : "M") + x + " " + y).join(" ");
  const ticks = [...new Set([0, Math.floor((series.length - 1) / 2), series.length - 1])];
  return (
    <section className={styles.panel}>
      <div className={styles.between}>
        <h2>{t.trend}</h2>
        <span className={styles.muted}>{t.period} <strong>{number(total, lang)}</strong></span>
      </div>
      <div className={styles.plot} aria-hidden="true">
        <div className={styles.axis}>{[4, 3, 2, 1, 0].map(n => <span key={n}>{number(n * step, lang)}</span>)}</div>
        <svg viewBox="0 0 600 176" preserveAspectRatio="none">
          <defs>
            <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#8255b4" stopOpacity=".23" />
              <stop offset="1" stopColor="#8255b4" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[8, 48, 88, 128, 168].map(y => <path key={y} d={"M0 " + y + "H600"} stroke="#e5e7ee" strokeDasharray="4 4" />)}
          <path d={path + " L" + coords[coords.length - 1].x + " 168 L" + coords[0].x + " 168Z"} fill={"url(#" + fill + ")"} />
          <path d={path} fill="none" stroke="#674096" strokeLinejoin="round" strokeWidth={3} vectorEffect="non-scaling-stroke" />
          {coords.map(({ x, y }, i) => (coords.length <= 14 || i === coords.length - 1) &&
            <circle key={i} cx={x} cy={y} r={4} stroke="#674096" strokeWidth="2" fill="white" />)}
        </svg>
        <div className={styles.dates}>{ticks.map(i => <span key={i}>{date(series[i].date, lang, true)}</span>)}</div>
      </div>
      <details data-testid="series-details" className={styles.series}>
        <summary>{t.chart}</summary>
        <table>
          <thead><tr><th scope="col">{t.day}</th><th scope="col">{t.count}</th></tr></thead>
          <tbody>{series.map(point => <tr key={point.date}><td>{date(point.date, lang)}</td><td>{number(point.value, lang)}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

function SearchBox({ label, prompt = label, value, onChange, testId, lang }: {
  label: string; prompt?: string; value: string; onChange: (value: string) => void; testId: string; lang: Lang;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.search}>
      <Search aria-hidden="true" size={19} />
      <input type="search" ref={input} data-testid={testId} value={value} aria-label={label}
        placeholder={prompt} onChange={event => onChange(event.currentTarget.value)} />
      {value && <button type="button" aria-label={lang === "ar" ? "مسح البحث" : "Clear search"}
        onClick={() => { onChange(""); input.current?.focus(); }}><X aria-hidden="true" size={17} /></button>}
    </div>
  );
}

function ProductCheckbox({ label, showLabel, checked, mixed = false, disabled, onChange }: {
  label: string; showLabel?: boolean; checked: boolean; mixed?: boolean; disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.productCheckbox}>
      <span className={styles.productCheckboxTarget}>
        <input type="checkbox" aria-label={showLabel ? undefined : label} checked={checked} disabled={disabled}
          ref={node => { if (node) node.indeterminate = mixed; }}
          onChange={event => onChange(event.currentTarget.checked)} />
        <span className={styles.productCheckboxMark} aria-hidden="true">
          {mixed ? <Minus size={14} /> : checked && <Check size={14} />}
        </span>
      </span>
      {showLabel && <span>{label}</span>}
    </label>
  );
}

function RecordRows({ lang, items, tab, compact = false, productSelection }: {
  lang: Lang; items: DemoItem[]; tab: DemoTab; compact?: boolean;
  productSelection?: { ids: ReadonlySet<string>; toggle: (id: string, checked: boolean) => void };
}) {
  const t = labels[lang];
  const [selected, setSelected] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const item = items.find(row => row.id === selected);
  const amounts = items.some(row => row.amountHalalas !== undefined);
  const quantities = !compact && items.some(row => row.quantity !== undefined);
  const action = (row: DemoItem) => (
    <button type="button" className={styles.record} data-testid={"row-" + row.id}
      aria-haspopup="dialog" onClick={event => { trigger.current = event.currentTarget; setSelected(row.id); }}>
      <span>{row.title[lang]}</span><ChevronRight aria-hidden="true" size={17} className={styles.arrow} />
    </button>
  );
  return (
    <>
      <table className={styles.records} aria-label={tab.label[lang]}>
        <thead><tr>
          <th scope="col">{t.item}</th><th scope="col">{t.day}</th>
          {amounts && <th scope="col">{t.value}</th>}
          {quantities && <th scope="col">{t.quantity}</th>}<th scope="col">{t.status}</th>
        </tr></thead>
        <tbody>{items.map(row => (
          <tr key={row.id}>
            <td>{productSelection ? (
              <div className={styles.productRecord}>
                <ProductCheckbox label={`${t.selectProduct} ${row.title[lang]}`} checked={productSelection.ids.has(row.id)}
                  onChange={checked => productSelection.toggle(row.id, checked)} />
                {action(row)}
              </div>
            ) : action(row)}</td>
            <td data-label={t.day}>{date(row.date, lang, true)}</td>
            {amounts && <td data-label={t.value}>{row.amountHalalas === undefined ? "—" : money(row.amountHalalas, lang)}</td>}
            {quantities && <td data-label={t.quantity}>{row.quantity === undefined ? "—" : number(row.quantity, lang)}</td>}
            <td data-label={t.status}><span className={styles.badge}>{statusLabel(row.status, lang)}</span></td>
          </tr>
        ))}</tbody>
      </table>
      {item && (
        <Drawer lang={lang} title={item.title[lang]} onClose={() => {
          setSelected(""); requestAnimationFrame(() => trigger.current?.focus());
        }}>
          <div className={styles.detail}>
            <span className={styles.badge}>{statusLabel(item.status, lang)}</span>
            <p>{item.detail[lang]}</p>
            <dl>
              <div><dt>{t.day}</dt><dd>{date(item.date, lang)}</dd></div>
              {item.amountHalalas !== undefined && <div><dt>{t.value}</dt><dd>{money(item.amountHalalas, lang)}</dd></div>}
              {item.quantity !== undefined && <div><dt>{t.quantity}</dt><dd>{number(item.quantity, lang)}</dd></div>}
            </dl>
            {tab.id === "products" && item.id === "p1" && <a className={styles.primary} href="/vendor">{t.record}</a>}
          </div>
        </Drawer>
      )}
    </>
  );
}

function Records({ lang, tab, status, onTab, revalidating }: {
  lang: Lang; tab: DemoTab; status: string; onTab: Navigate; revalidating: boolean;
}) {
  const t = labels[lang];
  const [query, setQuery] = useState("");
  const [oldest, setOldest] = useState(false);
  const [selection, setSelection] = useState<ProductSelection | null>(null);
  const products = tab.id === "products" && !revalidating ? tab : null;
  const selectedIds = selectedVendorProducts(selection, products);
  if (selection && selectedIds.size !== selection.ids.size) {
    setSelection(products && selectedIds.size ? { source: products, ids: selectedIds } : null);
  }
  if (revalidating) return <p className={styles.panel} role="status">{t.refreshingProducts}</p>;
  const active = status === "all" ? "" : status;
  const options = Array.from(new Set(tab.items.map(row => row.status)));
  const rows = tab.items.filter(row => (!active || row.status === active) &&
    matches(query, row.title, row.detail, statusLabel(row.status, lang)))
    .sort((a, b) => (oldest ? 1 : -1) * a.date.localeCompare(b.date));
  const visibleIds = new Set(rows.map(row => row.id));
  const visibleSelected = [...visibleIds].filter(id => selectedIds.has(id)).length;
  const allVisibleSelected = visibleIds.size > 0 && visibleSelected === visibleIds.size;
  function toggleProducts(ids: readonly string[], checked: boolean) {
    if (products) setSelection(previous => toggleVendorProducts(previous, products, ids, checked));
  }
  return (
    <section className={styles.panel}>
      <div className={styles.tools}>
        <SearchBox label={t.search} value={query} lang={lang} onChange={setQuery} testId="record-search" />
        <button type="button" className={styles.secondary} onClick={() => setOldest(!oldest)}>
          <ArrowDownUp size={17} aria-hidden="true" />{oldest ? t.oldest : t.newest}
        </button>
      </div>
      <div className={styles.filters} role="group" aria-label={t.status}>
        <button type="button" aria-pressed={!active} onClick={() => onTab(tab.id)}>{t.all}</button>
        {options.map(option => (
          <button type="button" key={option} data-testid={"status-" + option} aria-pressed={active === option}
            onClick={() => onTab(tab.id, option)}>{statusLabel(option, lang)}</button>
        ))}
      </div>
      <div className={styles.results} role="status">{t.results} · {number(rows.length, lang)}</div>
      {products && (products.items.length > 0 || selectedIds.size > 0) && (
        <div className={styles.productSelection}>
          <ProductCheckbox label={t.selectVisible} showLabel checked={allVisibleSelected}
            mixed={visibleSelected > 0 && !allVisibleSelected} disabled={visibleIds.size === 0}
            onChange={checked => toggleProducts([...visibleIds], checked)} />
          <p className={styles.results} role="status" data-testid="product-selection-count">
            {t.selectedProducts} · {number(selectedIds.size, lang)}
            {" · "}{t.hiddenProducts} · {number(selectedIds.size - visibleSelected, lang)}
          </p>
          <button type="button" className={styles.secondary} aria-disabled={selectedIds.size === 0}
            onClick={() => { if (selectedIds.size) setSelection(null); }}>{t.clearProducts}</button>
        </div>
      )}
      {rows.length ? <RecordRows items={rows} tab={tab} lang={lang} productSelection={products ? {
        ids: selectedIds, toggle: (id, checked) => toggleProducts([id], checked),
      } : undefined} /> : (
        <div className={styles.empty}>
          <p>{query || active ? t.noMatch : t.empty}</p>
          {(query || active) && <button type="button" data-testid="clear-filters" className={styles.secondary}
            onClick={() => { setQuery(""); onTab(tab.id); }}>{t.clear}</button>}
        </div>
      )}
    </section>
  );
}

function SupplierFacts({ profile, lang }: { profile: SupplierProfile; lang: Lang }) {
  const t = labels[lang];
  return (
    <>
      <dl>
        <div><dt>{t.category}</dt><dd>{profile.category[lang]}</dd></div>
        <div><dt>{t.city}</dt><dd>{profile.city[lang]}</dd></div>
        <div><dt>{t.rating}</dt><dd>{number(profile.rating, lang)}</dd></div>
        <div><dt>{t.minimum}</dt><dd data-testid="supplier-minimum">{money(profile.minimumHalalas, lang)}</dd></div>
      </dl>
      <h2>{t.offers}</h2>
      {profile.products.length ? (
        <ul>{profile.products.map(product => <li key={product.en}>{product[lang]}</li>)}</ul>
      ) : <p>{t.noProducts}</p>}
    </>
  );
}

const phoneQuery = "(max-width: 760px)";
function watchPhone(change: () => void) {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

function Suppliers({ directory, lang }: { directory: SupplierDirectory; lang: Lang }) {
  const t = labels[lang];
  const phone = useSyncExternalStore(watchPhone, () => window.matchMedia(phoneQuery).matches, () => false);
  const filterId = useId();
  const categoryToggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [lowest, setLowest] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [detail, setDetail] = useState<string[]>([]);
  const origin = useRef<HTMLButtonElement | null>(null);
  const categories = Array.from(new Map(directory.items.map(item => [item.category.en, item.category])).values());
  const selectedCategory = categories.find(option => option.en === category);
  function chooseCategory(value: string) {
    setCategory(value);
    setExpanded(false);
    if (phone) categoryToggle.current?.focus();
  }
  const matchesFilter = directory.items.filter(item => (!category || category === item.category.en)
    && matches(query, item.name, item.category, item.city, ...item.products));
  matchesFilter.sort((a, b) => lowest ? a.minimumHalalas - b.minimumHalalas : b.rating - a.rating);
  const profiles = directory.items.filter(profile => detail.includes(profile.id));
  function open(button: HTMLButtonElement, ids: string[]) {
    origin.current = button;
    setDetail(ids);
  }
  function close() {
    setDetail([]);
    requestAnimationFrame(() => origin.current?.focus());
  }
  if (!directory.items.length) return <p className={styles.panel} role="status">{t.directory}</p>;
  return (
    <>
      <section className={`${styles.panel} ${styles.supplierTools}`}>
        <div className={styles.tools}>
          <SearchBox label={t.supplierSearch} prompt={phone ? (lang === "ar" ? "بحث عن مورّد" : "Search suppliers") : t.supplierSearch}
            value={query} lang={lang} onChange={setQuery} testId="supplier-search" />
          <button type="button" className={styles.secondary} onClick={() => setLowest(!lowest)}>
            <ArrowDownUp size={18} aria-hidden="true" />{lowest ? t.lowest : t.highest}
          </button>
        </div>
        <button type="button" ref={categoryToggle} className={styles.categoryToggle} data-testid="supplier-categories"
          aria-expanded={expanded} aria-controls={filterId} onClick={() => setExpanded(!expanded)}>
          <span>{selectedCategory?.[lang] ?? (lang === "ar" ? "كل الفئات" : "All categories")} ({number(categories.length, lang)})</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <div id={filterId} data-testid="supplier-filters" className={styles.filters} role="group" aria-label={t.category}
          onKeyDown={event => {
            if (phone && event.key === "Escape") {
              setExpanded(false);
              categoryToggle.current?.focus();
            }
          }}>
          <button type="button" aria-pressed={!category} onClick={() => chooseCategory("")}>{t.all}</button>
          {categories.map(option => (
            <button type="button" key={option.en} data-testid={"category-" + option.en}
              aria-pressed={category === option.en} onClick={() => chooseCategory(option.en)}>{option[lang]}</button>
          ))}
        </div>
        <div className={styles.between}>
          <span className={styles.muted} role="status">{t.results} · {number(matchesFilter.length, lang)}</span>
          {selection.length > 0 && <div className={styles.selection}>
            {selection.length === 2 ? <button type="button" className={styles.primary} data-testid="compare-suppliers"
              onClick={event => open(event.currentTarget, selection)} aria-haspopup="dialog">{t.compare} (2)</button>
              : <span className={styles.muted}>{t.selection}</span>}
            <button type="button" className={styles.textButton} onClick={() => setSelection([])}>{t.reset}</button>
          </div>}
        </div>
      </section>
      {!matchesFilter.length ? (
        <div className={styles.empty}>
          <p>{t.noMatch}</p>
          <button type="button" data-testid="clear-filters" className={styles.secondary}
            onClick={() => { setQuery(""); chooseCategory(""); }}>{t.clear}</button>
        </div>
      ) : (
        <div className={styles.suppliers}>
          {matchesFilter.map(profile => {
            const chosen = selection.includes(profile.id);
            return (
              <article key={profile.id} className={styles.panel} data-testid={"supplier-card-" + profile.id}
                data-category={profile.category.en}>
                <div className={styles.between}>
                  <span className={styles.symbol}><Store aria-hidden="true" size={23} /></span>
                  <span className={styles.rating}><Star aria-hidden="true" size={16} />{t.rating} {number(profile.rating, lang)}</span>
                </div>
                <h2>{profile.name[lang]}</h2>
                <div className={styles.place}>
                  <MapPin size={16} aria-hidden="true" />{profile.city[lang]} · {profile.category[lang]}
                </div>
                <p className={styles.minimum}>{t.minimum} <strong>{money(profile.minimumHalalas, lang)}</strong></p>
                <div className={styles.actions}>
                  <button type="button" className={styles.secondary} data-testid="view-profile" aria-haspopup="dialog"
                    onClick={event => open(event.currentTarget, [profile.id])}>{t.profile}</button>
                  {(chosen || selection.length < 2) && (
                    <button type="button" className={styles.textButton} aria-pressed={chosen}
                      onClick={() => setSelection(chosen ? selection.filter(id => id !== profile.id) : [...selection, profile.id])}>
                      {chosen ? t.remove : t.compare}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {profiles.length > 0 && (
        <Drawer lang={lang} title={profiles.length === 1 ? profiles[0].name[lang] : t.compare} onClose={close}>
          <div className={styles.detail}>
            {profiles.length === 1 ? <SupplierFacts profile={profiles[0]} lang={lang} /> : (
              <table className={styles.compare}>
                <thead><tr><th scope="col">{t.supplier}</th>
                  {profiles.map(item => <th scope="col" key={item.id}>{item.name[lang]}</th>)}
                </tr></thead>
                <tbody>
                  {[
                    [t.category, ...profiles.map(item => item.category[lang])],
                    [t.city, ...profiles.map(item => item.city[lang])],
                    [t.minimum, ...profiles.map(item => money(item.minimumHalalas, lang))],
                    [t.rating, ...profiles.map(item => number(item.rating, lang))],
                    [t.offers, ...profiles.map(item => item.products.map(product => product[lang]).join(lang === "ar" ? "، " : ", "))],
                  ].map(([label, left, right]) => <tr key={label}><th scope="row">{label}</th><td>{left}</td><td>{right}</td></tr>)}
                </tbody>
              </table>
            )}
            <button type="button" className={styles.secondary} onClick={close}>{t.return}</button>
          </div>
        </Drawer>
      )}
    </>
  );
}

function Directory({ lang, load }: { lang: Lang; load: Loader }) {
  const t = labels[lang];
  const [result, setResult] = useState<SupplierDirectory | "loading" | "failed" | "denied">("loading");
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  useEffect(() => { loader.current = load; }, [load]);
  useEffect(() => {
    let active = true;
    async function request() {
      try {
        const response = await loader.current();
        if (active) setResult(response ?? "denied");
      } catch {
        if (active) setResult("failed");
      }
    }
    queueMicrotask(() => { if (active) void request(); });
    return () => { active = false; };
  }, [attempt]);
  if (typeof result !== "string") return <Suppliers directory={result} lang={lang} />;
  if (result === "loading") return <p className={styles.panel} role="status">{t.loading}</p>;
  return (
    <section className={styles.panel}>
      <p role="alert">{t[result]}</p>
      <button type="button" className={styles.secondary} onClick={() => {
        setResult("loading");
        setAttempt(value => value + 1);
      }}>{t.retry}</button>
    </section>
  );
}

const compactOrder = {
  "orders-new": ["newBadge", "newWatermark"],
  "orders-completed": ["compact-completedBadge", "completedWatermark"],
  "orders-processing": ["compact-progressBadge", "progressWatermark"],
} as const;
const compactOrderIds = Object.keys(compactOrder);

function compactMetricPosition(kpi: DemoKpi) {
  const index = compactOrderIds.indexOf(kpi.id);
  return index === -1 ? compactOrderIds.length : index;
}

function Overview({ lang, data, onTab, artwork }:
  Pick<DashboardHomeProps, "lang" | "data" | "onTab"> & { artwork?: VendorOverviewArtwork }) {
  const t = labels[lang];
  const orders = data.tabs.find(item => item.id === "orders");
  const latest = orders ?? data.tabs[0];
  const featured = latest ? [...latest.items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4) : [];
  const kpis = artwork
    ? data.kpis.toSorted((left, right) => compactMetricPosition(left) - compactMetricPosition(right))
    : data.kpis;
  return (
    <>
      <div className={artwork ? overviewStyles.compact : styles.metrics} data-testid="vendor-kpis">
        {kpis.map(kpi => {
          const Glyph = kpi.unit === "halalas" ? CircleDollarSign : tabIcon(kpi.tab);
          const images = artwork && Object.hasOwn(compactOrder, kpi.id)
            ? compactOrder[kpi.id as keyof typeof compactOrder]
            : undefined;
          const button = (
            <button key={kpi.id} type="button" data-testid={"kpi-" + kpi.id} data-tab={kpi.tab}
              className={artwork ? overviewStyles.metric : styles.metric} onClick={() => onTab(kpi.tab, kpi.status)}>
              {artwork && images ? (
                <>
                  <img className={overviewStyles.watermark} src={artwork[images[1]]} alt="" width={70} height={70} />
                  <img className={overviewStyles.badge} src={artwork[images[0]]} alt="" width={48} height={48} />
                </>
              ) : (
                <span className={artwork ? `${styles.symbol} ${overviewStyles.productIcon}` : styles.symbol}>
                  <Glyph size={20} aria-hidden="true" />
                </span>
              )}
              <span>{kpi.label[lang]}</span>
              <strong>{metric(kpi, lang)}</strong>
              {!artwork && <ArrowUpRight aria-hidden="true" size={17} className={styles.arrow} />}
            </button>
          );
          return artwork ? (
            <Card key={kpi.id} className={overviewStyles.card}
              data-order-metric={images ? "" : undefined} data-status={kpi.status}>
              {button}
            </Card>
          ) : button;
        })}
        {artwork && <Payments lang={lang} artwork={artwork} />}
      </div>
      <div className={styles.summary}>
        <Chart series={data.series} lang={lang} />
        <section className={styles.panel}>
          <h2>{t.quick}</h2>
          <div className={styles.shortcuts}>
            {data.tabs.map(tab => {
              const Glyph = tabIcon(tab.id);
              return (
                <button key={tab.id} type="button" data-testid={"quick-" + tab.id} onClick={() => onTab(tab.id)}>
                  <Glyph size={20} aria-hidden="true" /><span>{tab.label[lang]}</span>
                  <ChevronRight className={styles.arrow} aria-hidden="true" size={17} />
                </button>
              );
            })}
            <button type="button" onClick={() => onTab("suppliers")}>
              <Truck size={20} aria-hidden="true" /><span>{t.suppliers}</span>
              <ChevronRight className={styles.arrow} aria-hidden="true" size={17} />
            </button>
          </div>
        </section>
      </div>
      {latest && <section className={styles.panel}>
        <div className={styles.between}>
          <h2>{orders ? t.recent : t.activity}</h2>
          <button type="button" className={styles.textButton} onClick={() => onTab(latest.id)}>
            {t.showAll}<ChevronRight size={17} aria-hidden="true" className={styles.arrow} />
          </button>
        </div>
        {featured.length ? <RecordRows items={featured} lang={lang} tab={latest} compact /> : <p>{t.empty}</p>}
      </section>}
    </>
  );
}

export default function VendorHome({ lang, data, tab, status, onTab, loadSuppliers, productsRevalidating = false, vendorOverviewArtwork }:
  DashboardHomeProps & { productsRevalidating?: boolean; vendorOverviewArtwork?: VendorOverviewArtwork }) {
  const t = labels[lang];
  if (data.area !== "vendor" || data.illustrative !== true) return <h1>{t.unavailable}</h1>;
  const current = data.tabs.find(item => item.id === tab);
  const directory = tab === "suppliers";
  const heading = directory ? t.suppliers : current?.label[lang] ?? t.home;
  return (
    <div className={styles.home} data-testid="vendor-home" data-tab={tab} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      <div className={styles.between}>
        <div>
          <h1>{heading}</h1>
          <p className={styles.caption}>{t.sample} · {t.asOf} <time dateTime={data.asOf}>{date(data.asOf, lang)}</time></p>
        </div>
        {tab === "home" && <button type="button" className={styles.primary} data-testid="discover-suppliers"
          onClick={() => onTab("suppliers")}><Store size={19} aria-hidden="true" />{t.suppliers}</button>}
      </div>
      {directory ? <Directory lang={lang} load={loadSuppliers} key={data.asOf + data.period} /> :
        current ? <Records key={current.id} lang={lang} tab={current} status={status} onTab={onTab}
          revalidating={current.id === "products" && productsRevalidating} /> :
        tab === "home" ? <Overview lang={lang} data={data} onTab={onTab} artwork={vendorOverviewArtwork} /> : <p role="status">{t.empty}</p>}
    </div>
  );
}
