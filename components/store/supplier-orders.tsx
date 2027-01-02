"use client";
import { CalendarDays, ChevronDown, CircleCheck, Download, Eye, Package, PackageCheck, Search, Store, Timer, Truck, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { countPieces, day, money } from "../../lib/supplier-format";
import { ordersAddress, pieces, readOrders, stages, stageWords, type OrderAddress, type OrderPage, type Stage, type WholesaleOrder } from "../../lib/supplier-orders";
import { Choice } from "../choice";
import { changed, openQuestion } from "./question";
import { stepsOf, takeStep, refusalWords, type Attempt, type Refusal, type Step } from "../../lib/supplier-order-actions";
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
const traderInitials = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;

/** The supplier's orders, S010, and the details of one of them beside the list, S011. */
export function SupplierOrders({ lang, store, storeName, address, list, figures, order, notes, documents, accountId, canExport, canAccept, canShip }: {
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
  accountId: string;
  canExport: boolean;
  canAccept: boolean;
  canShip: boolean;
}) {
  const [message, setMessage] = useState<string[]>([]);
  const [lateNotice, setLateNotice] = useState<{ scope: string; text: string } | null>(null);
  const [saved, setSaved] = useState<{ scope: string; order: WholesaleOrder } | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportRequest = useRef<AbortController | null>(null);
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const pushed = useRef(false), opener = useRef(""), refreshAfterClose = useRef(false);
  const top = useRef<HTMLHeadingElement>(null);
  const mobileStatus = useRef<HTMLDivElement>(null), desktopStatus = useRef<HTMLDivElement>(null);
  const statusDescription = useId();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { orders, total, page, size, counts } = list;
  const href = (now: OrderAddress, change: Partial<OrderAddress>) => ordersAddress(store, now, change);
  const { router, waiting, chosen, words, clear, panel, go, type } = useList({ lang, address, list, page, rows: orders.map(({ id }) => id).join(), href, read: readOrders, say: setMessage, typed });
  const scope = accountId + ":" + store;
  const late = lateNotice?.scope === scope ? lateNotice.text : "";
  const recent = saved?.scope === scope ? saved.order : null;
  const wanted = address.order === shut ? "" : address.order;
  const shown = order?.id === wanted
    ? recent?.id === order.id && BigInt(recent.revision) > BigInt(order.revision) ? recent : order
    : null;
  const lost = !!wanted && !shown;

  useEffect(() => {
    setExporting(false);
    setLateNotice(null);
    return () => {
      exportRequest.current?.abort();
      exportRequest.current = null;
    };
  }, [store, accountId, canExport]);

  useEffect(() => {
    if (!address.order && refreshAfterClose.current) {
      refreshAfterClose.current = false;
      router.refresh();
    }
  }, [address.order, router]);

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

  useEffect(() => {
    const mobile = mobileStatus.current!, desktop = desktopStatus.current!;
    const wide = matchMedia("(min-width: 1100px)");
    let owner: HTMLElement | null = null;
    const remember = (event: FocusEvent) => {
      const target = event.target as Node;
      owner = mobile.contains(target) ? mobile : desktop.contains(target) ? desktop : null;
    };
    const forget = (event: FocusEvent) => {
      // A breakpoint can blur the hidden control before the media listener runs.
      if (!event.relatedTarget && owner?.getClientRects().length) owner = null;
    };
    const handOff = () => {
      if (owner !== (wide.matches ? mobile : desktop)) return;
      const target = wide.matches
        ? desktop.querySelector<HTMLInputElement>("input:checked")
        : mobile.querySelector<HTMLElement>("button, select:not([hidden])");
      target?.focus();
    };
    document.addEventListener("focusin", remember);
    document.addEventListener("focusout", forget);
    wide.addEventListener("change", handOff);
    return () => {
      document.removeEventListener("focusin", remember);
      document.removeEventListener("focusout", forget);
      wide.removeEventListener("change", handOff);
    };
  }, []);

  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ order: id, page: String(page) }, false, () => { pushed.current = true; });
  }
  function updated(next: WholesaleOrder) {
    setSaved({ scope, order: next });
    refreshAfterClose.current = true;
    router.refresh();
  }
  function close() {
    setShut(wanted);
    (document.getElementById("open-" + (opener.current || wanted)) ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ order: "", page: String(page) }, true);
  }

  const all = stages.reduce((total, stage) => total + (counts[stage] ?? 0), 0);
  const statusFilters = [
    { stage: "", label: t("الكل", "All"), count: all },
    ...stages.map(stage => ({ stage, label: t(...stageWords[stage]), count: counts[stage] ?? 0 })),
  ];
  const statusLabel = t("حالة الطلب", "Order status");
  const filtered = !!(address.search || address.product || address.stage || address.from || address.to);
  // Half a typed year is no day yet, and is not judged.
  const reversed = words.from > "2" && words.to > "2" && words.to < words.from;
  const enteredFilters = readOrders(new URLSearchParams(words));
  const filtersPending = waiting || reversed || typed.some(name => enteredFilters[name] !== address[name]);

  async function downloadOrders() {
    if (exportRequest.current) {
      exportRequest.current.abort();
      exportRequest.current = null;
      setExporting(false);
      setMessage([t("أُلغي تصدير الطلبات.", "Order export cancelled.")]);
      return;
    }
    if (filtersPending) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setExporting(true);
    setMessage([]);
    const { search, product, stage, from, to } = address;
    const filters = Object.fromEntries(Object.entries({ search, product, stage, from, to }).filter(([, value]) => value));
    const failure = t("تعذّر تصدير الطلبات. حاول مرة أخرى.", "We could not export orders. Try again.");
    try {
      const response = await fetch(`/api/supplier/orders/${encodeURIComponent(store)}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-souqak-account": accountId },
        body: JSON.stringify({ ...filters, lang }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setMessage([t("لم يعد تصدير الطلبات متاحًا لحسابك.", "Order export is no longer available for your account.")]);
        return;
      }
      if (response.status === 422) {
        setMessage([t("هناك طلبات كثيرة للتصدير. ضيّق نطاق التصفية وحاول مرة أخرى.", "Too many orders to export. Narrow your filters and try again.")]);
        return;
      }
      if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv")) throw Error("export");
      const file = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "supplier-orders.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      if (!controller.signal.aborted) setMessage([failure]);
    } finally {
      if (exportRequest.current === controller) {
        exportRequest.current = null;
        setExporting(false);
      }
    }
  }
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
      <div className={shared.head + " " + css.pageHead}>
        <div>
          <h1 ref={top} className={css.title} tabIndex={-1}>{t("الطلبات", "Orders")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("الطلبات القادمة من التجار وحالة كل منها", "The orders from traders and how each one stands")}</p>
        </div>
        {canExport && <div className={shared.add + " " + css.exportAction}>
          <button type="button" className={css.exportButton} disabled={!exporting && filtersPending} onClick={() => void downloadOrders()}>
            {exporting ? <X size={18} aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
            {exporting ? t("إلغاء التصدير", "Cancel export") : t("تصدير الطلبات", "Export orders")}
          </button>
        </div>}
      </div>

      <ul className={drawer.figures + " " + css.figures}>
        {figureIcons.map(([stage, Icon]) => (
          <li key={stage} data-stage={stage}><span className={drawer.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><span>{t(...stageWords[stage])}</span><b><bdi>{(figures[stage] ?? 0).toLocaleString("en-US")}</bdi></b></span></li>
        ))}
      </ul>

      <form className={shared.filters + " " + css.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row + " " + css.row}>
          {find("search", t("ابحث برقم الطلب أو اسم التاجر", "Search by order number or trader"), Search)}
          {find("product", t("ابحث باسم المنتج", "Search by product name"), Package)}
          <div className={css.mobileStatus} ref={mobileStatus}>
            <span id={statusDescription} hidden>{statusFilters.find(({ stage }) => stage === chosen.stage)?.label}</span>
            <Choice className={css.statusTrigger} aria-label={statusLabel} aria-describedby={statusDescription}
              value={chosen.stage} onChange={event => go({ stage: event.target.value })}>
              {statusFilters.map(({ stage, label, count }) => <option key={stage} value={stage}>{label} ({count.toLocaleString("en-US")})</option>)}
            </Choice>
          </div>
          {date("from", t("من يوم:", "From:"))}
          {date("to", t("إلى يوم:", "To:"))}
        </div>
        {reversed && <p id="period-error" className={css.error} role="alert">{t("اليوم الأخير قبل اليوم الأول، لذلك لم نستخدمه. اختر يومًا بعده.", "The last day is before the first day, so it is not used. Choose a later day.")}</p>}
      </form>

      <section ref={panel} className={shared.panel + " " + css.panel + (waiting ? " " + shared.waiting : "")} aria-label={t("قائمة الطلبات", "Order list")} aria-busy={waiting}>
        <div ref={desktopStatus} className={css.statusTabs} role="radiogroup" aria-label={statusLabel}>
          {statusFilters.map(({ stage, label, count }) => (
            <label key={stage}>
              <input type="radio" name="order-stage" value={stage} checked={chosen.stage === stage} onChange={() => go({ stage })} />
              <span>{label} <bdi>{count.toLocaleString("en-US")}</bdi></span>
            </label>
          ))}
        </div>
        {orders.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("الطلبات", "Orders")}>
            <thead role="rowgroup"><tr role="row">
              {[t("رقم الطلب", "Order number"), t("التاجر", "Trader"), t("القيمة", "Value"), t("الحالة", "Status"), t("المنتجات", "Products"), t("الكمية المطلوبة", "Quantity"), t("تاريخ الطلب", "Order date"), t("الإجراءات", "Actions")]
                .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {orders.map(one => (
                <tr role="row" key={one.id}>
                  <td role="cell" data-l={t("رقم الطلب", "Order number")}><b><bdi>{one.number}</bdi></b></td>
                  <td role="cell" data-l={t("التاجر", "Trader")}><span className={css.traderCell}><span className={css.traderIcon}><Store size={16} strokeWidth={1.5} aria-hidden="true" /></span><bdi>{one.partner.name[lang]}</bdi></span></td>
                  <td role="cell" className={css.value} data-l={t("القيمة", "Value")}><bdi>{money(one.totalMinor, lang)}</bdi></td>
                  <td role="cell" data-l={t("الحالة", "Status")}><span className={shared.pill + " " + tones[one.stage] + " " + css.stage}>{t(...stageWords[one.stage])}</span></td>
                  <td role="cell" data-l={t("المنتجات", "Products")}>{countProducts(one.lines.length, lang)}</td>
                  <td role="cell" data-l={t("الكمية المطلوبة", "Quantity")}>{countPieces(pieces(one), lang)}</td>
                  <td role="cell" data-l={t("تاريخ الطلب", "Order date")}>{day(one.placedAt, lang)}</td>
                  <td role="cell" data-l={t("الإجراءات", "Actions")}><button type="button" id={"open-" + one.id} className={shared.act + " " + css.open} aria-haspopup="dialog"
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

      <div className={css.pager}>
        <Pager lang={lang} page={page} size={size} total={total} shown={orders.length} chosen={chosen.size} to={n => href(address, { page: n, order: "" })} go={go} />
      </div>

      <div className={shared.messageBox} role="status">
        {(message.length > 0 || late || lost && !waiting) && (
          <div className={shared.message}>
            <ul>{(message.length ? message : late ? [late] : [t("لم نجد هذا الطلب في متجرك.", "We could not find this order in your store.")]).map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { if (message.length) setMessage([]); else if (late) setLateNotice(null); else close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {shown && <Details key={scope + ":" + shown.id} lang={lang} order={shown} notes={notes} documents={documents}
        accountId={accountId} store={store} canAccept={canAccept} canShip={canShip} close={close} updated={updated}
        missed={text => setLateNotice({ scope, text })} />}
    </div>
  );
}

const stepWords: Record<Step, readonly [string, string]> = {
  accept: ["قبول الطلب", "Accept the order"], pack: ["جاهز للشحن", "Ready to ship"], ship: ["تم الشحن", "Shipped"], decline: ["رفض الطلب", "Reject order"],
};

/** S011, the order and the actions the supplier can take on it. */
function Details({ lang, order, notes, documents, accountId, store, canAccept, canShip, close, updated, missed }: {
  lang: Locale; order: WholesaleOrder; notes: string | null; documents: OrderDocuments;
  accountId: string; store: string; canAccept: boolean; canShip: boolean;
  close: () => void; updated: (next: WholesaleOrder) => void; missed: (message: string) => void;
}) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), closing = useRef(false);
  const ask = useRef<HTMLDialogElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const statusButton = useRef<HTMLButtonElement>(null), rejectButton = useRef<HTMLButtonElement>(null);
  const offered = useRef(order.revision), busy = useRef(false);
  const [menu, setMenu] = useState(false);
  const [reason, setReason] = useState("");
  const [empty, setEmpty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [notice, setNotice] = useState<{ refusal: Refusal } | { saved: true } | null>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const traderName = order.partner.name[lang];
  const traderInitial = traderInitials?.segment(traderName.trim())[Symbol.iterator]().next().value?.segment;

  useLayoutEffect(() => {
    closing.current = false;
    box.current!.showModal();
    title.current!.focus({ preventScroll: true });
    // The second press of a double click must not reach what has just come under the pointer.
    changed();
    return () => { closing.current = true; };
  }, []);

  const actions = stepsOf(order, { accept: canAccept, ship: canShip });
  const moves = actions.filter(step => step !== "decline"), canReject = actions.includes("decline");
  const refusal = notice && "refusal" in notice ? notice.refusal : null;
  const blocked = sending || !!retry || (refusal !== null && ["denied", "signed_out", "other_account", "missing", "changed"].includes(refusal));
  const rejectBlocked = sending || !retry && (blocked || !canReject || refusal === "stale" || refusal === "state");

  function closeMenu() {
    setMenu(false);
    changed();
    statusButton.current?.focus();
  }

  function closeQuestion() {
    setConfirming(false);
    (rejectButton.current ?? title.current)?.focus({ preventScroll: true });
  }

  async function move(action: Step, why?: string) {
    if (busy.current || !retry && (blocked || !actions.includes(action))) return;
    busy.current = true;
    setMenu(false);
    setSending(true);
    setNotice(null);
    const attempt = retry ?? { action, key: crypto.randomUUID(), revision: offered.current, ...(why !== undefined && { reason: why }) };
    const answer = await takeStep(accountId, store, order, attempt, lang, () => !closing.current);
    if (answer.order) updated(answer.order);
    if (answer.late) missed(answer.late);
    if (closing.current) return;
    busy.current = false;
    setSending(false);
    setRetry(answer.refusal === "unconfirmed" ? attempt : null);
    setNotice(answer.refusal ? { refusal: answer.refusal } : { saved: true });
    if (!answer.refusal) {
      ask.current?.close();
      setReason("");
    }
    changed();
    if (!ask.current?.open) title.current?.focus({ preventScroll: true });
  }

  function reject() {
    const why = reason.trim();
    if (!why) { setEmpty(true); field.current?.focus(); return; }
    void move("decline", why);
  }

  const noticeView = notice && (
    <p className={css.actionNotice} role={"refusal" in notice ? "alert" : "status"}>
      {"refusal" in notice ? refusalWords(notice.refusal, lang) : t("حُفظ تغيير الطلب.", "Order change saved.")}
    </p>
  );

  function leave() {
    if (closing.current) return;
    closing.current = true;
    box.current?.close();
    // The second press must not open the row below.
    changed();
    close();
  }

  return (
    <dialog ref={box} className={drawer.drawer + " " + css.details} aria-labelledby="order-title" data-revision={order.revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (menu) closeMenu(); else leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet}>
        <header className={drawer.head + " " + css.detailsHead}>
          <div><h2 id="order-title" ref={title} tabIndex={-1}>{t("تفاصيل الطلب", "Order details")}</h2><p><bdi>{order.number}</bdi></p></div>
          <span className={shared.pill + " " + tones[order.stage] + " " + css.detailStatus} data-stage={order.stage}>{t(...stageWords[order.stage])}</span>
          <button type="button" className={drawer.x + " " + css.close} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="order-title">
          <section className={drawer.card + " " + css.traderCard}>
            <span className={css.traderAvatar} aria-hidden="true">
              {traderInitial ? <bdi>{traderInitial}</bdi> : <Store size={20} strokeWidth={1.5} />}
            </span>
            <p className={drawer.trader}><bdi>{traderName}</bdi></p>
            <p className={drawer.small}>{t("التاجر", "Trader")}</p>
          </section>
          <h3>{t("تفاصيل الطلب", "Order details")}</h3>
          <dl className={drawer.facts + " " + css.orderFacts}>
            <div><dt>{t("القيمة", "Value")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
            <div><dt>{t("تاريخ الطلب", "Order date")}</dt><dd>{day(order.placedAt, lang)}</dd></div>
            {order.deliveryAddress && <div className={drawer.wide}><dt>{t("عنوان الشحن", "Delivery address")}</dt><dd><bdi>{order.deliveryAddress}</bdi></dd></div>}
            {notes && <div className={drawer.wide}><dt>{t("ملاحظات التاجر", "The trader's notes")}</dt><dd><bdi>{notes}</bdi></dd></div>}
            {order.declineReason && <div className={drawer.wide}><dt>{t("سبب الرفض", "Reason for rejecting")}</dt><dd><bdi>{order.declineReason}</bdi></dd></div>}
          </dl>
          <h3 className={css.orderSectionTitle}>{t("المنتجات", "Products")} (<bdi>{order.lines.length}</bdi>)</h3>
          <ul className={drawer.lines + " " + css.orderLines}>
            {order.lines.map(line => {
              const option = lang === "ar" ? line.optionAr : line.optionEn;
              return (
                <li key={line.line}>
                  <span className={css.productIcon} aria-hidden="true"><Package size={28} strokeWidth={1.5} /></span>
                  <div>
                    {option && <span className={drawer.tag}><bdi>{option}</bdi></span>}
                    <p><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi></p>
                    <div className={drawer.price}><span className={drawer.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity.toLocaleString("en-US")}</bdi></span>
                      <span><small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small><b><bdi>{money(line.amountMinor, lang)}</bdi></b></span></div>
                  </div>
                </li>
              );
            })}
          </ul>
          <h3 className={css.orderSectionTitle}>{t("ملخص الطلب", "Order summary")}</h3>
          <dl className={drawer.sum + " " + css.orderSum}>
            <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countPieces(pieces(order), lang)})</dt><dd><bdi>{money(order.itemsMinor, lang)}</bdi></dd></div>
            {order.discountMinor > 0 && <div className={drawer.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi>-{money(order.discountMinor, lang)}</bdi></dd></div>}
            <div className={order.shippingMinor ? css.orderShipping : css.orderShipping + " " + drawer.good}><dt>{t("الشحن", "Shipping")}</dt><dd>{order.shippingMinor ? <bdi>{money(order.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
            <div className={drawer.total}><dt>{t("الإجمالي", "Total")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
          </dl>
          <SupplierOrderDocuments lang={lang} documents={documents} />
          <SupplierOrderTimeline lang={lang} order={order} />
        </div>
        {(actions.length > 0 || notice) && <footer className={drawer.foot + " " + css.actionFooter}>
          {!confirming && noticeView}
          {!confirming && retry && <button type="button" className={css.changeOrder} onClick={() => void move(retry.action)}>{t("إعادة المحاولة", "Retry change")}</button>}
          {(moves.includes("ship") || moves.includes("pack")) && <p className={drawer.small}>
            {t("الشحن تجريبي.", "Shipping is simulated.")}
          </p>}
          {actions.length > 0 && <div className={css.orderActions}>
            {moves.length > 0 && <div className={css.statusActions}>
              <button ref={statusButton} type="button" className={css.changeOrder} aria-expanded={menu} aria-controls="order-steps"
                aria-disabled={!!blocked} onClick={() => {
                  if (blocked || busy.current) return;
                  if (menu) return closeMenu();
                  offered.current = order.revision;
                  setMenu(true);
                  changed();
                }}>
                {t("تغيير الحالة", "Change status")} <ChevronDown size={18} aria-hidden="true" />
              </button>
              <ul id="order-steps" className={css.orderSteps} hidden={!menu}>
                {moves.map(step => <li key={step}><button type="button" onClick={() => void move(step)}>{t(...stepWords[step])}</button></li>)}
              </ul>
            </div>}
            {canReject && <button ref={rejectButton} type="button" className={css.rejectOrder} aria-disabled={!!blocked} onClick={() => {
              if (blocked || busy.current) return;
              offered.current = order.revision;
              setMenu(false);
              setNotice(null);
              setEmpty(false);
              setConfirming(true);
              openQuestion(ask.current!);
            }}><X size={18} aria-hidden="true" />{t(...stepWords.decline)}</button>}
          </div>}
        </footer>}
      </div>
      <dialog ref={ask} className={shared.ask + " " + css.rejectQuestion} aria-labelledby="reject-order-title" aria-describedby="reject-order-text"
        onCancel={event => { event.stopPropagation(); if (busy.current) event.preventDefault(); }}
        onClose={event => { event.stopPropagation(); closeQuestion(); }}>
        <h2 id="reject-order-title">{t("رفض الطلب؟", "Reject this order?")}</h2>
        <p id="reject-order-text">{t("لا يمكن التراجع عن الرفض. يرى التاجر السبب الذي تكتبه.", "Rejection is permanent. The trader sees the reason you write.")}</p>
        <label htmlFor="reject-order-reason">{t("سبب الرفض", "Reason for rejecting")}</label>
        <textarea id="reject-order-reason" ref={field} rows={3} maxLength={500} value={reason} readOnly={sending || !!retry}
          aria-invalid={empty || undefined} aria-describedby={empty ? "reject-order-error" : undefined}
          onChange={event => { setReason(event.target.value); setEmpty(false); }} />
        {empty && <p id="reject-order-error" role="alert">{t("اكتب سبب الرفض.", "Enter a reason for rejecting the order.")}</p>}
        {confirming && noticeView}
        <button type="button" className={shared.askYes} aria-disabled={rejectBlocked}
          onClick={() => { if (!rejectBlocked) { if (retry) void move(retry.action); else reject(); } }}>
          {sending ? t("جارٍ الحفظ…", "Saving…") : retry ? t("إعادة المحاولة", "Retry change") : t(...stepWords.decline)}
        </button>
        <button type="button" className={shared.askNo} data-safe aria-disabled={sending} onClick={() => { if (!busy.current) ask.current?.close(); }}>
          {t("لا، احتفظ بالطلب", "No, keep the order")}
        </button>
      </dialog>
    </dialog>
  );
}
