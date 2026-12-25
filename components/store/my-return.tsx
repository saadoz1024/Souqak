"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { refused, weekday } from "../../lib/my-account";
import {
  askReturn, lineWords, readOrderReturns, reasons, reasonWords, returnWords, wanted, withdrawReturn, type Reason, type Return, type ReturnPart,
} from "../../lib/returns";
import type { Order } from "../../lib/server/orders";
import type { Gone } from "./account-frame";
import { AccountQuestion } from "./account-question";
import { Money } from "./order-summary";
import { useOwnList } from "./own-list";
import { changed, openForm } from "./question";
import css from "./my-return.module.css";

/** What was typed for one store. It stays until the page closes. The same words sent twice keep their key, so they ask once. */
type Typed = { key: string; counts: Record<number, string>; reason: Reason | ""; words: string };
type Open = { kind: "ask"; part: ReturnPart } | { kind: "withdraw"; of: Return };

/** Giving back what one own order brought: ask, take it back, and how it stands (W047, W048). It draws nothing while there is
 * nothing to give back and nothing was asked. */
export function MyReturns({ lang, owner, order, lost }: {
  lang: Locale;
  owner: string;
  order: Pick<Order, "id" | "stores">;
  /** The account is not this one any more, or its session ended. Then nothing private stays on the page. */
  lost: (why: Gone) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [failed, setFailed] = useState(false);
  const kept = useRef<Record<string, Typed>>({});
  const read = async () => { const now = await readOrderReturns(owner, order.id); return refused(now) ? null : now.value; };
  const { list: parts, asked, ask, note, quiet, busy, gone, put, change } = useOwnList<ReturnPart[], Open>({ first: null, lang, doing: "return", title: "my-returns", reread: read });
  const load = async () => { setFailed(false); const now = await read(); if (now) put(now); else setFailed(true); };
  // A part that has just arrived can be given back from then on.
  const states = order.stores.map(({ status }) => status).join();
  useEffect(() => { void load(); }, [order.id, states]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (gone) lost(gone); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed && !parts) return (
    <section className={css.box}><p role="alert">{t("تعذّرت قراءة الإرجاع لهذا الطلب الآن.", "The returns of this order could not be read just now.")}</p>
      <button type="button" className={css.other} onClick={load}>{t("حاول مرة أخرى", "Try again")}</button></section>
  );
  const shown = (parts ?? []).filter(({ canReturn, lines, returns }) => returns.length || canReturn && lines?.some(({ left }) => left > 0));
  if (!shown.length) return null;

  /** The server answers with the one return. The whole order is read again, because what is left has changed too. */
  const send = (merchantId: string, typed: Typed, lines: { line: number; quantity: number }[]) => change(merchantId, async () => {
    const told = await askReturn(owner, order.id, { key: typed.key, merchantId, lines, reason: typed.reason as Reason, words: typed.words });
    if (refused(told)) return told;
    delete kept.current[merchantId];
    return { value: await read() ?? parts!.map(part => part.merchantId === merchantId ? { ...part, returns: [...part.returns, told.value] } : part) };
  }, "my-returns", t("وصل طلب الإرجاع إلى المتجر. ستجد رده هنا.", "The store has your request. Its answer will be here."));
  const withdraw = (of: Return) => change(of.id, async () => {
    const told = await withdrawReturn(owner, of);
    if (refused(told)) return told;
    return { value: await read() ?? parts!.map(part => ({ ...part, returns: part.returns.map(item => item.id === of.id ? told.value : item) })) };
  }, "my-returns", t("سُحب طلب الإرجاع.", "The return is taken back."), "decision");

  return (
    <section className={css.box} aria-labelledby="my-returns">
      <h2 id="my-returns" tabIndex={-1}>{t("الإرجاع", "Returns")}</h2>
      <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
      <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}</div>
      {shown.map(part => {
        const store = order.stores.find(({ merchantId }) => merchantId === part.merchantId);
        return (
          <div className={css.part} key={part.merchantId}>
            {order.stores.length > 1 && store && <h3><bdi>{lang === "ar" ? store.nameAr : store.nameEn}</bdi></h3>}
            {part.returns.map(item => {
              const { words, tone } = returnWords[item.status];
              return (
                <article className={css.item} key={item.id} aria-label={t("طلب إرجاع يوم ", "Return asked on ") + weekday(item.askedAt, lang)}>
                  <div className={css.top}><p>{weekday(item.askedAt, lang)}</p><p className={css.chip} data-tone={tone}>{t(...words)}</p></div>
                  <ul>{item.lines.map(line => <li key={line.line}><bdi>{lineWords(line, lang)}</bdi></li>)}</ul>
                  <p className={css.small}>{t(...reasonWords[item.reason])}</p>
                  {item.refusalReason && <p className={css.small}>{t("رد المتجر: ", "The store says: ")}<bdi>{item.refusalReason}</bdi></p>}
                  {item.refundMinor !== null && <p className={css.small}>{t("المبلغ المعاد (تجريبي): ", "Refund (simulated): ")}<Money minor={item.refundMinor} lang={lang} /></p>}
                  {item.status === "asked" && <button type="button" className={css.other} aria-haspopup="dialog" aria-disabled={!!busy || undefined}
                    onClick={() => { if (!busy) { quiet(); ask({ kind: "withdraw", of: item }); } }}>{t("سحب الطلب", "Take it back")}</button>}
                </article>
              );
            })}
            {part.canReturn && part.lines?.some(({ left }) => left > 0) && (
              <div className={css.ask}>{part.returnUntil && <p className={css.small}>{t("يمكنك طلب الإرجاع حتى ", "You can ask to give something back until ")}{weekday(part.returnUntil, lang)}</p>}
                <button type="button" className={css.other} aria-haspopup="dialog" aria-disabled={!!busy || undefined}
                  onClick={() => { if (!busy) { quiet(); ask({ kind: "ask", part }); } }}>{t("طلب إرجاع", "Ask for a return")}</button></div>
            )}
          </div>
        );
      })}
      {asked?.kind === "withdraw" && (
        <AccountQuestion title={t("سحب طلب الإرجاع؟", "Take the return back?")} text={t("تبقى المنتجات لديك. يمكنك أن تطلب من جديد ما دامت المهلة قائمة.", "You keep the products. You can ask again while there is still time.")}
          keep={t("الإبقاء على الطلب", "Keep the request")} act={busy ? t("جارٍ السحب…", "Taking it back…") : t("سحب الطلب", "Take it back")}
          busy={!!busy} close={() => { if (!busy) ask(null); }} go={() => withdraw(asked.of)} />
      )}
      {asked?.kind === "ask" && <AskForm lang={lang} part={asked.part} order={order} kept={kept.current} busy={!!busy} close={() => { if (!busy) ask(null); }} go={(typed, lines) => send(asked.part.merchantId, typed, lines)} />}
    </section>
  );
}

function AskForm({ lang, part, order, kept, busy, close, go }: {
  lang: Locale; part: ReturnPart; order: Pick<Order, "stores">; kept: Record<string, Typed>; busy: boolean; close: () => void;
  go: (typed: Typed, lines: { line: number; quantity: number }[]) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const lines = (part.lines ?? []).filter(({ left }) => left > 0), bought = order.stores.find(({ merchantId }) => merchantId === part.merchantId)?.lines ?? [];
  const [typed, setTyped] = useState<Typed>(() => kept[part.merchantId]
    ?? { key: crypto.randomUUID(), counts: lines.length === 1 ? { [lines[0]!.line]: "1" } : {}, reason: "", words: "" });
  const [wrong, setWrong] = useState<{ at: "count" | "reason"; words: string } | null>(null);
  const type = (now: Partial<Typed>) => setTyped(kept[part.merchantId] = { ...typed, ...now, key: crypto.randomUUID() });
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openForm(dialog.current!);
    return () => { changed(); setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); }); };
  }, []);
  useEffect(() => { if (wrong) dialog.current?.querySelector<HTMLElement>(wrong.at === "count" ? "input[inputmode]" : "input[type=radio]")?.focus(); }, [wrong]);

  function send() {
    const chosen = wanted(lines, typed.counts);
    if (!chosen) return setWrong({ at: "count", words: t("اختر قطعة واحدة على الأقل، ولا تتجاوز العدد المتاح.", "Choose at least one piece, and no more than there are.") });
    if (!typed.reason) return setWrong({ at: "reason", words: t("اختر سبب الإرجاع.", "Choose why you give it back.") });
    setWrong(null);
    kept[part.merchantId] = typed;
    go(typed, chosen);
  }

  return (
    <dialog ref={dialog} className={css.form} aria-labelledby={id} onClose={close}>
      <form noValidate onSubmit={event => { event.preventDefault(); if (!busy) send(); }}>
        <h2 id={id}>{t("طلب إرجاع", "Ask for a return")}</h2>
        <fieldset aria-describedby={wrong?.at === "count" ? id + "wrong" : undefined}><legend>{t("كم قطعة تعيد؟", "How many pieces do you give back?")}</legend>
          {lines.map(({ line, left }) => {
            const item = bought.find(product => product.line === line);
            return (
              <label className={css.count} key={line}><span><bdi>{item ? (lang === "ar" ? item.nameAr : item.nameEn) : t("منتج", "Product")}</bdi> <small>{t(`من ${left}`, `of ${left}`)}</small></span>
                <input type="text" inputMode="numeric" maxLength={7} placeholder="0" value={typed.counts[line] ?? ""} aria-invalid={wrong?.at === "count" || undefined}
                  onChange={event => type({ counts: { ...typed.counts, [line]: event.target.value } })} /></label>
            );
          })}</fieldset>
        <fieldset aria-describedby={wrong?.at === "reason" ? id + "wrong" : undefined}><legend>{t("السبب", "Reason")}</legend>
          {reasons.map(name => <label className={css.choice} key={name}><input type="radio" name={id + "reason"} checked={typed.reason === name} onChange={() => type({ reason: name })} /><span>{t(...reasonWords[name])}</span></label>)}</fieldset>
        <label className={css.words}><span>{t("تفاصيل للمتجر (اختياري)", "Details for the store (optional)")}</span>
          <textarea rows={3} maxLength={1000} value={typed.words} onChange={event => type({ words: event.target.value })} /></label>
        <p className={css.wrong} id={id + "wrong"} role="alert">{wrong?.words}</p>
        <div className={css.buttons}>
          <button type="submit" className={css.main} aria-disabled={busy || undefined}>{busy ? t("جارٍ الإرسال…", "Sending…") : t("إرسال الطلب", "Send the request")}</button>
          <button type="button" className={css.other} onClick={close}>{t("رجوع", "Back")}</button>
        </div>
      </form>
    </dialog>
  );
}
