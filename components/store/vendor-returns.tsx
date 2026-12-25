"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { pageNumbers, pagesOf, problemWords, refused, weekday } from "../../lib/my-account";
import {
  arrived, lineWords, readStoreReturn, reasonWords, returnsAddress, returnStates, returnWords, stepReturn, type Return, type ReturnState, type Step, type StoreReturns,
} from "../../lib/returns";
import { Money } from "./order-summary";
import { useOwnList } from "./own-list";
import shared from "./products.module.css";
import { changed, openForm } from "./question";
import css from "./vendor-returns.module.css";

type Form = { kind: "refuse" | "receive"; of: Return };
/** What was typed about one return. It stays until the page closes, so that a try that failed can be made again. */
type Typed = { reason: string; counts: Record<number, { good: string; damaged: string }> };

/** The returns of one store: it approves or refuses what is asked, and writes down what arrived. */
export function VendorReturns({ lang, owner, store, storeName, list: first, status, open, rights }: {
  lang: Locale;
  owner: string;
  store: string;
  storeName: string;
  list: StoreReturns;
  /** The state that is chosen. Null: all of them. */
  status: ReturnState | null;
  /** One return was opened by its address. */
  open: string;
  rights: { decide: boolean; receive: boolean };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { list: rows, asked: form, ask: setForm, note, quiet, busy, gone, change } = useOwnList<Return[], Form>({
    first: first.returns, lang, doing: "decision", title: "returns-title",
    reread: async id => { const now = await readStoreReturn(owner, store, id); return refused(now) ? null : merged(now.value); },
  });
  const merged = (now: Return): Return[] => (rows ?? []).map(item => item.id === now.id ? now : item);
  const kept = useRef<Record<string, Typed>>({});
  const step = (item: Return, what: Step, words: string) => change(item.id, async () => {
    const told = await stepReturn(owner, store, item, what);
    return refused(told) ? told : { value: merged(told.value) };
  }, "return-" + item.id, words);
  // The counts came with the page. What was decided since then has moved from one to another.
  const counts = { ...first.counts };
  for (const { id, status: now } of rows ?? []) {
    const before = first.returns.find(item => item.id === id)!.status;
    if (before !== now) { counts[before] = Math.max(0, (counts[before] ?? 0) - 1); counts[now] = (counts[now] ?? 0) + 1; }
  }
  const here = returnsAddress(store, { status, page: first.page, open }), pages = pagesOf(first.total, first.size);

  const card = (item: Return) => {
    const { words, tone } = returnWords[item.status], off = busy === item.id || undefined;
    return (
      <li className={css.card} key={item.id}>
        <header className={css.top}>
          <div><h2 id={"return-" + item.id} tabIndex={-1}>{t("إرجاع من الطلب ", "Return of order ")}<bdi dir="ltr">{item.number}</bdi></h2>
            <p>{t("طُلب يوم ", "Asked on ")}{weekday(item.askedAt, lang)}</p></div>
          <p className={css.chip} data-tone={tone}>{t(...words)}</p>
        </header>
        <ul className={css.lines}>{item.lines.map(line => (
          <li key={line.line}><bdi>{lineWords(line, lang)}</bdi>
            {line.good !== null && <span>{t(`وصل سليمًا: ${line.good}، وتالفًا: ${line.damaged}`, `Arrived in good order: ${line.good}, damaged: ${line.damaged}`)}</span>}</li>
        ))}</ul>
        <dl className={css.facts}>
          <div><dt>{t("السبب", "Reason")}</dt><dd>{t(...reasonWords[item.reason])}</dd></div>
          {item.words && <div><dt>{t("كلام المتسوق", "In the shopper's words")}</dt><dd><bdi>{item.words}</bdi></dd></div>}
          {item.refusalReason && <div><dt>{t("سبب الرفض", "Why it was refused")}</dt><dd><bdi>{item.refusalReason}</bdi></dd></div>}
          {item.refundMinor !== null && <div><dt>{t("المبلغ المعاد (تجريبي)", "Refund (simulated)")}</dt><dd><Money minor={item.refundMinor} lang={lang} /></dd></div>}
          {(!!item.pictures.length || !!item.hiddenPictures) && <div><dt>{t("الصور", "Pictures")}</dt><dd className={css.pictures}>
            {item.pictures.map((id, n) => <a key={id} href={"/api/files/" + encodeURIComponent(id)} target="_blank" rel="noreferrer">{t("صورة ", "Picture ")}{n + 1}</a>)}
            {!!item.hiddenPictures && <span>{t(`غير متاحة للعرض: ${item.hiddenPictures}`, `Not available to see: ${item.hiddenPictures}`)}</span>}</dd></div>}
        </dl>
        {item.status === "asked" && rights.decide && (
          <div className={css.buttons}>
            <button type="button" className={css.main} aria-disabled={off} aria-describedby={"return-" + item.id}
              onClick={() => step(item, { action: "approve" }, t(`وافقت على الإرجاع من الطلب ${item.number}.`, `You approved the return of order ${item.number}.`))}>{off ? t("جارٍ الحفظ…", "Saving…") : t("الموافقة على الإرجاع", "Approve the return")}</button>
            <button type="button" className={css.danger} aria-haspopup="dialog" aria-disabled={off} aria-describedby={"return-" + item.id}
              onClick={() => { if (!busy) { quiet(); setForm({ kind: "refuse", of: item }); } }}>{t("رفض", "Refuse")}</button>
          </div>
        )}
        {item.status === "approved" && rights.receive && (
          <div className={css.buttons}><button type="button" className={css.main} aria-haspopup="dialog" aria-disabled={off} aria-describedby={"return-" + item.id}
            onClick={() => { if (!busy) { quiet(); setForm({ kind: "receive", of: item }); } }}>{t("تسجيل ما وصل", "Write down what arrived")}</button></div>
        )}
      </li>
    );
  };

  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1 id="returns-title" tabIndex={-1}>{t("المرتجعات", "Returns")}</h1><p className={shared.storeName}><bdi>{storeName}</bdi></p></div></div>
      <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
      <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}
        {gone && <p className={css.failed}>{problemWords({ problem: gone === "closed" ? "unavailable" : gone }, "decision", lang)}{gone === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>}</div>
      {rows && <>
        {open ? <p className={css.back}><a href={returnsAddress(store)}>{t("كل المرتجعات", "All returns")}</a></p> : (
          <nav aria-label={t("تصفية حسب الحالة", "Filter by state")}><ul className={css.tabs}>{[null, ...returnStates].map(name => (
            <li key={name ?? "all"}><a href={returnsAddress(store, { status: name })} aria-current={name === status ? "page" : undefined}>{name ? t(...returnWords[name].words) : t("الكل", "All")}
              {name && !!counts[name] && <> <bdi>({counts[name]})</bdi></>}</a></li>
          ))}</ul></nav>
        )}
        {rows.length ? <ul className={css.list}>{rows.map(card)}</ul>
          : <p className={css.empty}>{status || first.page > 1 ? t("لا توجد مرتجعات هنا.", "There are no returns here.") : t("لم يطلب أحد إرجاع شيء بعد.", "Nobody has asked to give anything back yet.")}</p>}
        {!open && pages > 1 && <nav className={css.pages} aria-label={t("صفحات المرتجعات", "Pages of returns")}>{pageNumbers(first.page, pages).map((n, i) => n
          ? <a key={i} href={returnsAddress(store, { status, page: n })} aria-current={n === first.page ? "page" : undefined}>{n}</a> : <span key={i} aria-hidden="true">…</span>)}</nav>}
      </>}
      {form && <StepForm lang={lang} {...form} kept={kept.current} busy={!!busy} close={() => { if (!busy) setForm(null); }} go={(what, words) => step(form.of, what, words)} />}
    </div>
  );
}

/** Why it is refused, or what arrived. */
function StepForm({ lang, kind, of, kept, busy, close, go }: Form & { lang: Locale; kept: Record<string, Typed>; busy: boolean; close: () => void; go: (step: Step, words: string) => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [{ reason, counts }, setTyped] = useState<Typed>(() => kept[of.id]
    ?? { reason: "", counts: Object.fromEntries(of.lines.map(({ line, quantity }) => [line, { good: String(quantity), damaged: "0" }])) });
  const type = (now: Partial<Typed>) => setTyped(kept[of.id] = { reason, counts, ...now });
  const [wrong, setWrong] = useState("");
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openForm(dialog.current!);
    return () => { changed(); setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); }); };
  }, []);
  useEffect(() => { if (wrong) dialog.current?.querySelector<HTMLElement>("textarea, input")?.focus(); }, [wrong]);

  function send() {
    if (kind === "refuse") {
      if (!reason.trim()) return setWrong(t("اكتب للمتسوق سبب الرفض.", "Tell the shopper why you refuse."));
      return go({ action: "refuse", reason: reason.trim() }, t(`رفضت الإرجاع من الطلب ${of.number}.`, `You refused the return of order ${of.number}.`));
    }
    const lines = arrived(of.lines, counts);
    if (!lines) return setWrong(t("اكتب أرقامًا لا يزيد مجموعها على ما طُلب إرجاعه من كل منتج.", "Enter numbers that together are not more than what was asked back of each product."));
    go({ action: "receive", lines }, t(`سُجّل ما وصل من الطلب ${of.number}.`, `What arrived of order ${of.number} is written down.`));
  }

  return (
    <dialog ref={dialog} className={css.form} aria-labelledby={id} onClose={close}>
      <form noValidate onSubmit={event => { event.preventDefault(); setWrong(""); if (!busy) send(); }}>
        <h2 id={id}>{kind === "refuse" ? t("رفض الإرجاع من الطلب ", "Refuse the return of order ") : t("ما وصل من الطلب ", "What arrived of order ")}<bdi dir="ltr">{of.number}</bdi></h2>
        {kind === "refuse" ? (
          <label className={css.field}><span>{t("السبب، ويراه المتسوق", "The reason, which the shopper sees")}</span>
            <textarea value={reason} maxLength={500} rows={4} aria-invalid={!!wrong || undefined} aria-describedby={id + "wrong"} onChange={event => type({ reason: event.target.value })} /></label>
        ) : of.lines.map(line => (
          <fieldset className={css.count} key={line.line}><legend><bdi>{lineWords(line, lang)}</bdi></legend>
            {(["good", "damaged"] as const).map(name => (
              <label className={css.field} key={name}><span>{name === "good" ? t("سليم", "In good order") : t("تالف", "Damaged")}</span>
                <input type="text" inputMode="numeric" maxLength={7} value={counts[line.line]![name]} aria-invalid={!!wrong || undefined} aria-describedby={id + "wrong"}
                  onChange={event => type({ counts: { ...counts, [line.line]: { ...counts[line.line]!, [name]: event.target.value } } })} /></label>
            ))}
          </fieldset>
        ))}
        {kind === "receive" && <p className={css.hint}>{t("السليم يعود إلى المخزون. بعد الحفظ يُحسب المبلغ المعاد ولا يمكن التعديل.", "What is in good order goes back into stock. Saving works out the refund, and it cannot be changed afterwards.")}</p>}
        <p className={css.wrong} id={id + "wrong"} role="alert">{wrong}</p>
        <div className={css.buttons}>
          <button type="submit" className={kind === "refuse" ? css.danger : css.main} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : kind === "refuse" ? t("رفض الإرجاع", "Refuse the return") : t("حفظ ما وصل", "Save what arrived")}</button>
          <button type="button" className={css.other} onClick={close}>{t("رجوع", "Back")}</button>
        </div>
      </form>
    </dialog>
  );
}
