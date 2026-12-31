"use client";

import { useId, useRef, useState } from "react";
import {
  ArrowLeftRight, ArrowUpRight, Bell, Check, ChevronLeft, ChevronRight,
  Bookmark, ClipboardCheck, Eye, Lightbulb, Search, Store,
} from "lucide-react";
import type { DemoItem, DemoKpi, DemoPoint, DemoTab } from "../../lib/demo-contract";
import type { DashboardHomeProps } from "./home-contract";
import Drawer from "./drawer";
import styles from "./investor-home.module.css";

type Lang = DashboardHomeProps["lang"];
type PickTab = DashboardHomeProps["onTab"];

const statuses: Record<string, [string, string]> = {
  new: ["جديدة", "New"], reviewed: ["تمت المراجعة", "Reviewed"],
  saved: ["محفوظ", "Saved"], watching: ["قيد المتابعة", "Watching"],
  read: ["مقروء", "Read"], unread: ["غير مقروء", "Unread"],
};

function statusLabel(key: string, lang: Lang) {
  const pair = Object.hasOwn(statuses, key) ? statuses[key] : undefined;
  return pair ? pair[lang === "ar" ? 0 : 1] : key.replace(/[-_]/g, " ");
}

function format(value: number, lang: Lang, unit: DemoKpi["unit"] = "count") {
  const locale = lang === "ar" ? "ar-SA-u-nu-arab" : "en";
  if (unit === "halalas") {
    return (value / 100).toLocaleString(locale, { style: "currency", currency: "SAR" });
  }
  const number = value.toLocaleString(locale);
  if (unit === "percent") return number + (lang === "ar" ? "٪" : "%");
  if (unit === "days") return lang === "ar" ? number + " يوم" : number + (value === 1 ? " day" : " days");
  return number;
}

function dateLabel(iso: string, lang: Lang, short = false) {
  return new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: short ? undefined : "numeric", timeZone: "UTC",
  });
}

function DailyChart({ points, lang }: { points: DemoPoint[]; lang: Lang }) {
  const [position, setPosition] = useState<number>();
  const fill = useId();
  const ar = lang === "ar";
  const title = ar ? "عدد المتاجر حسب التاريخ" : "Stores by record date";
  if (!points.length) {
    return <section className={styles.panel}><h2>{title}</h2>
      <p>{ar ? "لا توجد بيانات لهذه الفترة." : "No activity data for this period."}</p>
    </section>;
  }

  const last = points.length - 1;
  const selected = Math.min(position ?? last, last);
  const point = points[selected];
  const ceiling = Math.max(1, ...points.map(entry => entry.value));
  const x = (index: number) => last ? index / last * 100 : 50;
  const y = (value: number) => 100 - value / ceiling * 100;
  const line = points.map((entry, index) => x(index) + "," + y(entry.value)).join(" ");
  const summary = dateLabel(point.date, lang) + " · " + format(point.value, lang);
  const dates = [...new Set([0, Math.round(last / 2), last])];

  return (
    <section className={styles.panel} data-testid="daily-chart">
      <div className={styles.chartHeading}>
        <h2>{title}</h2>
        <span className={styles.legend}>{ar ? "عدد المتاجر" : "Store count"}</span>
        <bdi className={styles.point}>{summary}</bdi>
      </div>
      <div className={styles.figure} dir="ltr">
        <div className={styles.axis} aria-hidden="true">
          <span>{format(ceiling, lang)}</span><span>{format(0, lang)}</span>
        </div>
        <div className={styles.plot}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".18" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {[0, 25, 50, 75, 100].map(level => (
              <line key={level} y1={level} y2={level} x2="100" stroke="var(--line)"
                strokeDasharray={level === 100 ? undefined : "4 4"} vectorEffect="non-scaling-stroke" />
            ))}
            {last > 0 && <>
              <polygon points={"0,100 " + line + " 100,100"} fill={"url(#" + fill + ")"} />
              <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.5"
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </>}
            <line x1={x(selected)} x2={x(selected)} y2="100" stroke="currentColor"
              strokeDasharray="4 4" opacity=".55" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className={styles.dot} style={{ left: x(selected) + "%", top: y(point.value) + "%" }} />
        </div>
        {last > 0 && <div className={styles.dates} aria-hidden="true">
          {dates.map(index => <bdi key={index}>{dateLabel(points[index].date, lang, true)}</bdi>)}
        </div>}
        {last > 0 && <input className={styles.scrub} type="range" min={0} max={last} value={selected}
          aria-label={ar ? "اختر يومًا لعرض العدد" : "Choose a day to inspect its count"}
          aria-valuetext={summary} onChange={event => setPosition(event.currentTarget.valueAsNumber)} />}
      </div>
      <details className={styles.values}>
        <summary>{ar ? "عرض الأعداد اليومية" : "View daily counts"}</summary>
        <div className={styles.scroll}>
          <table data-testid="daily-values">
            <thead><tr><th>{ar ? "التاريخ" : "Date"}</th><th>{ar ? "العدد" : "Count"}</th></tr></thead>
            <tbody>{points.map(entry => (
              <tr key={entry.date}><td>{dateLabel(entry.date, lang)}</td><td>{format(entry.value, lang)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const icons = { stores: Store, opportunities: Lightbulb, notifications: Bell };

function ItemRow({ item, lang, group, inspect, noticePreview }: {
  item: DemoItem; lang: Lang; group: string; inspect: (button: HTMLButtonElement) => void; noticePreview: boolean;
}) {
  const Icon = icons[group as keyof typeof icons] ?? Store;
  const Arrow = lang === "ar" ? ChevronLeft : ChevronRight;
  if (noticePreview) {
    return (
      <button type="button" data-testid={"row-" + item.id} className={styles.notice}
        onClick={event => inspect(event.currentTarget)}>
        <span className={styles.tile} data-unread={item.status === "unread" || undefined}>
          <Icon aria-hidden="true" />
          <span className={styles.noticeStatus}>{statusLabel(item.status, lang)}</span>
        </span>
        <span className={styles.name}>
          <strong>{item.title[lang]}</strong>
          <small className={styles.noticeDetail}>{item.detail[lang]}</small>
        </span>
        <time dateTime={item.date}>{dateLabel(item.date, lang, true)}</time>
      </button>
    );
  }
  return (
    <button type="button" data-testid={"row-" + item.id} className={styles.row} onClick={event => inspect(event.currentTarget)}>
      <span className={styles.tile}><Icon aria-hidden="true" /></span>
      <span className={styles.name}>
        <strong>{item.title[lang]}</strong><small>{dateLabel(item.date, lang)}</small>
      </span>
      <span className={styles.badge}>{statusLabel(item.status, lang)}</span>
      <Arrow size={18} aria-hidden="true" />
    </button>
  );
}

function Details({ items, lang }: { items: DemoItem[]; lang: Lang }) {
  const ar = lang === "ar";
  const fields: [string, (item: DemoItem) => string][] = [
    [ar ? "الحالة" : "Status", item => statusLabel(item.status, lang)],
    [ar ? "التاريخ" : "Date", item => dateLabel(item.date, lang)],
    [ar ? "التفاصيل" : "Details", item => item.detail[lang]],
  ];
  if (items.some(item => item.amountHalalas !== undefined)) {
    fields.push([ar ? "المبلغ" : "Amount", item => item.amountHalalas === undefined
      ? "—" : format(item.amountHalalas, lang, "halalas")]);
  }
  if (items.some(item => item.quantity !== undefined)) {
    fields.push([ar ? "الكمية" : "Quantity", item => item.quantity === undefined
      ? "—" : format(item.quantity, lang)]);
  }

  return (
    <div className={styles.detail}>
      {items.length === 1 ? (
        <dl>{fields.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value(items[0])}</dd></div>
        ))}</dl>
      ) : (
        <table>
          <thead><tr><th scope="col">{ar ? "البيان" : "Field"}</th>
            {items.map(item => <th scope="col" key={item.id}>{item.title[lang]}</th>)}
          </tr></thead>
          <tbody>{fields.map(([label, value]) => (
            <tr key={label}><th scope="row">{label}</th>
              {items.map(item => <td key={item.id}>{value(item)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      )}
      <p>{ar ? "بيانات توضيحية للقراءة فقط." : "Illustrative data. Read only."}</p>
    </div>
  );
}

function StoreTable({ items, lang, inspect }: {
  items: DemoItem[]; lang: Lang; inspect: (id: string, button: HTMLButtonElement) => void;
}) {
  const ar = lang === "ar";
  const status = ar ? "الحالة" : "Status";
  const date = ar ? "تاريخ السجل" : "Record date";

  return (
    <table className={styles.storeTable} role="table" data-testid="investor-overview-stores">
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">{ar ? "المتجر" : "Store"}</th>
          <th scope="col" role="columnheader">{status}</th>
          <th scope="col" role="columnheader">{date}</th>
          <th scope="col" role="columnheader">{ar ? "الإجراءات" : "Actions"}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map(item => (
          <tr key={item.id} role="row">
            <th scope="row" role="rowheader">
              <span className={styles.storeName}>
                <span className={styles.tile}><Store aria-hidden="true" /></span>
                <bdi>{item.title[lang]}</bdi>
              </span>
            </th>
            <td role="cell">
              <small className={styles.cardLabel} aria-hidden="true">{status}</small>
              <span className={styles.storeStatus}>{statusLabel(item.status, lang)}</span>
            </td>
            <td role="cell">
              <small className={styles.cardLabel} aria-hidden="true">{date}</small>
              <time dateTime={item.date}>{dateLabel(item.date, lang)}</time>
            </td>
            <td role="cell" className={styles.storeAction}>
              <button type="button" data-testid={"row-" + item.id}
                aria-label={(ar ? "عرض تفاصيل " : "View details for ") + item.title[lang]}
                onClick={event => inspect(item.id, event.currentTarget)}>
                <Eye size={18} aria-hidden="true" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ItemList({ group, lang, status, onTab, featured = false }: {
  group: DemoTab; lang: Lang; status: string; onTab: PickTab; featured?: boolean;
}) {
  const ar = lang === "ar";
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const stores = group.id === "stores" && !featured;
  const portfolio = group.id === "stores" && featured;
  const noticePreview = group.id === "notifications" && featured;
  const title = portfolio
    ? (ar ? "المتاجر في قائمتك الاستثمارية" : "Stores in your investment list")
    : group.label[lang];
  const choices = Array.from(new Set(group.items.map(item => item.status)));
  const term = query.trim().toLowerCase();
  const matching = group.items.filter(item => (!status || status === "all" || item.status === status) &&
    [item.title.ar, item.title.en, item.detail.ar, item.detail.en].some(value => value.toLowerCase().includes(term)));
  const list = featured ? matching.slice(0, portfolio ? 7 : 4) : matching;
  const selection = list.filter(item => chosen.includes(item.id));
  const details = list.filter(item => opened.includes(item.id));
  const compare = ar ? "مقارنة تفاصيل المتاجر" : "Compare store details";

  function reset() {
    setQuery("");
    setChosen([]);
    if (status) onTab(group.id);
  }

  function inspect(ids: string[], button: HTMLButtonElement) {
    trigger.current = button;
    setOpened(ids);
  }

  function close() {
    setOpened([]);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return (
    <section className={portfolio ? `${styles.panel} ${styles.portfolio}` : styles.panel} aria-label={title}>
      {featured ? (
        <div className={styles.between}>
          <h2>{title}</h2>
          <button type="button" className={styles.link} onClick={() => onTab(group.id)}
            aria-label={(ar ? "عرض الكل، " : "View all, ") + group.label[lang]}>
            {ar ? "عرض الكل" : "View all"}
          </button>
        </div>
      ) : (
        <>
          <div className={styles.between}>
            <label className={styles.search}>
              <Search size={18} aria-hidden="true" />
              <input type="search" data-testid="investor-search" value={query}
                aria-label={ar ? "البحث في القائمة" : "Search the list"}
                placeholder={ar ? "بحث بالاسم أو التفاصيل" : "Search by name or details"}
                onChange={event => { setQuery(event.target.value); setChosen([]); }} />
            </label>
            <button type="button" data-testid="reset-filters" className={styles.link} onClick={reset}>
              {ar ? "مسح الفلاتر" : "Clear filters"}
            </button>
          </div>
          <div className={styles.filters} role="group" aria-label={ar ? "الحالة" : "Status"}>
            <button type="button" aria-pressed={!status || status === "all"}
              onClick={() => { setChosen([]); onTab(group.id); }}>
              {ar ? "الكل" : "All"}
            </button>
            {choices.map(choice => (
              <button type="button" key={choice} data-testid={"status-" + choice} aria-pressed={status === choice}
                onClick={() => { setChosen([]); onTab(group.id, choice); }}>
                {statusLabel(choice, lang)}
              </button>
            ))}
          </div>
          <div className={styles.between}>
            <p role="status">{ar ? "النتائج" : "Results"} ({format(list.length, lang)})</p>
            {stores && (
              <button type="button" data-testid="compare-stores" className={styles.compare}
                disabled={selection.length !== 2}
                onClick={event => inspect(selection.map(item => item.id), event.currentTarget)}>
                <ArrowLeftRight size={18} aria-hidden="true" />
                {compare} ({format(selection.length, lang)}/{format(2, lang)})
              </button>
            )}
          </div>
          {stores && list.length > 0 && <p className={styles.hint}>
            {list.length < 2
              ? (ar ? "تتطلب المقارنة متجرين في النتائج." : "Comparison needs two stores in the results.")
              : (ar ? "اختر متجرين من القائمة للمقارنة." : "Select two stores below to compare them.")}
          </p>}
        </>
      )}
      {list.length === 0 && <p className={styles.empty}>
        {group.items.length === 0
          ? (ar ? "لا توجد سجلات في هذه الفترة." : "No records in this period.")
          : (ar ? "لا توجد نتائج مطابقة. غيّر البحث أو الحالة." : "No matches. Change the search or status.")}
      </p>}
      {portfolio && list.length > 0 && (
        <StoreTable items={list} lang={lang} inspect={(id, button) => inspect([id], button)} />
      )}
      {!portfolio && <ul className={noticePreview ? styles.noticeList : styles.list}>
        {list.map(item => {
          const selected = chosen.includes(item.id);
          return (
            <li key={item.id}>
              <ItemRow item={item} group={group.id} lang={lang} noticePreview={noticePreview}
                inspect={button => inspect([item.id], button)} />
              {stores && (
                <button type="button" className={styles.choose} data-testid={"choose-" + item.id}
                  aria-label={compare + " · " + item.title[lang]} aria-pressed={selected}
                  disabled={!selected && selection.length === 2}
                  onClick={() => setChosen(previous => selected
                    ? previous.filter(id => id !== item.id)
                    : [...previous, item.id])}>
                  <span>{selected && <Check size={16} aria-hidden="true" />}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>}
      {details.length > 0 && details.length === opened.length && (
        <Drawer lang={lang} title={details.length === 1 ? details[0].title[lang] : compare} onClose={close}>
          <Details items={details} lang={lang} />
        </Drawer>
      )}
    </section>
  );
}

function Overview({ data, lang, onTab }: DashboardHomeProps) {
  const ar = lang === "ar";
  const stores = data.tabs.find(group => group.id === "stores");
  const notices = data.tabs.find(group => group.id === "notifications");
  const opportunities = data.tabs.find(group => group.id === "opportunities");
  const shortcuts = [
    opportunities && {
      key: "opportunities", label: opportunities.label[lang], Icon: Lightbulb, tab: opportunities.id,
      detail: ar ? "استعرض الفرص وراجع تفاصيلها" : "Browse and review opportunities",
    },
    stores && {
      key: "stores", label: ar ? "المتاجر المحفوظة" : "Saved stores", Icon: Bookmark, tab: stores.id,
      detail: ar ? "اعرض المتاجر التي حفظتها" : "See the stores you saved",
    },
    stores && {
      key: "compare", label: ar ? "مقارنة المتاجر" : "Compare stores", Icon: ArrowLeftRight, tab: "compare",
      detail: ar ? "قارن متجرين جنبًا إلى جنب" : "Compare two stores side by side",
    },
    notices && {
      key: "notifications", label: notices.label[lang], Icon: Bell, tab: notices.id,
      detail: ar ? "اطّلع على آخر التحديثات" : "See recent updates",
    },
  ];

  return (
    <>
      <div className={styles.kpis}>
        {data.kpis.map(kpi => {
          const Icon = kpi.status === "saved" ? Bookmark : kpi.status === "watching" ? Eye :
            kpi.status === "reviewed" ? ClipboardCheck : icons[kpi.tab as keyof typeof icons] ?? Store;
          return (
            <button key={kpi.id} type="button" data-testid={"kpi-" + kpi.id}
              onClick={() => onTab(kpi.tab, kpi.status)}>
              <span className={styles.tile}><Icon aria-hidden="true" /></span>
              <span>{kpi.label[lang]}<bdi>{format(kpi.value, lang, kpi.unit)}</bdi></span>
            </button>
          );
        })}
      </div>
      <section className={styles.panel}>
        <h2>{ar ? "إجراءات سريعة" : "Quick actions"}</h2>
        <div className={styles.shortcuts}>
          {shortcuts.map(entry => entry && (
            <button key={entry.key} type="button" data-testid={"quick-" + entry.key}
              onClick={() => onTab(entry.tab, entry.key === "stores" ? "saved" : undefined)}>
              <span className={styles.tile}><entry.Icon aria-hidden="true" /></span>
              <span className={styles.shortcutText}>
                <strong>{entry.label}</strong><small>{entry.detail}</small>
              </span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
      {stores && <ItemList group={stores} lang={lang} status="" onTab={onTab} featured />}
      <div className={styles.activity}>
        {notices && <ItemList group={notices} lang={lang} status="" onTab={onTab} featured />}
        <DailyChart points={data.series} lang={lang} />
      </div>
    </>
  );
}

export default function InvestorHome(props: DashboardHomeProps) {
  const { data, tab, lang, status, onTab } = props;
  const ar = lang === "ar";
  const group = data.tabs.find(entry => entry.id === tab);
  const home = tab === "home" || !tab;
  const title = home ? (ar ? "لوحة المستثمر" : "Investor dashboard") :
    group?.label[lang] ?? (ar ? "قسم غير متاح" : "Section unavailable");

  return (
    <div className={styles.home} data-testid="investor-home" data-investor-overview={home || undefined}>
      <header className={styles.heading}>
        <h1>{title}</h1>
        <p>{ar ? "بيانات توضيحية للقراءة فقط" : "Illustrative data · Read only"} · {dateLabel(data.asOf, lang)}</p>
      </header>
      {home ? (
        <Overview key={data.period} {...props} />
      ) : group ? (
        <ItemList key={[group.id, data.period].join(":")} group={group}
          lang={lang} status={status} onTab={onTab} />
      ) : (
        <button className={styles.link} type="button" onClick={() => onTab("home")}>
          {ar ? "العودة للرئيسية" : "Back to home"}
        </button>
      )}
    </div>
  );
}
