"use client";
import { ChevronDown, CircleCheck, Download, Eye, Search, ShoppingBag, UserPlus, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { exportCustomers, listAddress, readAddress, refusalWords, stateOf, states, stateWords, type CustomerAddress, type Refusal, type Shown } from "../../lib/customers";
import type { CustomerDetail, CustomerList } from "../../lib/server/customers";
import { day, money } from "../../lib/supplier-orders";
import { CustomerDrawer } from "./customer";
import { Pager, useList } from "./supplier-list";
import shared from "./products.module.css";
import orders from "./supplier-orders.module.css";
import css from "./customers.module.css";

const tones: Record<Shown, string> = { active: shared.on!, inactive: shared.off!, blocked: shared.out! };
/** The first letter, in place of a picture that a store does not get. */
const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? "";
// Opening a customer is a page of its own, so the row that opened it is remembered here, for the way back.
let opener = "";

/** The customers of a store, V013, and one of them beside the list, V014. */
export function Customers({ lang, owner, store, storeName, address, list, customer, problem, rights }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: { ar: string; en: string };
  address: CustomerAddress;
  list: CustomerList;
  customer: CustomerDetail | null;
  /** Why the customer in the address is not shown. */
  problem: Refusal | null;
  rights: { block: boolean; export: boolean };
}) {
  const [message, setMessage] = useState<string[]>(problem ? [refusalWords(problem, lang)] : []);
  const [exporting, setExporting] = useState(false);
  const [other, setOther] = useState(false);
  const taking = useRef(false), top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { total, page, size, figures, counts, items } = list;
  const href = (now: CustomerAddress, change: Partial<CustomerAddress>) => listAddress(store, now, change);
  const { router, waiting, chosen, words, setWords, panel, go, type, refresh } = useList({ lang, address, list, page, rows: items.map(({ id }) => id).join(), href,
    read: params => readAddress(params), say: setMessage });

  useEffect(() => {
    if (address.customer || !opener) return;
    (document.getElementById("open-" + opener) ?? top.current)?.focus({ preventScroll: true });
    opener = "";
    // The list that Back brings may be older than a block.
    refresh();
  }, []);
  function close() {
    if (opener === address.customer) return router.back();
    opener = address.customer;
    go({ customer: "", page: String(page) }, true);
  }

  async function take() {
    if (taking.current) return;
    taking.current = true;
    setExporting(true);
    setMessage([]);
    const file = await exportCustomers(owner, store, lang, address);
    taking.current = false;
    setExporting(false);
    if (file === "other_account") return setOther(true);
    if (typeof file === "string") return setMessage([refusalWords(file, lang)]);
    const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMessage([t(`عدد العملاء في الملف: ${file.rows}`, `Customers in the file: ${file.rows}`),
      ...(file.limited ? [t("الملف ممتلئ، وبعض العملاء ليسوا فيه.", "The file is full. Some customers are not in it.")] : [])]);
  }

  if (other) return <CustomersNotice lang={lang} words={refusalWords("other_account", lang)} again />;
  const filtered = !!(address.search || address.city || address.state);
  const cities = chosen.city && !list.cities.includes(chosen.city) ? [chosen.city, ...list.cities] : list.cities;
  const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const heads = [t("العميل", "Customer"), t("الطلبات", "Orders"), t("إجمالي الإنفاق", "Total spent"), t("آخر طلب", "Last order"), t("الحالة", "Status"), t("الإجراءات", "Actions")] as const;
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} tabIndex={-1}>{t("العملاء", "Customers")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("إدارة ومتابعة عملائك", "Manage and follow your customers")}</p>
        </div>
        {rights.export && <button type="button" className={orders.export} aria-disabled={exporting || undefined} onClick={() => void take()}>
          <Download size={16} strokeWidth={1.5} aria-hidden="true" /><span>{exporting ? t("جارٍ التصدير…", "Exporting…") : t("تصدير", "Export")}</span></button>}
      </div>

      <ul className={shared.figures}>
        {([["", Users, t("إجمالي العملاء", "All customers"), figures.all], [shared.green, CircleCheck, t("عملاء نشطين", "Active customers"), figures.active],
          [css.blue, UserPlus, t("عملاء جدد (هذا الشهر)", "New customers (this month)"), figures.newThisMonth],
          [shared.yellow, ShoppingBag, t("متوسط عدد الطلبات", "Average orders"), figures.ordersPerCustomer]] as const).map(([tone, Icon, name, value]) => (
          <li key={name} className={tone ? shared.figure + " " + tone : shared.figure}>
            <Icon size={76} strokeWidth={1} className={shared.mark} aria-hidden="true" />
            <span className={shared.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span className={shared.figureText}><span>{name}</span>
              <b>{value === null ? <><span aria-hidden="true">—</span><span className="spoken">{t("لا يوجد عملاء بعد", "No customers yet")}</span></> : <bdi>{number(value)}</bdi>}</b></span>
          </li>
        ))}
      </ul>

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={t("ابحث باسم العميل", "Search by the customer's name")} placeholder={t("ابحث باسم العميل", "Search by the customer's name")} /></label>
          <label className={shared.pick + " " + css.city}><span>{t("المدينة:", "City:")}</span>
            <select value={chosen.city} onChange={event => go({ city: event.target.value })}>
              <option value="">{t("الكل", "All")}</option>
              {cities.map(city => <option key={city} value={city}>{city}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
          <label className={shared.pick}><span>{t("الحالة:", "Status:")}</span>
            <select value={chosen.state} onChange={event => go({ state: event.target.value })}>
              <option value="">{t("الكل", "All")}</option>
              {states.map(state => <option key={state} value={state}>{t(...stateWords[state])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        </div>
      </form>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة العملاء", "Customer list")} aria-busy={waiting}>
        <nav className={css.tabs} aria-label={t("حالة العملاء", "State of the customers")}>
          {(["", ...states] as const).map(state => <Link key={state} href={href(address, { state, customer: "" })} scroll={false} aria-current={state === chosen.state ? "true" : undefined}
            onNavigate={event => { event.preventDefault(); go({ state }); }}><span>{state ? t(...stateWords[state]) : t("الكل", "All")}</span><bdi>({number(counts[state || "all"])})</bdi></Link>)}
        </nav>
        {items.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("العملاء", "Customers")}>
            <thead role="rowgroup"><tr role="row">{heads.map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {items.map(one => {
                const state = stateOf(one);
                return (
                  <tr role="row" key={one.id}>
                    <td role="cell" data-l={heads[0]}><span className={css.name}><span className={css.initial} aria-hidden="true">{initial(one.name)}</span><span><bdi>{one.name}</bdi></span></span></td>
                    <td role="cell" data-l={heads[1]}><bdi>{number(one.orders)}</bdi></td>
                    <td role="cell" data-l={heads[2]}><bdi className={css.spent}>{money(one.spentMinor, lang)}</bdi></td>
                    <td role="cell" data-l={heads[3]}>{day(one.lastOrderAt, lang)}</td>
                    <td role="cell" data-l={heads[4]}><span className={shared.pill + " " + tones[state]}>{t(...stateWords[state])}</span></td>
                    <td role="cell" data-l={heads[5]}><button type="button" id={"open-" + one.id} className={shared.act} aria-haspopup="dialog"
                      aria-label={t("عرض تفاصيل العميل ", "Show the details of ") + one.name} onClick={() => go({ customer: one.id, page: String(page) }, false, () => { opener = one.id; })}>
                      <Eye size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : filtered ? (
          <div className={shared.empty}><p>{t("لا يوجد عملاء مطابقون. غيّر البحث أو المدينة أو الحالة.", "No customer matches. Change the search, the city or the status.")}</p>
            <button type="button" className={orders.clear} onClick={() => { setWords(""); go({ search: "", city: "", state: "" }); top.current?.focus(); }}>{t("عرض كل العملاء", "Show all customers")}</button></div>
        ) : <p className={shared.empty}>{t("لا يوجد عملاء بعد. يظهر العميل هنا بعد أول طلب له من متجرك.", "No customers yet. A customer appears here after their first order from your store.")}</p>}
      </section>

      <Pager lang={lang} page={page} size={size} total={total} shown={items.length} chosen={chosen.size} to={n => href(address, { page: n, customer: "" })} go={go} />

      <div className={shared.messageBox} role="status">
        {message.length > 0 && (
          <div className={shared.message}>
            <ul>{message.map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { setMessage([]); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {customer && <CustomerDrawer key={customer.id} lang={lang} owner={owner} store={store} first={customer} block={rights.block}
        here={href(address, { page: address.page })} close={close} took={refresh} other={() => setOther(true)} />}
    </div>
  );
}

/** In place of the list, when it cannot be shown. `again`: loading the page again may help. */
export function CustomersNotice({ lang, words, again = false }: { lang: Locale; words: string; again?: boolean }) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{lang === "ar" ? "العملاء" : "Customers"}</h1></div>
      <div className={shared.notice}>
        <p role={again ? "alert" : undefined}>{words}</p>
        {again ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{lang === "ar" ? "حمّل الصفحة من جديد" : "Load the page again"}</a>
          : <a href="/">{lang === "ar" ? "العودة إلى الصفحة الرئيسية" : "Back to the home page"}</a>}
      </div>
    </div>
  );
}
