"use client";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import type { Notice, NoticeList } from "../../lib/server/notifications";
import { alertsAddress, moment, periods, periodWords, readAlerts, states, stateWords, type AlertAddress } from "../../lib/supplier-alerts";
import { changed } from "./question";
import { useList } from "./supplier-list";
import shared from "./products.module.css";
import drawer from "./supplier-drawer.module.css";
import css from "./supplier-alerts.module.css";

export type Subject = { type: "order" | "quote"; id: string } | null | "failed";
const none = [] as const;
const words = ({ titleAr, titleEn, textAr, textEn }: Notice, lang: Locale) => lang === "ar" ? { title: titleAr, text: textAr } : { title: titleEn, text: textEn };

function State({ read, lang }: { read: boolean; lang: Locale }) {
  return <span className={shared.pill + " " + (read ? shared.off : shared.wait)}>{stateWords[read ? "read" : "unread"]![lang === "ar" ? 0 : 1]}</span>;
}

/** The supplier's alerts and one of them beside the list. Nothing here marks an alert as read. */
export function SupplierAlerts({ lang, store, storeName, address, list, alert, subject }: {
  lang: Locale;
  store: string;
  storeName: { ar: string; en: string };
  address: AlertAddress;
  /** `unread` counts the whole bell, whatever is chosen. */
  list: NoticeList;
  /** The open alert as the server read it, null while none is open or when it is not in this bell. */
  alert: Notice | null;
  subject: Subject;
}) {
  const [message, setMessage] = useState<string[]>([]);
  // Closed at once, before the address follows.
  const [shut, setShut] = useState("");
  const pushed = useRef(false), opener = useRef("");
  const top = useRef<HTMLHeadingElement>(null);
  const side = lang === "ar" ? 0 : 1;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { items, next, unread } = list;
  const href = (now: AlertAddress, change: Partial<AlertAddress>) => alertsAddress(store, now, change);
  const { router, waiting, chosen, panel, go } = useList<AlertAddress, never>({ lang, address, list, page: 1, rows: items.map(({ id }) => id).join(), href, read: readAlerts, say: setMessage, typed: none });
  const wanted = address.alert === shut ? "" : address.alert, shown = alert?.id === wanted ? alert : null;
  const lost = !!wanted && !shown;

  // Forward right after closing: the address had no time to change here, so the mark would keep the alert hidden.
  useEffect(() => {
    const back = () => { if (readAlerts(new URLSearchParams(location.search)).alert) setShut(""); };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (address.alert) return;
    setShut("");
    pushed.current = false;
  }, [address.alert]);

  function open(id: string) {
    if (wanted) return;
    opener.current = id;
    setShut("");
    go({ alert: id }, false, () => { pushed.current = true; });
  }
  function close() {
    setShut(wanted);
    (document.getElementById("open-" + (opener.current || wanted)) ?? top.current)?.focus({ preventScroll: true });
    if (pushed.current) { pushed.current = false; return router.back(); }
    go({ alert: "" }, true);
  }

  const choice = (name: "status" | "period", label: string, values: readonly string[], text: Record<string, readonly [string, string]>) => (
    <label className={shared.pick + " " + css.choice}><span>{label}</span>
      <select name={name} value={chosen[name]} onChange={event => go({ [name]: event.target.value, before: "", alert: "" })}>
        {["", ...values].map(value => <option key={value} value={value}>{text[value]![side]}</option>)}
      </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
  );
  const way = (before: string, children: React.ReactNode) => (
    <a className={shared.step} href={href(address, { before, alert: "" })} onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      go({ before, alert: "" }, false, () => top.current?.focus());
    }}>{children}</a>
  );
  const [Newer, Older] = lang === "ar" ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  return (
    <div className={shared.page}>
      <div className={shared.head}>
        <div>
          <h1 ref={top} className={css.title} tabIndex={-1}>{t("التنبيهات", "Alerts")}</h1>
          <p><bdi className={shared.storeName}>{storeName[lang]}</bdi> · {t("غير المقروءة:", "Unread:")} <bdi data-testid="unread-count">{unread.toLocaleString("en-US")}</bdi></p>
        </div>
      </div>

      <div className={shared.filters} role="group" aria-label={t("تصفية التنبيهات", "Filter alerts")}>
        <div className={shared.row + " " + css.row}>
          {choice("status", t("الحالة:", "Status:"), states, stateWords)}
          {choice("period", t("الفترة:", "Period:"), periods, periodWords)}
        </div>
      </div>

      <section ref={panel} className={waiting ? shared.panel + " " + shared.waiting : shared.panel} aria-label={t("قائمة التنبيهات", "Alert list")} aria-busy={waiting}>
        {items.length ? (
          <table className={shared.list + " " + css.list} role="table" aria-label={t("التنبيهات", "Alerts")}>
            <thead role="rowgroup"><tr role="row">
              {[t("التنبيه", "Alert"), t("الحالة", "Status"), t("الوقت", "Time"), t("الإجراءات", "Actions")].map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {items.map(one => (
                <tr role="row" key={one.id} data-read={one.read}>
                  <td role="cell"><span className={css.alert}><b>{words(one, lang).title}</b><span>{words(one, lang).text}</span></span></td>
                  <td role="cell" data-l={t("الحالة", "Status")}><State read={one.read} lang={lang} /></td>
                  <td role="cell" data-l={t("الوقت", "Time")}><time dateTime={one.at}>{moment(one.at, lang)}</time></td>
                  <td role="cell" data-l={t("الإجراءات", "Actions")}><button type="button" id={"open-" + one.id} className={shared.act} aria-haspopup="dialog"
                    aria-label={t("عرض التنبيه: ", "Show the alert: ") + words(one, lang).text} onClick={() => open(one.id)}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : address.status || address.period || address.before ? (
          <div className={shared.empty}><p>{t("لا توجد تنبيهات مطابقة. غيّر الحالة أو الفترة.", "No alert matches. Change the status or the period.")}</p>
            <button type="button" className={drawer.clear} onClick={() => { go({ status: "", period: "", before: "", alert: "" }); top.current?.focus(); }}>{t("عرض كل التنبيهات", "Show all alerts")}</button></div>
        ) : <p className={shared.empty}>{t("لا توجد تنبيهات بعد.", "No alerts yet.")}</p>}
      </section>

      {(address.before || next) && (
        <nav className={css.ways} aria-label={t("صفحات التنبيهات", "Alert pages")}>
          {address.before && way("", <><Newer size={16} aria-hidden="true" /><span>{t("الأحدث", "Newest")}</span></>)}
          {next && way(next, <><span>{t("الأقدم", "Older")}</span><Older size={16} aria-hidden="true" /></>)}
        </nav>
      )}

      <div className={shared.messageBox} role="status">
        {(message.length > 0 || lost && !waiting) && (
          <div className={shared.message}>
            <ul>{(message.length ? message : [t("هذا التنبيه غير متاح في متجرك.", "This alert is not available in your store.")]).map(line => <li key={line}>{line}</li>)}</ul>
            <button type="button" aria-label={t("إغلاق الرسالة", "Close message")} onClick={() => { if (message.length) setMessage([]); else close(); top.current?.focus({ preventScroll: true }); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {shown && <Details key={shown.id} lang={lang} store={store} alert={shown} subject={subject} close={close} />}
    </div>
  );
}

/** One alert, to read. */
function Details({ lang, store, alert, subject, close }: { lang: Locale; store: string; alert: Notice; subject: Subject; close: () => void }) {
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
    <dialog ref={box} className={drawer.drawer} aria-labelledby="alert-title"
      onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); leave(); }}
      onClose={event => { if (event.target === event.currentTarget) leave(); }}
      onClick={event => { if (event.target === event.currentTarget) leave(); }}>
      <div className={drawer.sheet}>
        <header className={drawer.head}>
          <div><h2 id="alert-title" ref={title} tabIndex={-1}>{words(alert, lang).title}</h2><p><time dateTime={alert.at}>{moment(alert.at, lang)}</time></p></div>
          <State read={alert.read} lang={lang} />
          <button type="button" className={drawer.x} aria-label={t("إغلاق", "Close")} onClick={leave}><X size={24} strokeWidth={1.5} aria-hidden="true" /></button>
        </header>
        {/* It scrolls, so the keyboard has to reach it. */}
        <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="alert-title">
          <p className={drawer.card}>{words(alert, lang).text}</p>
          {subject === "failed" && <p role="alert">{t("تعذّر التحقق من السجل المرتبط الآن.", "The linked record could not be checked just now.")}</p>}
        </div>
        {subject && subject !== "failed" && <footer className={drawer.foot}>
          <a className={css.open} href={`/supplier/${subject.type}s?` + new URLSearchParams({ store, [subject.type]: subject.id })}>{subject.type === "order" ? t("عرض الطلب", "View the order") : t("عرض عرض السعر", "View the quote")}</a>
        </footer>}
      </div>
    </dialog>
  );
}
