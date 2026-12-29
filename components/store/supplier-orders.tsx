"use client";
import { CalendarDays, ChevronDown, CircleCheck, Eye, Package, PackageCheck, Search, Timer, Truck, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { countPieces, day, money } from "../../lib/supplier-format";
import { ordersAddress, pieces, readOrders, stages, stageWords, type OrderAddress, type OrderPage, type Stage, type WholesaleOrder } from "../../lib/supplier-orders";
import { changed } from "./question";
import { Pager, useList } from "./supplier-list";
import { SupplierOrderDocuments, type OrderDocuments } from "./supplier-order-documents";
import { SupplierOrderTimeline } from "./supplier-order-timeline";
import shared from "./products.module.css";
import drawer from "./supplier-drawer.module.css";
import css from "./supplier-orders.module.css";

const tones: Record<Stage, string> = {
  new: shared.off!, being_prepared: drawer.care!, ready_to_ship: drawer.care!, shipped: drawer.care!, completed: shared.on!, cancelled: shared.off!,
};
const figureIcons = [["being_prepared", Timer], ["ready_to_ship", PackageCheck], ["shipped", Truck], ["completed", CircleCheck]] as const;
const typed = ["search", "product", "from", "to"] as const;

/** The supplier's orders, S010, and the details of one of them beside the list, S011. Nothing here changes an order. */
export function SupplierOrders({ lang, store, storeName, address, list, figures, order, notes, documents }: {
  lang: Locale;
  store: string;
  storeName: { ar: string; en: string };
  address: OrderAddress;
  list: OrderPage;
  /** Of the whole store, whatever is searched. */
  figures: OrderPage["counts"];
  /** The open order as the server read it, null while none is open or when it is not this store's. */
  order: WholesaleOrder | null;
  /** What the trader wrote when asking for the quote. */
  notes: string | null;
  documents: OrderDocuments;
}) {
  const [message, setMessage] = useState<string[]>([]);
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const pushed = useRef(false), opener = useRef("");
  const top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { orders, total, page, size, counts } = list;
  const href = (now: OrderAddress, change: Partial<OrderAddress>) => ordersAddress(store, now, change);
  const { router, waiting, chosen, words, clear, panel, go, type } = useList({ lang, address, list, page, rows: orders.map(({ id }) => id).join(), href, read: readOrders, say: setMessage, typed });
  const wanted = address.order === shut ? "" : address.order, shown = order?.id === wanted ? order : null;
  const lost = !!wanted && !shown;

  // Forward right after closing: the address had no time to change here, so the mark would keep the order hidden.
  useEffect(() => {
    const back = () => { if (readOrders(new URLSearchParams(location.search)).order) setShut(""); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (address.order) return;
    setShut("");
    pushed.current = false;
  }, [address.order]);

  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ order: id, page: String(page) }, false, () => { pushed.current = true; });
  }
  function close() {
    setShut(wanted);
    (document.getElementById("open-" + (opener.current || wanted)) ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ order: "", page: String(page) }, true);
  }

  const filtered = !!(address.search || address.product || address.stage || address.from || address.to);
  // Half a typed year is no day yet, and is not judged.
  const reversed = words.from > "2" && words.to > "2" && words.to < words.from;
  const date = (name: "from" | "to", label: string) => (
    <label className={shared.pick + " " + css.choice + " " + css.date}><span>{label}</span>
      <input type="date" value={words[name]} min="2000-01-01" max="2999-12-31" aria-invalid={name === "to" && reversed || undefined} aria-describedby={name === "to" && reversed ? "period-error" : undefined}
        onChange={event => type(name, event.target.value)} /><CalendarDays size={16} strokeWidth={1.5} aria-hidden="true" /></label>
  );
  const find = (name: "search" | "product", label: string, Icon: typeof Search) => (
    <label className={shared.find + " " + css.text}><Icon size={20} strokeWidth={1.5} aria-hidden="true" />
      <input type="search" name={name} value={words[name]} maxLength={100} enterKeyHint="search" onChange={event => type(name, event.target.value)} aria-label={label} placeholder={label} /></label>
  );
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} className={css.title} tabIndex={-1}>{t("الطلبات", "Orders")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("الطلبات القادمة من التجار وحالة كل منها", "The orders from traders and how each one stands")}</p>
        </div>
      </div>

      <ul className={drawer.figures}>
        {figureIcons.map(([stage, Icon]) => (
          <li key={stage} data-stage={stage}><span className={drawer.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><span>{t(...stageWords[stage])}</span><b><bdi>{(figures[stage] ?? 0).toLocaleString("en-US")}</bdi></b></span></li>
        ))}
      </ul>

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row + " " + css.row}>
          {find("search", t("ابحث برقم الطلب أو اسم التاجر", "Search by order number or trader"), Search)}
          {find("product", t("ابحث باسم المنتج", "Search by product name"), Package)}
          <label className={shared.pick + " " + css.choice}><span>{t("الحالة:", "Status:")}</span>
            <select value={chosen.stage} onChange={event => go({ stage: event.target.value })}>
              <option value="">{t("الكل", "All")}</option>
              {stages.map(stage => <option key={stage} value={stage}>{t(...stageWords[stage])} ({(counts[stage] ?? 0).toLocaleString("en-US")})</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
          {date("from", t("من يوم:", "From:"))}
          {date("to", t("إلى يوم:", "To:"))}
        </div>
        {reversed && <p id="period-error" className={css.error} role="alert">{t("اليوم الأخير قبل اليوم الأول، لذلك لم نستخدمه. اختر يومًا بعده.", "The last day is before the first day, so it is not used. Choose a later day.")}</p>}
      </form>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة الطلبات", "Order list")} aria-busy={waiting}>
        {orders.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("الطلبات", "Orders")}>
            <thead role="rowgroup"><tr role="row">
              {[t("رقم الطلب", "Order number"), t("التاجر", "Trader"), t("المنتجات", "Products"), t("الكمية المطلوبة", "Quantity"), t("الحالة", "Status"), t("القيمة", "Value"), t("تاريخ الطلب", "Order date"), t("الإجراءات", "Actions")]
                .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {orders.map(one => (
                <tr role="row" key={one.id}>
                  <td role="cell" data-l={t("رقم الطلب", "Order number")}><b><bdi>{one.number}</bdi></b></td>
                  <td role="cell" data-l={t("التاجر", "Trader")}><span className={shared.cutText} title={one.partner.name[lang]}><bdi>{one.partner.name[lang]}</bdi></span></td>
                  <td role="cell" data-l={t("المنتجات", "Products")}>{countProducts(one.lines.length, lang)}</td>
                  <td role="cell" data-l={t("الكمية المطلوبة", "Quantity")}>{countPieces(pieces(one), lang)}</td>
                  <td role="cell" data-l={t("الحالة", "Status")}><span className={shared.pill + " " + tones[one.stage]}>{t(...stageWords[one.stage])}</span></td>
                  <td role="cell" data-l={t("القيمة", "Value")}><bdi>{money(one.totalMinor, lang)}</bdi></td>
                  <td role="cell" data-l={t("تاريخ الطلب", "Order date")}>{day(one.placedAt, lang)}</td>
                  <td role="cell" data-l={t("الإجراءات", "Actions")}><button type="button" id={"open-" + one.id} className={shared.act} aria-haspopup="dialog"
                    aria-label={t("عرض تفاصيل الطلب ", "Show the details of order ") + one.number} onClick={() => open(one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : filtered ? (
          <div className={shared.empty}><p>{t("لا توجد طلبات مطابقة. غيّر البحث أو المنتج أو الحالة أو الفترة.", "No order matches. Change the search, the product, the status or the period.")}</p>
            <button type="button" className={drawer.clear} onClick={() => { clear({ stage: "" }); top.current?.focus(); }}>{t("عرض كل الطلبات", "Show all orders")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد طلبات بعد. يظهر الطلب هنا عندما يقبل التاجر عرض سعرك.", "No orders yet. An order appears here when a trader accepts your quote.")}</p>}
      </section>

      <Pager lang={lang} page={page} size={size} total={total} shown={orders.length} chosen={chosen.size} to={n => href(address, { page: n, order: "" })} go={go} />

      <div className={shared.messageBox} role="status">
        {(message.length > 0 || lost && !waiting) && (
          <div className={shared.message}>
            <ul>{(message.length ? message : [t("لم نجد هذا الطلب في متجرك.", "We could not find this order in your store.")]).map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { if (message.length) setMessage([]); else close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {shown && <Details key={shown.id} lang={lang} order={shown} notes={notes} documents={documents} close={close} />}
    </div>
  );
}

/** S011, to read. */
function Details({ lang, order, notes, documents, close }: { lang: Locale; order: WholesaleOrder; notes: string | null; documents: OrderDocuments; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), closing = useRef(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useLayoutEffect(() => {
    box.current!.showModal();
    title.current!.focus({ preventScroll: true });
    // The second press of a double click must not reach what has just come under the pointer.
    changed();
  }, []);

  function leave() {
    if (closing.current) return;
    closing.current = true;
    box.current?.close();
    // The second press must not open the row below.
    changed();
    close();
  }

  return (
    <dialog ref={box} className={drawer.drawer} aria-labelledby="order-title" data-revision={order.revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet}>
        <header className={drawer.head}>
          <div><h2 id="order-title" ref={title} tabIndex={-1}>{t("تفاصيل الطلب", "Order details")}</h2><p><bdi>{order.number}</bdi></p></div>
          <span className={shared.pill + " " + tones[order.stage]}>{t(...stageWords[order.stage])}</span>
          <button type="button" className={drawer.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="order-title">
          <section className={drawer.card}><p className={drawer.small}>{t("التاجر", "Trader")}</p><p className={drawer.trader}><bdi>{order.partner.name[lang]}</bdi></p></section>
          <h3>{t("تفاصيل الطلب", "Order details")}</h3>
          <dl className={drawer.facts}>
            <div><dt>{t("القيمة", "Value")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
            <div><dt>{t("تاريخ الطلب", "Order date")}</dt><dd>{day(order.placedAt, lang)}</dd></div>
            {order.deliveryAddress && <div className={drawer.wide}><dt>{t("عنوان الشحن", "Delivery address")}</dt><dd><bdi>{order.deliveryAddress}</bdi></dd></div>}
            {notes && <div className={drawer.wide}><dt>{t("ملاحظات التاجر", "The trader's notes")}</dt><dd><bdi>{notes}</bdi></dd></div>}
            {order.declineReason && <div className={drawer.wide}><dt>{t("سبب الرفض", "Reason for rejecting")}</dt><dd><bdi>{order.declineReason}</bdi></dd></div>}
          </dl>
          <h3>{t("المنتجات", "Products")} (<bdi>{order.lines.length}</bdi>)</h3>
          <ul className={drawer.lines}>
            {order.lines.map(line => {
              const option = lang === "ar" ? line.optionAr : line.optionEn;
              return (
                <li key={line.line}>
                  <div>
                    {option && <span className={drawer.tag}>{option}</span>}
                    <p><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi></p>
                    <div className={drawer.price}><span className={drawer.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity.toLocaleString("en-US")}</bdi></span>
                      <span><small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small><b><bdi>{money(line.amountMinor, lang)}</bdi></b></span></div>
                  </div>
                </li>
              );
            })}
          </ul>
          <h3>{t("ملخص الطلب", "Order summary")}</h3>
          <dl className={drawer.sum}>
            <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countPieces(pieces(order), lang)})</dt><dd><bdi>{money(order.itemsMinor, lang)}</bdi></dd></div>
            {order.discountMinor > 0 && <div className={drawer.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi>-{money(order.discountMinor, lang)}</bdi></dd></div>}
            <div className={order.shippingMinor ? undefined : drawer.good}><dt>{t("الشحن", "Shipping")}</dt><dd>{order.shippingMinor ? <bdi>{money(order.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
            <div className={drawer.total}><dt>{t("الإجمالي", "Total")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
          </dl>
          <SupplierOrderDocuments lang={lang} documents={documents} />
          <SupplierOrderTimeline lang={lang} order={order} />
        </div>
      </div>
    </dialog>
  );
}
