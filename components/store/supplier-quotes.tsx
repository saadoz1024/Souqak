"use client";
import { CalendarClock, ChevronDown, CircleCheck, Eye, Hourglass, ReceiptText, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { day, money } from "../../lib/supplier-format";
import { daysWords, formAddress, monthWords, months, quotesAddress, readQuotes, refusalWords, statuses, statusWords, tabNames, tabOf, tabs,
  type Quote, type QuoteAddress, type QuotePage, type QuoteLine, type Status } from "../../lib/supplier-quotes";
import { changed } from "./question";
import { Pager, useList } from "./supplier-list";
import shared from "./products.module.css";
import drawer from "./supplier-drawer.module.css";
import css from "./supplier-quotes.module.css";

const tones: Record<Status, string> = {
  draft: shared.off!, requested: drawer.care!, offered: drawer.care!, expired: shared.off!, accepted: shared.on!, declined: shared.out!,
};
const figureIcons = [["offered", Hourglass], ["accepted", CircleCheck], ["requested", ReceiptText], ["expired", CalendarClock]] as const;
/** A day without an hour, as "2026-12-23". */
const plainDay = (date: string, lang: Locale) => day(date + "T12:00:00Z", lang);

/** The supplier's quotes, S002, and one of them beside the list. Nothing here changes a quote. */
export function SupplierQuotes({ lang, store, storeName, address, list, figures, quote, mayWrite }: {
  lang: Locale;
  store: string;
  storeName: { ar: string; en: string };
  address: QuoteAddress;
  list: QuotePage;
  /** Of the whole store, whatever is searched. */
  figures: QuotePage["counts"];
  /** The open quote as the server read it, null while none is open or when it is not this store's. */
  quote: Quote | null;
  /** Whether the person may answer a request. */
  mayWrite: boolean;
}) {
  const [message, setMessage] = useState<string[]>([]);
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const pushed = useRef(false), opener = useRef("");
  const top = useRef<HTMLHeadingElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { quotes, total, page, size, counts } = list;
  const href = (now: QuoteAddress, change: Partial<QuoteAddress>) => quotesAddress(store, now, change);
  const { router, waiting, chosen, words, setWords, panel, go, type } = useList({ lang, address, list, page, rows: quotes.map(({ id }) => id).join(), href, read: readQuotes, say: setMessage });
  const wanted = address.quote === shut ? "" : address.quote, shown = quote?.id === wanted ? quote : null;
  const lost = !!wanted && !shown;

  // Forward right after closing: the address had no time to change here, so the mark would keep the quote hidden.
  useEffect(() => {
    const back = () => { if (readQuotes(new URLSearchParams(location.search)).quote) setShut(""); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (address.quote) return;
    setShut("");
    pushed.current = false;
  }, [address.quote]);

  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ quote: id, page: String(page) }, false, () => { pushed.current = true; });
  }
  function close() {
    setShut(wanted);
    (document.getElementById("open-" + (opener.current || wanted)) ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ quote: "", page: String(page) }, true);
  }

  const filtered = !!(address.search || address.month || address.status), sum = (tab: keyof typeof tabs) => tabs[tab].holds.reduce((all, one) => all + (counts[one] ?? 0), 0);
  const some = tabNames.some(tab => sum(tab));
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} className={css.title} tabIndex={-1}>{t("عروض الأسعار", "Quotes")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("طلبات التجار وعروض الأسعار التي أرسلتها إليهم", "The traders' requests and the quotes you sent them")}</p>
        </div>
      </div>

      <ul className={drawer.figures}>
        {figureIcons.map(([status, Icon]) => (
          <li key={status} data-status={status} data-stage={status === "accepted" ? "completed" : status === "expired" ? undefined : "being_prepared"}>
            <span className={drawer.round}><Icon size={24} strokeWidth={1.5} aria-hidden="true" /></span>
            <span><span>{status === "accepted" ? t("تم القبول", "Accepted") : t(...statusWords[status])}</span><b><bdi>{(figures[status] ?? 0).toLocaleString("en-US")}</bdi></b></span></li>
        ))}
      </ul>

      <form className={shared.filters} role="search" aria-label={t("البحث والتصفية", "Search and filter")} onSubmit={event => { event.preventDefault(); go({}, true); }}>
        <div className={shared.row}>
          <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
            <input type="search" value={words} maxLength={100} enterKeyHint="search" onChange={event => type(event.target.value)}
              aria-label={t("ابحث باسم التاجر أو رقم العرض", "Search by trader or quote number")} placeholder={t("ابحث باسم التاجر أو رقم العرض", "Search by trader or quote number")} /></label>
          <label className={shared.pick + " " + css.status}><span>{t("الحالة:", "Status:")}</span>
            <select value={chosen.status} onChange={event => { const status = event.target.value as Status | ""; go({ status, ...(status && { tab: tabOf(status) }) }); }}>
              <option value="">{t("الكل", "All")}</option>
              {statuses.map(status => <option key={status} value={status}>{t(...statusWords[status])}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
          <label className={shared.pick + " " + css.month}>
            <select aria-label={t("الفترة", "Period")} value={chosen.month} onChange={event => go({ month: event.target.value })}>
              <option value="">{t("كل الفترات", "All periods")}</option>
              {/* An old link may name an older month. */}
              {[...new Set([...months(), ...(chosen.month ? [chosen.month] : [])])].map(month => <option key={month} value={month}>{monthWords(month, lang)}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        </div>
      </form>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة العروض", "Quote list")} aria-busy={waiting}>
        <nav className={css.tabs} aria-label={t("حالة العروض", "State of the quotes")}>
          {tabNames.map(tab => <Link key={tab} href={href(address, { tab, status: "", quote: "" })} scroll={false} aria-current={tab === chosen.tab ? "true" : undefined}
            onNavigate={event => { event.preventDefault(); go({ tab, status: "" }); }}><span>{tabs[tab].words[lang === "ar" ? 0 : 1]}</span><b><bdi>{sum(tab).toLocaleString("en-US")}</bdi></b></Link>)}
        </nav>
        {quotes.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("عروض الأسعار", "Quotes")}>
            <thead role="rowgroup"><tr role="row">
              {[t("رقم العرض", "Quote number"), t("التاجر", "Trader"), t("قيمة العرض", "Value"), t("الحالة", "Status"), t("تاريخ الإرسال", "Sent on"), t("تاريخ الانتهاء", "Valid until"), t("الإجراءات", "Actions")]
                .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {quotes.map(one => (
                <tr role="row" key={one.id}>
                  <td role="cell" data-l={t("رقم العرض", "Quote number")}><b><bdi>{one.number}</bdi></b></td>
                  <td role="cell" data-l={t("التاجر", "Trader")}><span className={shared.cutText} title={one.partner.name[lang]}><bdi>{one.partner.name[lang]}</bdi></span></td>
                  <td role="cell" data-l={t("قيمة العرض", "Value")}>{one.totalMinor === null ? "-" : <bdi>{money(one.totalMinor, lang)}</bdi>}</td>
                  <td role="cell" data-l={t("الحالة", "Status")}><span className={shared.pill + " " + tones[one.status]}>{t(...statusWords[one.status])}</span></td>
                  <td role="cell" data-l={t("تاريخ الإرسال", "Sent on")}>{one.sentAt ? day(one.sentAt, lang) : "-"}</td>
                  <td role="cell" data-l={t("تاريخ الانتهاء", "Valid until")}>{one.validUntil ? plainDay(one.validUntil, lang) : "-"}</td>
                  <td role="cell" data-l={t("الإجراءات", "Actions")}><button type="button" id={"open-" + one.id} className={shared.act} aria-haspopup="dialog"
                    aria-label={t("عرض تفاصيل العرض ", "Show the details of quote ") + one.number} onClick={() => open(one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : filtered ? (
          <div className={shared.empty}><p>{t("لا يوجد عرض مطابق هنا. انظر في الأقسام الأخرى، أو غيّر البحث.", "No quote matches here. Look in the other tabs, or change the search.")}</p>
            <button type="button" className={drawer.clear} onClick={() => { setWords(""); go({ search: "", status: "", month: "" }); top.current?.focus(); }}>{t("إزالة البحث والتصفية", "Clear the search and filters")}</button></div>
        ) : <p className={shared.empty}>{some ? t("لا توجد عروض في هذا القسم الآن.", "There are no quotes in this tab now.")
          : t("لا توجد عروض بعد. يظهر طلب التاجر هنا عندما يطلب منك عرض سعر.", "No quotes yet. A trader's request appears here when they ask you for a quote.")}</p>}
      </section>

      <Pager lang={lang} page={page} size={size} total={total} shown={quotes.length} chosen={chosen.size} to={n => href(address, { page: n, quote: "" })} go={go} />

      <div className={shared.messageBox} role="status">
        {(message.length > 0 || lost && !waiting) && (
          <div className={shared.message}>
            <ul>{(message.length ? message : [refusalWords("missing", lang)]).map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { if (message.length) setMessage([]); else close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {shown && <Details key={shown.id} lang={lang} quote={shown} answer={mayWrite ? formAddress(store, shown.id) : null} close={close} />}
    </div>
  );
}

function Lines({ lang, lines }: { lang: Locale; lines: QuoteLine[] }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <ul className={drawer.lines}>
      {lines.map(line => {
        const option = lang === "ar" ? line.optionAr : line.optionEn;
        return (
          <li key={line.productId + "/" + line.optionId}><div>
            {option && <span className={drawer.tag}>{option}</span>}
            <p><bdi>{lang === "ar" ? line.nameAr : line.nameEn}</bdi></p>
            <div className={drawer.price}><span className={drawer.tag}>{t("الكمية:", "Quantity:")} <bdi>{line.quantity.toLocaleString("en-US")}</bdi></span>
              {line.unitPriceMinor !== null && <span><small><bdi>{money(line.unitPriceMinor, lang)}</bdi> {t("للقطعة", "each")}</small>{line.totalMinor !== null && <b><bdi>{money(line.totalMinor, lang)}</bdi></b>}</span>}</div>
          </div></li>
        );
      })}
    </ul>
  );
}

/** One quote: what the trader asked for and what was offered. `answer` is the form for it, null without the right to write. */
function Details({ lang, quote, answer, close }: { lang: Locale; quote: Quote; answer: string | null; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), closing = useRef(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { request, status } = quote, offer = quote.offers[0] ?? (status === "draft" ? quote.draft : null);
  const open = status === "requested" || status === "offered" || status === "expired";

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

  const facts: [string, React.ReactNode, boolean?][] = [
    ...(offer ? [
      [t("قيمة العرض", "Value of the quote"), offer.totalMinor === null ? "-" : <bdi>{money(offer.totalMinor, lang)}</bdi>],
      [t("صالح حتى", "Valid until"), offer.validUntil ? plainDay(offer.validUntil, lang) : "-"],
      [t("مدة التسليم", "Delivery time"), offer.deliveryDaysMin === null || offer.deliveryDaysMax === null ? "-" : daysWords(offer.deliveryDaysMin, offer.deliveryDaysMax, lang)],
      [t("تاريخ الإرسال", "Sent on"), offer.sentAt ? day(offer.sentAt, lang) : t("لم يُرسل بعد", "Not sent yet")],
      ...(offer.notes ? [[t("ملاحظاتك", "Your notes"), <bdi key="n">{offer.notes}</bdi>, true]] : []),
    ] as [string, React.ReactNode, boolean?][] : []),
    ...(request ? [
      [t("تاريخ الطلب", "Asked on"), request.sentAt ? day(request.sentAt, lang) : "-"],
      [t("مطلوب قبل", "Wanted by"), request.wantedBy ? plainDay(request.wantedBy, lang) : "-"],
      ...(request.deliveryAddress ? [[t("عنوان التسليم", "Delivery address"), <bdi key="a">{request.deliveryAddress}</bdi>, true]] : []),
      ...(request.notes ? [[t("ملاحظات التاجر", "The trader's notes"), <bdi key="t">{request.notes}</bdi>, true]] : []),
    ] as [string, React.ReactNode, boolean?][] : []),
  ];
  return (
    <dialog ref={box} className={drawer.drawer} aria-labelledby="quote-title" data-revision={quote.revision}
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet}>
        <header className={drawer.head}>
          <div><h2 id="quote-title" ref={title} tabIndex={-1}>{t("تفاصيل عرض السعر", "Quote details")}</h2><p><bdi>{quote.number}</bdi></p></div>
          <span className={shared.pill + " " + tones[status]}>{t(...statusWords[status])}</span>
          <button type="button" className={drawer.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="quote-title">
          <section className={drawer.card}><p className={drawer.small}>{t("التاجر", "Trader")}</p><p className={drawer.trader}><bdi>{quote.partner?.name[lang]}</bdi></p></section>
          {open && quote.draft && <p className={drawer.small + " " + css.unsent}>{t("لديك تعديل محفوظ لم يُرسل بعد.", "You have a saved change that was not sent yet.")}</p>}
          <h3>{t("التفاصيل", "Details")}</h3>
          <dl className={drawer.facts}>{facts.map(([name, value, wide]) => <div key={name} className={wide ? drawer.wide : undefined}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          {offer && <>
            <h3>{t("المنتجات المعروضة", "Offered products")} (<bdi>{offer.lines.length}</bdi>)</h3>
            <Lines lang={lang} lines={offer.lines} />
            <h3>{t("ملخص العرض", "Quote summary")}</h3>
            <dl className={drawer.sum}>
              <div><dt>{t("المجموع الفرعي", "Subtotal")}</dt><dd>{offer.subtotalMinor === null ? "-" : <bdi>{money(offer.subtotalMinor, lang)}</bdi>}</dd></div>
              {!!offer.discountMinor && <div className={drawer.good}><dt>{t("التوفير", "Savings")}</dt><dd><bdi>-{money(offer.discountMinor, lang)}</bdi></dd></div>}
              <div className={offer.shippingMinor === 0 ? drawer.good : undefined}><dt>{t("الشحن", "Shipping")}</dt><dd>{offer.shippingMinor === null ? "-" : offer.shippingMinor ? <bdi>{money(offer.shippingMinor, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
              <div className={drawer.total}><dt>{t("الإجمالي", "Total")}</dt><dd>{offer.totalMinor === null ? "-" : <bdi>{money(offer.totalMinor, lang)}</bdi>}</dd></div>
            </dl>
          </>}
          {request && <><h3>{t("ما طلبه التاجر", "What the trader asked for")} (<bdi>{request.lines.length}</bdi>)</h3>
            {!offer && <p className={drawer.small + " " + css.hint}>{t("الأسعار هنا أسعار منتجاتك يوم الطلب.", "The prices here are those of your products on the day of the request.")}</p>}
            <Lines lang={lang} lines={request.lines} /></>}
        </div>
        {open && request && answer && <footer className={drawer.foot}><a className={css.main} href={answer}>{quote.draft ? t("متابعة العرض", "Continue the quote")
          : status === "requested" ? t("إعداد العرض", "Prepare the quote") : t("تعديل العرض", "Change the quote")}</a></footer>}
      </div>
    </dialog>
  );
}
