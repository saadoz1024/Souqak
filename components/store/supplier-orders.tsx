"use client";
import { ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Download, Eye, ImageOff, PackageCheck, Search, Timer, Truck, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useOptimistic, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { pageNumbers } from "../../lib/search-results";
import { countPieces, day, exportOrders, fileStage, listAddress, money, moveOrder, pageSizes, pieces, readAddress, readOrder, refusalWords, stages, stageWords, stepsOf,
  type Attempt, type OrderAddress, type OrderPage, type Refusal, type Rights, type Stage, type Step, type WholesaleOrder } from "../../lib/supplier-orders";
import { changed, moved, openQuestion } from "./question";
import { SupplierNotice } from "./supplier-frame";
import shared from "./products.module.css";
import css from "./supplier-orders.module.css";

const tones: Record<Stage, string> = {
  new: shared.off!, being_prepared: css.care!, ready_to_ship: css.care!, shipped: css.care!, completed: shared.on!, cancelled: shared.off!,
};
const figureIcons = [["being_prepared", Timer], ["ready_to_ship", PackageCheck], ["shipped", Truck], ["completed", CircleCheck]] as const;
const newer = (a: WholesaleOrder, b: WholesaleOrder | null | undefined) => b && BigInt(b.revision) > BigInt(a.revision) ? b : a;
/** Next opens the browser's own error page when a list cannot be fetched, so the way there is tried first. */
const reachable = () => fetch("/design/logo.svg", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(8000) }).then(({ ok }) => ok, () => false);

/** The supplier's orders, S010, and the details of one of them beside the list, S011. */
export function SupplierOrders({ lang, owner, store, storeName, address, list, figures, order, notes, rights }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: { ar: string; en: string };
  address: OrderAddress;
  list: OrderPage;
  /** Of the whole store, whatever is searched. */
  figures: OrderPage["counts"];
  /** The open order as the server read it, null while none is open or when it is not this store's. */
  order: WholesaleOrder | null;
  notes: string | null;
  rights: Rights;
}) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [chosen, choose] = useOptimistic(address);
  const [words, setWords] = useState(address.search);
  const [message, setMessage] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [other, setOther] = useState(false);
  // Orders as the server answered after a step. The newest revision is shown until the list has caught up.
  const [fresh, setFresh] = useState<Readonly<Record<string, WholesaleOrder>>>({});
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const sent = useRef(address.search), timer = useRef<ReturnType<typeof setTimeout>>(undefined), turn = useRef(0);
  const taking = useRef(false), pushed = useRef(false), dirty = useRef(false);
  const top = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLElement>(null), opener = useRef("");
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { total, page, size } = list;
  const orders = list.orders.map(one => newer(one, fresh[one.id]));
  const rows = orders.map(({ id }) => id).join(), drawn = useRef(rows);
  const pages = Math.max(1, Math.ceil(total / size));
  const wanted = chosen.order === shut ? "" : chosen.order;
  const known = order?.id === wanted ? order : orders.find(({ id }) => id === wanted);
  const shown = wanted && known ? newer(known, fresh[wanted]) : null;
  const lost = !!address.order && address.order === wanted && !shown;

  useEffect(() => {
    if (address.search === sent.current) return;
    sent.current = address.search;
    setWords(address.search);
  }, [address.search]);
  useEffect(() => {
    // Back, Forward or leaving the page wins over a choice that is still on its way.
    const stop = () => { clearTimeout(timer.current); turn.current++; };
    const back = () => { stop(); sent.current = readAddress(new URLSearchParams(location.search)).search; setWords(sent.current); };
    addEventListener("popstate", back);
    return () => { removeEventListener("popstate", back); stop(); };
  }, []);
  // The last page may be gone, and the server showed the one before.
  useEffect(() => {
    if (!waiting && address.page !== String(page)) router.replace(listAddress(store, address, { page: String(page) }), { scroll: false });
  }, [list, waiting]);
  // Another row may lie under the pointer now: the second press of a double click must not open that one.
  useLayoutEffect(() => {
    if (drawn.current !== rows) moved(panel.current);
    drawn.current = rows;
  }, [rows]);
  useEffect(() => {
    if (address.order) return;
    setShut("");
    pushed.current = false;
    // The list that Back brings may be older than the last step.
    if (dirty.current) { dirty.current = false; router.refresh(); }
  }, [address.order]);

  const noConnection = t("تعذّر الوصول إلى سوقك. تحقق من اتصالك ثم حاول مرة أخرى.", "Souqak cannot be reached. Check your connection, then try again.");
  function go(change: Partial<OrderAddress>, replace = false, then?: () => void) {
    clearTimeout(timer.current);
    const next = { ...chosen, search: words.trim(), page: "1", ...change }, mine = ++turn.current;
    start(async () => {
      choose(next);
      const way = await reachable();
      if (mine !== turn.current) return;
      if (!way) return setMessage([noConnection]);
      setMessage([]);
      sent.current = next.search;
      then?.();
      // After an await React needs to be told again that this belongs to the transition.
      start(() => router[replace ? "replace" : "push"](listAddress(store, next, { page: next.page }), { scroll: false }));
    });
  }
  const toPage = (n: number) => ({
    href: listAddress(store, address, { page: String(n), order: "" }), scroll: false,
    onNavigate: (event: { preventDefault: () => void }) => { event.preventDefault(); go({ page: String(n) }); },
  });
  function type(value: string) {
    setWords(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ search: value.trim() }, true), 400);
  }
  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ order: id, page: String(page) }, false, () => { pushed.current = true; });
  }
  function close() {
    setShut(wanted);
    const back = document.getElementById("open-" + (opener.current || wanted));
    (back ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ order: "", page: String(page) }, true);
  }
  function took(next: WholesaleOrder) {
    setFresh(now => ({ ...now, [next.id]: newer(next, now[next.id]) }));
    dirty.current = true;
    start(() => router.refresh());
  }

  async function take() {
    if (taking.current) return;
    taking.current = true;
    setExporting(true);
    setMessage([]);
    const { search, stage } = address, file = await exportOrders(owner, store, lang, { search, stage });
    taking.current = false;
    setExporting(false);
    if (file === "other_account") return setOther(true);
    if (typeof file === "string") return setMessage([refusalWords(file, lang)]);
    const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMessage([t(`عدد الطلبات في الملف: ${file.rows}`, `Orders in the file: ${file.rows}`),
      ...(stage && !fileStage(stage) ? [t("الملف لا يفرّق بين هذه الحالات، فهو يشمل كل الحالات.", "The file cannot be limited to this status, so it holds every status.")] : []),
      ...(file.limited ? [t("الملف ممتلئ، والطلبات الأقدم ليست فيه.", "The file is full. The oldest orders are not in it.")] : [])]);
  }

  if (other) return <SupplierNotice lang={lang} kind="other" title={{ ar: "الطلبات", en: "Orders" }} />;
  const filtered = !!(address.search || address.stage);
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} tabIndex={-1}>{t("الطلبات", "Orders")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("إدارة الطلبات القادمة من التجار ومتابعة حالتها", "Manage the orders from traders and follow how they stand")}</p>
        </div>
        {rights.export && <button type="button" className={css.export} aria-disabled={exporting || undefined} onClick={() => void take()}>
          <Download size={16} strokeWidth={1.5} aria-hidden="true" /><span>{exporting ? t("جارٍ التصدير…", "Exporting…") : t("تصدير", "Export")}</span></button>}
      </div>

      <ul className={css.figures}>
        {figureIcons.map(([stage, Icon]) => (
          <li key={stage} data-stage={stage}><span className={css.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><span>{t(...stageWords[stage])}</span><b><bdi>{(figures[stage] ?? 0).toLocaleString("en-US")}</bdi></b></span></li>
        ))}
      </ul>

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={t("ابحث برقم الطلب أو اسم التاجر", "Search by order number or trader")} placeholder={t("ابحث برقم الطلب أو اسم التاجر", "Search by order number or trader")} /></label>
          <label className={shared.pick + " " + css.stage}><span>{t("الحالة:", "Status:")}</span>
            <select value={chosen.stage} onChange={event => go({ stage: event.target.value })}>
              <option value="">{t("الكل", "All")}</option>
              {stages.map(stage => <option key={stage} value={stage}>{t(...stageWords[stage])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        </div>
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
          <div className={shared.empty}><p>{t("لا توجد طلبات مطابقة. غيّر البحث أو الحالة.", "No order matches. Change the search or the status.")}</p>
            <button type="button" className={css.clear} onClick={() => { setWords(""); go({ search: "", stage: "" }); top.current?.focus(); }}>{t("عرض كل الطلبات", "Show all orders")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد طلبات بعد. يظهر الطلب هنا عندما يقبل التاجر عرض سعرك.", "No orders yet. An order appears here when a trader accepts your quote.")}</p>}
      </section>

      <div className={shared.pager}>
        <p role="status">{total ? t(`عرض ${(page - 1) * size + 1} إلى ${(page - 1) * size + orders.length} من ${total} نتيجة`,
          `Showing ${(page - 1) * size + 1} to ${(page - 1) * size + orders.length} of ${total} results`) : t("0 نتيجة", "0 results")}</p>
        {pages > 1 && (
          <nav aria-label={t("الصفحات", "Pages")}>
            <PageStep to={page - 1} pages={pages} link={toPage}>{lang === "ar" ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronLeft size={16} aria-hidden="true" />}<span>{t("السابق", "Previous")}</span></PageStep>
            {pageNumbers(page, pages).map((n, i) => !n ? <span key={"dots" + i} aria-hidden="true">....</span>
              : <Link key={n} className={shared.num} {...toPage(n)} aria-current={n === page ? "page" : undefined} aria-label={t("صفحة ", "Page ") + n}>{n}</Link>)}
            <PageStep to={page + 1} pages={pages} link={toPage}><span>{t("التالي", "Next")}</span>{lang === "ar" ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}</PageStep>
          </nav>
        )}
        <div className={shared.size}><span id="size-label">{t("عرض", "Show")}</span>
          <span className={shared.pick}><select aria-labelledby="size-label" value={chosen.size} onChange={event => go({ size: event.target.value })}>
            {pageSizes.map(n => <option key={n}>{n}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span></div>
      </div>

      <div className={shared.messageBox} role="status">
        {(message.length > 0 || lost) && (
          <div className={shared.message}>
            <ul>{(message.length ? message : [refusalWords("missing", lang)]).map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { if (message.length) setMessage([]); else close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      <Details key={shown?.id ?? "none"} lang={lang} owner={owner} store={store} order={shown} notes={order?.id === shown?.id ? notes : null} rights={rights}
        here={listAddress(store, address, { page: address.page })} close={close} took={took} other={() => { setOther(true); dispatchEvent(new Event("focus")); }} />
    </div>
  );
}

function PageStep({ to, pages, link, children }: { to: number; pages: number; link: (page: number) => React.ComponentProps<typeof Link>; children: React.ReactNode }) {
  return to < 1 || to > pages ? <a className={shared.step} role="link" aria-disabled="true">{children}</a> : <Link className={shared.step} {...link(to)}>{children}</Link>;
}

/** S011. A new one for each order, so that nothing of the last one stays. */
function Details({ lang, owner, store, order, notes, rights, here, close, took, other }: {
  lang: Locale; owner: string; store: string; order: WholesaleOrder | null; notes: string | null; rights: Rights;
  here: string; close: () => void; took: (order: WholesaleOrder) => void; other: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [sending, setSending] = useState<Step | null>(null);
  const [said, setSaid] = useState<{ text: string; refusal?: Refusal } | null>(null);
  const [reason, setReason] = useState("");
  const [short, setShort] = useState(false);
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), main = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLDialogElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const busy = useRef(false), closing = useRef(false);
  // An answer was lost: the very same request goes out again, and the server does it once.
  const again = useRef<Attempt | null>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const revision = order?.revision;

  useLayoutEffect(() => {
    if (!order) return;
    box.current!.showModal();
    title.current!.focus({ preventScroll: true });
    // The second press of a double click must not reach what has just come under the pointer.
    changed();
  }, []);
  if (!order) return null;

  const steps = stepsOf(order, rights), moves = steps.filter(step => step !== "decline"), declines = steps.includes("decline");
  const open = order.stage === "new" || order.stage === "being_prepared" || order.stage === "ready_to_ship";
  const stepWords: Record<Step, readonly [string, string]> = {
    accept: ["قبول الطلب", "Accept the order"], pack: ["جاهز للشحن", "Ready to ship"], ship: ["تم الشحن", "Shipped"], decline: ["رفض الطلب", "Reject the order"],
  };
  const done: Record<Step, readonly [string, string]> = {
    accept: ["قبلت الطلب. جهّزه الآن.", "You accepted the order. Prepare it now."], pack: ["الطلب جاهز للشحن.", "The order is ready to ship."],
    ship: ["سُجّل الطلب مشحونًا. يكتمل عندما يؤكد التاجر وصوله.", "The order is marked as shipped. It is complete when the trader confirms that it arrived."], decline: ["رفضت الطلب، ووصل السبب إلى التاجر.", "You rejected the order. The trader sees the reason."],
  };
  function leave() {
    if (closing.current) return;
    closing.current = true;
    box.current?.close();
    // The second press must not open the row below.
    changed();
    close();
  }
  function toggle(next: boolean) { setMenu(next); changed(); }

  async function move(action: Step, why?: string) {
    if (busy.current || !order) return;
    busy.current = true;
    setMenu(false);
    setSending(action);
    setSaid(null);
    const last = again.current;
    const attempt: Attempt = last && last.action === action && last.reason === why ? last
      : { action, key: crypto.randomUUID(), revision: order.revision, ...(why !== undefined && { reason: why }) };
    let answer = await moveOrder(owner, store, order.id, attempt);
    again.current = answer === "unconfirmed" ? attempt : null;
    if (answer === "other_account") return other();
    if (typeof answer === "string") {
      const refusal = answer;
      if (refusal === "stale" || refusal === "state") {
        const now = await readOrder(owner, store, order.id);
        if (now) took(now);
      }
      setSaid({ text: refusalWords(refusal, lang), refusal });
    } else {
      took(answer);
      setSaid({ text: t(...done[action]) });
      ask.current?.close();
      setReason("");
    }
    busy.current = false;
    setSending(null);
    // The buttons mean something else now.
    changed();
    (main.current ?? title.current)?.focus({ preventScroll: true });
  }
  function reject() {
    const why = reason.trim();
    if (!why) { setShort(true); field.current?.focus(); return; }
    void move("decline", why);
  }
  const alert = said && <p className={css.said} data-bad={said.refusal ? "" : undefined} role={said.refusal ? "alert" : "status"}>{said.text}
    {said.refusal === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(here) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>;

  return (
    <dialog ref={box} className={css.drawer} aria-labelledby="order-title" data-revision={revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (menu) { toggle(false); main.current?.focus(); } else leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={css.sheet}>
        <header className={css.head}>
          <div><h2 id="order-title" ref={title} tabIndex={-1}>{t("تفاصيل الطلب", "Order details")}</h2><p><bdi>{order.number}</bdi></p></div>
          <span className={shared.pill + " " + tones[order.stage]}>{t(...stageWords[order.stage])}</span>
          <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={css.body} tabIndex={0} role="group" aria-labelledby="order-title">
          <section className={css.card}><p className={css.small}>{t("التاجر", "Trader")}</p><p className={css.trader}><bdi>{order.partner.name[lang]}</bdi></p></section>

          <h3>{t("تفاصيل الطلب", "Order details")}</h3>
          <dl className={css.facts}>
            <div><dt>{t("القيمة", "Value")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
            <div><dt>{t("تاريخ الطلب", "Order date")}</dt><dd>{day(order.placedAt, lang)}</dd></div>
            {order.deliveryAddress && <div className={css.wide}><dt>{t("عنوان الشحن", "Delivery address")}</dt><dd><bdi>{order.deliveryAddress}</bdi></dd></div>}
            {notes && <div className={css.wide}><dt>{t("ملاحظات التاجر", "The trader's notes")}</dt><dd><bdi>{notes}</bdi></dd></div>}
            {order.declineReason && <div className={css.wide}><dt>{t("سبب الرفض", "Reason for rejecting")}</dt><dd><bdi>{order.declineReason}</bdi></dd></div>}
          </dl>

          <h3>{t("المنتجات", "Products")} (<bdi>{order.lines.length}</bdi>)</h3>
          <ul className={css.lines}>
            {order.lines.map(line => {
              const option = lang === "ar" ? line.optionAr : line.optionEn;
              return (
                <li key={line.line}>
                  <span className={css.picture}><ImageOff size={24} strokeWidth={1.5} aria-hidden="true" /></span>
                  <div>
                    {option && <span className={css.tag}>{option}</span>}
                    <p><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi></p>
                    <div className={css.price}><span className={css.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity.toLocaleString("en-US")}</bdi></span>
                      <span><small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small><b><bdi>{money(line.amountMinor, lang)}</bdi></b></span></div>
                  </div>
                </li>
              );
            })}
          </ul>

          <h3>{t("ملخص الطلب", "Order summary")}</h3>
          <dl className={css.sum}>
            <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countPieces(pieces(order), lang)})</dt><dd><bdi>{money(order.itemsMinor, lang)}</bdi></dd></div>
            {order.discountMinor > 0 && <div className={css.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi>-{money(order.discountMinor, lang)}</bdi></dd></div>}
            <div className={order.shippingMinor ? undefined : css.good}><dt>{t("الشحن", "Shipping")}</dt><dd>{order.shippingMinor ? <bdi>{money(order.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
            <div className={css.total}><dt>{t("الإجمالي", "Total")}</dt><dd><bdi>{money(order.totalMinor, lang)}</bdi></dd></div>
          </dl>
        </div>
        <footer className={css.foot}>
          {alert}
          {order.stage === "shipped" && !said && <p className={css.small}>{t("يكتمل الطلب عندما يؤكد التاجر وصوله.", "The order is complete when the trader confirms that it arrived.")}</p>}
          {(steps.includes("ship") || order.parcels.length > 0) && <p className={css.small}>{t("الشحن تجريبي: لا تستلم أي شركة شحن الطرود بعد.", "Shipping is a trial: no shipping company collects the parcels yet.")}</p>}
          {open && !steps.length && <p className={css.small}>{t("ليست لديك صلاحية لتغيير حالة الطلب.", "You do not have the right to change this order.")}</p>}
          {steps.length > 0 && (
            <div className={css.buttons}>
              {moves.length > 0 && <div className={css.menuBox}>
                <button ref={main} type="button" className={css.main} aria-expanded={menu} aria-controls="order-steps" aria-disabled={sending ? true : undefined} onClick={() => { if (!busy.current) toggle(!menu); }}>
                  <span>{sending && sending !== "decline" ? t("جارٍ الحفظ…", "Saving…") : t("تغيير الحالة", "Change status")}</span><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></button>
                <ul id="order-steps" className={css.steps} hidden={!menu}>
                  {moves.map(step => <li key={step}><button type="button" onClick={() => void move(step)}>{t(...stepWords[step])}</button></li>)}
                </ul>
              </div>}
              {declines && <button type="button" className={css.refuse} aria-disabled={sending ? true : undefined} onClick={() => { if (busy.current) return; setSaid(null); setMenu(false); setShort(false); openQuestion(ask.current!); }}>
                <X size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t(...stepWords.decline)}</span></button>}
            </div>
          )}
        </footer>
      </div>

      {/* The server wants a reason, and there is no way back. */}
      <dialog ref={ask} className={shared.ask + " " + css.ask} aria-labelledby="ask-title" aria-describedby="ask-text" onCancel={event => { event.stopPropagation(); if (busy.current) event.preventDefault(); }} onClose={event => event.stopPropagation()}>
        <h2 id="ask-title">{t("رفض الطلب؟", "Reject this order?")}</h2>
        <p id="ask-text">{t("لا يمكن التراجع عن الرفض. يرى التاجر السبب الذي تكتبه.", "This cannot be undone. The trader sees the reason you write.")}</p>
        <label htmlFor="why">{t("سبب الرفض", "Reason")}</label>
        <textarea id="why" ref={field} value={reason} maxLength={500} rows={3} aria-invalid={short || undefined} aria-describedby={short ? "why-error" : undefined}
          onChange={event => { setReason(event.target.value); setShort(false); }} />
        {short && <p id="why-error" className={css.error} role="alert">{t("اكتب سبب الرفض ليعرفه التاجر.", "Write the reason, so that the trader knows it.")}</p>}
        {said?.refusal && alert}
        <button type="button" className={shared.askYes} aria-disabled={sending ? true : undefined} onClick={reject}>{sending === "decline" ? t("جارٍ الرفض…", "Rejecting…") : t("رفض الطلب", "Reject the order")}</button>
        <button type="button" className={shared.askNo} data-safe onClick={() => { if (!busy.current) ask.current?.close(); }}>{t("لا، احتفظ بالطلب", "No, keep the order")}</button>
      </dialog>
    </dialog>
  );
}
