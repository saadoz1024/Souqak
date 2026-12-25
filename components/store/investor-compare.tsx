"use client";
import { Download, MapPin, Plus, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { compareAddress, exportComparison, findStores, mostStores, nameOf, periods, periodWords, refusalWords, refused, storeAddress, storesAddress, readStoresAddress,
  type Kind, type Period } from "../../lib/investor";
import type { Comparison, Details, StoreList, Summary } from "../../lib/server/investor";
import { InvestorNotice } from "./investor-frame";
import { Figure, Mark, WeeksChart } from "./investor-store";
import { openForm } from "./question";
import css from "./investor-compare.module.css";
import look from "./investor-store.module.css";
import shared from "./products.module.css";

const title = { ar: "مقارنة المتاجر", en: "Compare stores" };
/** `figures` is null for a store that shows investors nothing (any more). Then its name is unknown too. */
export type Compared = { store: string; name: string; city: string | null; figures: (Summary & Details) | null };
type Measured = keyof Comparison["market"] & keyof Summary;

/** I002: two to four stores beside each other and the market. */
export function InvestorCompare({ lang, account, store, days, stores, market, canExport, canFind }: {
  lang: Locale; account: string; store: string; days: Period; stores: Compared[]; market: Comparison["market"] | null; canExport: boolean;
  /** The right to look for stores. Without it nobody can add one here. */
  canFind: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const [said, say] = useState(""), [other, setOther] = useState(false), [adding, setAdding] = useState(false), [busy, setBusy] = useState(false);
  if (other) return <InvestorNotice lang={lang} kind="other" title={title} />;

  const chosen = stores.map(one => one.store), full = chosen.length >= mostStores, few = chosen.length < 2;
  // The place of a store in the chart, and so its mark: only those with figures have one.
  const drawn = stores.flatMap(one => one.figures ? [{ id: one.store, name: one.name, weeks: one.figures.weeks }] : []);
  const gone = t("متجر غير متاح", "Store not available");
  const rows: [Measured, string, Kind][] = [
    ["salesGrowthPercent", t("معدل النمو", "Growth rate"), "growth"], ["averageOrderMinor", t("متوسط قيمة الطلب", "Average order value"), "money"],
    ["newCustomers", t("عدد العملاء الجدد", "New customers"), "count"], ["orders", t("عدد الطلبات", "Orders"), "count"],
    ["returnPercent", t("معدل الإرجاع", "Return rate"), "rate"], ["repurchasePercent", t("معدل إعادة الشراء", "Repurchase rate"), "rate"],
  ];

  async function download() {
    if (busy) return;
    setBusy(true);
    say("");
    const file = await exportComparison(account, store, chosen, days, lang);
    setBusy(false);
    if (file === "other_account") return setOther(true);
    if (refused(file)) return say(refusalWords(file, lang));
    const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div className={shared.page + " " + look.touch}>
      <div className={shared.head}><div><h1>{title[lang]}</h1><p>{t("قارن بين متجرين إلى أربعة متاجر", "Compare two to four stores")}</p></div>
        <div className={look.acts}>
          {canExport && <button type="button" className={look.soft + " " + css.act} aria-disabled={few || busy || undefined} aria-describedby={few ? id + "few" : undefined} onClick={() => { if (!few) void download(); }}>
            <Download size={20} strokeWidth={1.5} aria-hidden="true" />{busy ? t("جارٍ التجهيز…", "Preparing…") : t("تصدير التقرير", "Export report")}</button>}
          {canFind && <button type="button" className={look.main} aria-disabled={full || undefined} aria-describedby={full ? id + "full" : undefined} onClick={() => { if (!full) setAdding(true); }}>
            <Plus size={20} strokeWidth={1.5} aria-hidden="true" />{t("إضافة متجر", "Add a store")}</button>}
        </div>
      </div>
      <div role="alert" className={look.said}>{said && <p>{said}</p>}</div>
      {stores.length > 0 && <ul className={css.stores} aria-label={t("المتاجر المختارة", "Chosen stores")}>{stores.map(one => <li key={one.store}>
        {one.figures && !few && <Mark place={drawn.findIndex(store => store.id === one.store)} />}
        <div className={css.who}>{one.figures ? <a href={storeAddress(store, one.store, days)}><bdi>{one.name}</bdi></a> : <span>{gone}</span>}
          <p>{one.city && <><MapPin size={14} strokeWidth={1.5} aria-hidden="true" /><bdi>{one.city}</bdi></>}{!one.figures && t("لا يشارك أرقامه مع المستثمرين.", "It does not share its figures with investors.")}</p></div>
        <a className={look.x} href={compareAddress(store, chosen.filter(id => id !== one.store), days)} aria-label={t("إزالة من المقارنة: ", "Remove from the comparison: ") + (one.name || gone)}>
          <X size={18} strokeWidth={1.5} aria-hidden="true" /></a></li>)}</ul>}
      {full && <p id={id + "full"} className={css.hint}>{t("هذه أربعة متاجر، وهو الحد الأعلى. أزل متجراً لتضيف غيره.", "These are four stores, the most there can be. Remove one to add another.")}</p>}
      {few ? <section className={look.card + " " + css.none}><p id={id + "few"}>{stores.length ? t("أضف متجراً ثانياً لتبدأ المقارنة.", "Add a second store to start the comparison.")
          : t("لم تختر أي متجر بعد. أضف متجرين على الأقل لتقارن بينهما.", "You have not chosen a store yet. Add at least two to compare them.")}</p>
          <a href={storesAddress(store, readStoresAddress(new URLSearchParams()))}>{t("استكشف المتاجر", "Explore stores")}</a></section> : <>
        <nav className={look.periods} aria-label={t("الفترة", "Period")}>{periods.map(one => <a key={one} href={compareAddress(store, chosen, one)} aria-current={one === days ? "true" : undefined}>{periodWords(one, lang)}</a>)}
          <p>{t("تُحسب الأسابيع الكاملة فقط", "Only whole weeks are counted")}</p></nav>
        <section className={look.card} aria-labelledby={id + "table"}><h2 id={id + "table"}>{t("مقارنة", "Comparison")}</h2>
          <div className={look.wide} tabIndex={0} role="group" aria-labelledby={id + "table"}><table>
            <thead><tr><th scope="col">{t("المؤشر", "Measure")}</th>{stores.map(one => <th key={one.store} scope="col"><bdi>{one.name || gone}</bdi></th>)}
              {market && <th scope="col">{t("متوسط السوق (تقريبي)", "Market average (rounded)")}</th>}</tr></thead>
            <tbody>{rows.map(([key, name, kind]) => <tr key={key}><th scope="row">{name}</th>
              {stores.map(one => <td key={one.store}>{one.figures ? <Figure lang={lang} measure={one.figures[key]} kind={kind} /> : <span className={look.why}>{t("غير متاح", "Not available")}</span>}</td>)}
              {market && <td><Figure lang={lang} measure={market[key]} kind={kind} /></td>}</tr>)}</tbody></table></div></section>
        {drawn.length > 0 && <section className={look.card} aria-labelledby={id + "chart"}><h2 id={id + "chart"}>{t("نمو الإيرادات أسبوعاً بأسبوع", "Revenue growth by week")}</h2>
          <WeeksChart lang={lang} stores={drawn} table /></section>}
      </>}
      {adding && <AddWindow {...{ lang, account, store, chosen, days }} close={() => setAdding(false)} gone={() => setOther(true)} />}
    </div>
  );
}

/** Looks for a store and puts it into the address of the comparison. */
function AddWindow({ lang, account, store, chosen, days, close, gone }: {
  lang: Locale; account: string; store: string; chosen: string[]; days: Period; close: () => void; gone: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const dialog = useRef<HTMLDialogElement>(null), turn = useRef(0);
  const [words, setWords] = useState(""), [list, setList] = useState<StoreList | null>(null), [busy, setBusy] = useState(true), [problem, setProblem] = useState("");

  async function lookFor(search: string) {
    // A slow answer to an older question must not replace a newer one.
    const mine = ++turn.current;
    setBusy(true);
    setProblem("");
    const found = await findStores(account, store, search);
    if (mine !== turn.current) return;
    setBusy(false);
    if (found === "other_account") return gone();
    if (refused(found)) return setProblem(refusalWords(found, lang));
    setList(found);
  }
  useEffect(() => { if (!dialog.current!.open) openForm(dialog.current!); void lookFor(""); }, []);

  const left = list?.stores.filter(one => !chosen.includes(one.store)) ?? [];
  return (
    <dialog ref={dialog} className={look.window} aria-labelledby={id + "title"} onClose={close}>
      <div className={look.top}><h2 id={id + "title"}>{t("إضافة متجر إلى المقارنة", "Add a store to the comparison")}</h2>
        <button type="button" className={look.x} aria-label={t("إغلاق", "Close")} onClick={() => dialog.current?.close()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
      <form role="search" onSubmit={event => { event.preventDefault(); void lookFor(words.trim()); }}>
        <div className={css.find}><Search size={18} strokeWidth={1.5} aria-hidden="true" /><input type="search" value={words} maxLength={100} aria-label={t("ابحث عن تاجر", "Search for a merchant")}
          placeholder={t("ابحث عن تاجر ...", "Search for a merchant ...")} onChange={event => setWords(event.target.value)} /><button type="submit">{t("بحث", "Search")}</button></div></form>
      <div role="alert">{problem && <p className={look.bad}>{problem}</p>}</div>
      <p role="status" className={css.hint}>{busy ? t("جارٍ البحث…", "Searching…") : !problem && list && !left.length ? t("لا يوجد متجر آخر مطابق.", "No other store matches.") : ""}</p>
      {left.length > 0 && !problem && <ul className={css.found} aria-busy={busy || undefined}>{left.map(one => <li key={one.store}>
        <button type="button" onClick={() => location.assign(compareAddress(store, [...chosen, one.store], days))}><bdi>{nameOf(one.name, lang)}</bdi>{one.city && <small><bdi>{one.city}</bdi></small>}</button></li>)}</ul>}
      {list && list.total > list.stores.length && !busy && <p className={css.hint}>{t("هذه أول المتاجر فقط. اكتب جزءاً من الاسم لتجد غيرها.", "These are only the first stores. Write part of a name to find others.")}</p>}
    </dialog>
  );
}
