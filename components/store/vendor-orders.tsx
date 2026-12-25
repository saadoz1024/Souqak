"use client";
import { CalendarDays, ChevronDown, Download, Eye, Search, SlidersVertical, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { StoreOrderPage } from "../../lib/server/store-orders";
import { beforeDiscount, countOf, day, destination, exportOrders, listAddress, money, periods, periodWords, readAddress, refusalWords, stages, stageWords, tabOf, tabs,
  type OrderAddress, type OrderDetails, type Rights, type Tab } from "../../lib/vendor-orders";
import { Notice } from "./products";
import { pause } from "./question";
import { Pager, useList } from "./supplier-list";
import { VendorOrder, type ShownOrder } from "./vendor-order";
import { OrderFigures, StagePill } from "./vendor-order-parts";
import shared from "./products.module.css";
import seller from "./supplier-orders.module.css";
import css from "./vendor-orders.module.css";

const newer = <T extends { revision: string }>(a: T, b: T | null | undefined) => b && BigInt(b.revision) > BigInt(a.revision) ? b : a;

/** The store's orders, V011, and one of them beside the list, V012. */
export function VendorOrders({ lang, owner, store, storeName, address, list, order, unread, rights }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: { ar: string; en: string };
  address: OrderAddress;
  list: StoreOrderPage;
  /** The open order as the server read it, null while none is open. */
  order: OrderDetails | null;
  /** Why the open order is not there. */
  unread: "missing" | "failed" | null;
  rights: Rights;
}) {
  const [message, setMessage] = useState<string[]>([]);
  // What went wrong with an order after it was closed, by its id. Apart from the message, which every choice takes away: this
  // may have come while another order lay over the list, so it stays until it is closed or its order is opened.
  const [late, setLate] = useState<Readonly<Record<string, string>>>({});
  const [exporting, setExporting] = useState(false);
  const [other, setOther] = useState(false);
  // Orders as the server answered after a step. The newest revision is shown until the list has caught up.
  const [fresh, setFresh] = useState<Readonly<Record<string, OrderDetails>>>({});
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const taking = useRef(false), pushed = useRef(false), dirty = useRef(false), pressed = useRef({ tab: "", at: -Infinity });
  const top = useRef<HTMLHeadingElement>(null), opener = useRef("");
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { total, page, size } = list;
  const orders = list.orders.map(one => newer(one, fresh[one.id]));
  const href = (now: OrderAddress, change: Partial<OrderAddress>) => listAddress(store, now, change);
  const { router, waiting, chosen, words, setWords, panel, go, type, refresh } = useList({ lang, address, list, page, rows: orders.map(({ id }) => id).join(), href, read: readAddress, say: setMessage });
  const wanted = chosen.order === shut ? "" : chosen.order, arrived = address.order === wanted;
  const read = order?.id === wanted ? newer(order, fresh[wanted]) : fresh[wanted];
  // The row knows all but the parcels, so the order opens at once and its buttons follow with the server's answer.
  const shown: ShownOrder | null = !wanted ? null : read ?? (arrived ? null : orders.find(({ id }) => id === wanted) ?? null);
  const lost = !!wanted && arrived && !shown;
  const tab = tabOf(chosen.stage);

  // Forward right after closing: the address had no time to change here, so the mark would keep the order hidden.
  useEffect(() => {
    const back = () => { if (readAddress(new URLSearchParams(location.search)).order) setShut(""); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (address.order) return;
    setShut("");
    pushed.current = false;
    // The list that Back brings may be older than the last step.
    if (dirty.current) { dirty.current = false; refresh(); }
  }, [address.order]);

  /** The pressed tab shows all again. The second press of a double click must not take the choice back at once. */
  function pick(one: Tab) {
    const before = pressed.current, at = performance.now();
    pressed.current = { tab: one, at };
    if (before.tab !== one || at - before.at >= pause) go({ stage: chosen.stage === one ? "" : one });
  }
  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ order: id, page: String(page) }, false, () => { pushed.current = true; setLate(now => ({ ...now, [id]: "" })); });
  }
  function close() {
    setShut(wanted);
    const back = document.getElementById("open-" + (opener.current || wanted));
    (back ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ order: "", page: String(page) }, true);
  }
  function took(next: OrderDetails) {
    setFresh(now => ({ ...now, [next.id]: newer(next, now[next.id]) }));
    dirty.current = true;
    refresh();
  }

  async function take() {
    if (taking.current) return;
    taking.current = true;
    setExporting(true);
    setMessage([]);
    const { search, stage } = address, file = await exportOrders(owner, store, lang, { search, stage, from: list.from, to: list.to });
    taking.current = false;
    setExporting(false);
    if (file === "other_account") return setOther(true);
    if (typeof file === "string") return setMessage([refusalWords(file, lang)]);
    const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMessage([t(`عدد الطلبات في الملف: ${file.rows}`, `Orders in the file: ${file.rows}`),
      ...(stage === "being_prepared" || stage === "ready_to_ship" ? [t("الملف لا يفرّق بين «قيد التجهيز» و«جاهز للشحن»، فهو يشمل الحالتين.", "The file knows no difference between “being prepared” and “ready to ship”, so it holds both.")] : []),
      // The list also finds a name without its marks and hamzas. The file does not, until the server's export searches in the same way.
      ...(search && !file.limited && file.rows < total ? [t("البحث في الملف يطابق الحروف كما كتبتها، فطلباته أقل مما في القائمة.", "The file matches the letters exactly as you wrote them, so it holds fewer orders than the list.")] : []),
      ...(file.limited ? [t("الملف ممتلئ، والطلبات الأقدم ليست فيه.", "The file is full. The oldest orders are not in it.")] : [])]);
  }

  if (other) return <Notice lang={lang} kind="other" title={{ ar: "الطلبات", en: "Orders" }} />;
  const filtered = !!(address.search || address.stage || address.days);
  const lines = [...Object.values(late).filter(Boolean), ...message.length ? message : lost ? [unread === "failed" ? t("تعذّر تحميل هذا الطلب الآن. أغلق الرسالة ثم افتحه مرة أخرى.", "This order could not be loaded just now. Close this message, then open it again.") : refusalWords("missing", lang)] : []];
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} tabIndex={-1}>{t("الطلبات", "Orders")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("إدارة ومتابعة جميع طلباتك من مكان واحد", "Manage and follow all your orders in one place")}</p>
        </div>
        {rights.export && <button type="button" className={seller.export} aria-disabled={exporting || undefined} onClick={() => void take()}>
          <Download size={16} strokeWidth={1.5} aria-hidden="true" /><span>{exporting ? t("جارٍ التصدير…", "Exporting…") : t("تصدير", "Export")}</span></button>}
      </div>

      <OrderFigures lang={lang} counts={list.all} />

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={t("ابحث برقم الطلب أو اسم العميل", "Search by order number or customer name")} placeholder={t("ابحث برقم الطلب أو اسم العميل...", "Search by order number or customer name...")} /></label>
          <span className={shared.pick + " " + css.choice}><SlidersVertical className={css.lead} size={18} strokeWidth={1.5} aria-hidden="true" />
            <select aria-label={t("حالة الطلب", "Order status")} value={chosen.stage} onChange={event => go({ stage: event.target.value })}>
              <option value="">{t("كل الطلبات", "All orders")}</option>
              {([stages[0], "in_progress", ...stages.slice(1)] as const).map(stage => <option key={stage} value={stage}>{t(...stageWords[stage])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span>
          <span className={shared.pick + " " + css.choice}><CalendarDays className={css.lead} size={18} strokeWidth={1.5} aria-hidden="true" />
            <select aria-label={t("الفترة", "Period")} value={chosen.days} onChange={event => go({ days: event.target.value })}>
              <option value="">{t("كل الفترات", "All periods")}</option>
              {periods.map(days => <option key={days} value={days}>{t(...periodWords[days])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span>
        </div>
      </form>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة الطلبات", "Order list")} aria-busy={waiting}>
        {/* One choice stands behind these and the list above, so the two never say different things. */}
        <div className={css.tabs} role="group" aria-label={t("حالة الطلبات", "Order status")}>
          {tabs.map(one => (
            <button key={one} type="button" data-tab={one} aria-pressed={tab === one} onClick={() => pick(one)}>
              <span>{t(...stageWords[one])}</span><bdi className={css.count}>{countOf(list.counts, one).toLocaleString("en-US")}</bdi></button>
          ))}
        </div>
        {orders.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("الطلبات", "Orders")}>
            <thead role="rowgroup"><tr role="row">
              {[t("رقم الطلب", "Order number"), t("العميل", "Customer"), t("السعر", "Price"), t("كود الخصم", "Discount code"), t("السعر بعد الخصم", "After discount"), t("الحالة", "Status"), t("تاريخ الطلب", "Order date"), t("الإجراءات", "Actions")]
                .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {orders.map(one => (
                <tr role="row" key={one.id}>
                  <td role="cell" data-l={t("رقم الطلب", "Order number")}><b className={css.number}><bdi>{one.number}</bdi></b></td>
                  <td role="cell" data-l={t("العميل", "Customer")}><span className={shared.cutText} title={destination(one).name}><bdi>{destination(one).name}</bdi></span></td>
                  <td role="cell" data-l={t("السعر", "Price")}><bdi>{money(beforeDiscount(one), lang)}</bdi></td>
                  <td role="cell" data-l={t("كود الخصم", "Discount code")}>{one.couponCode ? <span className={shared.cutText} title={one.couponCode}><bdi>{one.couponCode}</bdi></span> : t("لا يوجد", "None")}</td>
                  <td role="cell" data-l={t("السعر بعد الخصم", "After discount")}><b><bdi>{money(one.totalMinor, lang)}</bdi></b></td>
                  <td role="cell" data-l={t("الحالة", "Status")}><StagePill stage={one.stage} lang={lang} /></td>
                  <td role="cell" data-l={t("تاريخ الطلب", "Order date")}>{day(one.placedAt, lang)}</td>
                  <td role="cell" data-l={t("الإجراءات", "Actions")}><button type="button" id={"open-" + one.id} className={shared.act} aria-haspopup="dialog"
                    aria-label={t("عرض تفاصيل الطلب ", "Show the details of order ") + one.number} onClick={() => open(one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : filtered ? (
          <div className={shared.empty}><p>{t("لا توجد طلبات مطابقة. غيّر البحث أو الحالة أو الفترة.", "No order matches. Change the search, the status or the period.")}</p>
            <button type="button" className={seller.clear} onClick={() => { setWords(""); go({ search: "", stage: "", days: "" }); top.current?.focus(); }}>{t("عرض كل الطلبات", "Show all orders")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد طلبات بعد. يظهر الطلب هنا بعد أن يدفع العميل ثمنه.", "No orders yet. An order appears here once the customer has paid for it.")}</p>}
      </section>

      <Pager lang={lang} page={page} size={size} total={total} shown={orders.length} chosen={chosen.size} to={n => href(address, { page: n, order: "" })} go={go} />

      <div className={shared.messageBox} role="status">
        {lines.length > 0 && (
          <div className={shared.message}>
            <ul>{lines.map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { setLate({}); if (message.length) setMessage([]); else if (lost) close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      <VendorOrder key={shown?.id ?? "none"} lang={lang} owner={owner} store={store} order={shown} rights={rights}
        here={listAddress(store, address, { page: address.page })} close={close} took={took}
        missed={(id, words) => setLate(now => ({ ...now, [id]: words }))} other={() => { setOther(true); dispatchEvent(new Event("focus")); }} />
    </div>
  );
}
