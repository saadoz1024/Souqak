"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import type { Locale } from "../../lib/catalog";
import { forAccount } from "../../lib/for-account";
import type { Batch, SupplierRequest } from "../../lib/server/manufacturing";
import { day, money } from "../../lib/supplier-format";
import { daysWords, type Offer, type Quote } from "../../lib/supplier-quotes";
import css from "./agreement-review.module.css";

type Binding = { lang: Locale; account: string; address: string; back: string; mayAct: boolean };
type Command = { key: string; action: string; revision: string };
type Answer<T> = { result: T } | { error: string };
const words = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

async function request<T>(address: string, account: string, body?: Command): Promise<Answer<T>> {
  try {
    const reply = await fetch(address, {
      cache: "no-store",
      headers: { ...forAccount(account), ...(body && { "Content-Type": "application/json" }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    const answer = await reply.json();
    if (reply.ok && answer.result) return { result: answer.result };
    if (!reply.ok && typeof answer.error === "string") return { error: answer.error };
  } catch {
    // A request may have reached the server before the connection was interrupted.
  }
  return { error: body ? "unconfirmed" : "unavailable" };
}

export function ReviewPage({ lang, children }: { lang: Locale; children: React.ReactNode }) {
  return <div className={css.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>{children}</div>;
}

function QuoteTerms({ offer, lang }: { offer: Offer; lang: Locale }) {
  const t = words(lang);
  const amount = (minor: number | null) => minor === null ? "—" : <bdi>{money(minor, lang)}</bdi>;
  return <>
    <dl className={css.facts}>
      <div><dt>{t("الإصدار", "Version")}</dt><dd>{offer.version}</dd></div>
      {offer.sentAt && <div><dt>{t("تاريخ الإرسال", "Sent on")}</dt><dd>{day(offer.sentAt, lang)}</dd></div>}
      <div><dt>{t("مدة التسليم", "Delivery window")}</dt><dd>{offer.deliveryDaysMin === null || offer.deliveryDaysMax === null
        ? "—" : daysWords(offer.deliveryDaysMin, offer.deliveryDaysMax, lang)}</dd></div>
      <div><dt>{t("صالح حتى", "Valid until")}</dt><dd>{offer.validUntil ? day(offer.validUntil, lang) : "—"}</dd></div>
    </dl>
    <ul className={css.lines}>{offer.lines.map(line => <li key={JSON.stringify([line.productId, line.optionId])}>
      <span>{lang === "ar" ? line.nameAr : line.nameEn} {lang === "ar" ? line.optionAr : line.optionEn}</span>
      <bdi>{line.quantity} × {line.unitPriceMinor === null ? "—" : money(line.unitPriceMinor, lang)}</bdi>
    </li>)}</ul>
    <dl className={css.facts}>
      <div><dt>{t("إجمالي المنتجات", "Items subtotal")}</dt><dd>{amount(offer.subtotalMinor)}</dd></div>
      <div><dt>{t("الشحن", "Shipping")}</dt><dd>{amount(offer.shippingMinor)}</dd></div>
      <div><dt>{t("الخصم", "Discount")}</dt><dd>{amount(offer.discountMinor ? -offer.discountMinor : offer.discountMinor)}</dd></div>
      <div><dt>{t("الإجمالي", "Total")}</dt><dd>{amount(offer.totalMinor)}</dd></div>
    </dl>
    {offer.notes && <p className={css.note}>{offer.notes}</p>}
  </>;
}

export function VendorQuoteReview({ initial, lang, account, address, back, mayAct }: Binding & { initial: Quote }) {
  const t = words(lang);
  const [quote, setQuote] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState<Command | null>(null);
  const [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [current, ...earlier] = quote.offers;

  async function reload() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const answer = await request<{ quote: Quote }>(address, account);
    lock.current = false;
    setBusy(false);
    if ("error" in answer || !answer.result.quote) {
      setMessage(t("تعذّر تحميل العرض. حاول مرة أخرى.", "Couldn’t load the quote. Try again."));
      return;
    }
    setQuote(answer.result.quote);
    setStale(false);
    setMessage(t("تم تحميل الشروط الحالية. راجعها قبل القبول.", "Current terms loaded. Review them before accepting."));
    heading.current?.focus();
  }

  async function accept() {
    if (lock.current || stale || !mayAct || quote.status !== "offered") return;
    confirm.current?.close();
    lock.current = true;
    setBusy(true);
    const attempt = pending ?? { action: "accept", key: crypto.randomUUID(), revision: quote.revision };
    const answer = await request<{ quote: Quote }>(address, account, attempt);
    lock.current = false;
    setBusy(false);
    if ("result" in answer && answer.result.quote) {
      setQuote(answer.result.quote);
      setPending(null);
      setMessage(t("تم قبول العرض وإنشاء طلب التوريد.", "Quote accepted and supplier order created."));
    } else if ("error" in answer && answer.error === "unconfirmed") {
      setPending(attempt);
      setMessage(t("تعذّر تأكيد النتيجة. أعد محاولة القبول نفسها.", "The result could not be confirmed. Retry the same acceptance."));
    } else {
      setPending(null);
      setStale(true);
      setMessage("error" in answer && answer.error === "stale"
        ? t("تغيّرت شروط العرض. حمّل الشروط الجديدة وراجعها قبل القبول.", "The terms changed. Load and review the new terms before accepting.")
        : t("تعذّر قبول العرض. أعد تحميله وتحقق من صلاحيتك.", "Couldn’t accept the quote. Reload it and check your access."));
    }
  }

  return <section className={css.card}>
    <a href={back}>{t("العودة إلى عروض الأسعار", "Back to quotes")}</a>
    <h1 ref={heading} tabIndex={-1}>{t("مراجعة عرض السعر", "Review quote")} <bdi>{quote.number}</bdi></h1>
    {current ? <QuoteTerms offer={current} lang={lang} /> : <p>{t("لا يوجد عرض مرسل بعد.", "No offer has been sent yet.")}</p>}
    {earlier.map(offer => <details key={offer.version}>
      <summary>{t("عرض سابق", "Previous offer")} · {t("الإصدار", "Version")} {offer.version}</summary>
      <QuoteTerms offer={offer} lang={lang} />
    </details>)}
    {quote.orderId && <p>{t("طلب التوريد", "Supplier order")} <bdi>{quote.orderId}</bdi></p>}
    {mayAct && quote.status === "offered" && <p>{t("قبول العرض ينشئ طلب توريد.", "Accepting this quote creates a supplier order.")}</p>}
    <p role="status">{message || (quote.status === "expired" ? t("انتهت صلاحية العرض.", "This offer expired.") : "")}</p>
    <div className={css.actions}>
      {mayAct && quote.status === "offered" && current && <button type="button" className={css.primary}
        disabled={busy || stale} onClick={() => confirm.current?.showModal()}>
        {pending ? t("إعادة محاولة القبول", "Retry acceptance") : current.version > 1 ? t("قبول العرض المعدّل", "Accept revised quote") : t("قبول العرض", "Accept quote")}
      </button>}
      <button type="button" disabled={busy || !!pending} onClick={reload}>{t("تحميل الشروط الحالية", "Load current terms")}</button>
    </div>
    <dialog ref={confirm} className={css.dialog} aria-labelledby="confirm-quote-title">
      <h2 id="confirm-quote-title">{t("تأكيد قبول العرض", "Confirm quote acceptance")}</h2>
      <p>{t("سيؤدي قبول هذا الإصدار إلى إنشاء طلب توريد.", "Accepting this version creates a supplier order.")}</p>
      <div className={css.actions}>
        <button type="button" onClick={() => confirm.current?.close()}>{t("إلغاء", "Cancel")}</button>
        <button type="button" className={css.primary} onClick={accept}>{t("قبول العرض وإنشاء الطلب", "Accept quote and create order")}</button>
      </div>
    </dialog>
  </section>;
}

type Receipt = Command & { batch: string; accepted: number; damaged: number };
type ProductionBinding = Binding & { refresh: (value: SupplierRequest) => void; lock: RefObject<boolean> };

function BatchReceipt({ batch, lang, account, address, mayAct, refresh, lock }: ProductionBinding & { batch: Batch }) {
  const t = words(lang);
  const [accepted, setAccepted] = useState("");
  const [damaged, setDamaged] = useState("");
  const [pending, setPending] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [blocked, setBlocked] = useState(false);
  const confirm = useRef<HTMLDialogElement>(null);
  const handed = batch.handed;
  const total = Number(accepted) + Number(damaged);
  const over = handed !== null && total > handed;
  const active = mayAct && batch.status === "handed_over" && handed !== null;
  const recorded = batch.status === "received";

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!over && !blocked) confirm.current?.showModal();
  }

  async function receive() {
    if (!active || over || blocked || lock.current) return;
    confirm.current?.close();
    lock.current = true;
    setBusy(true);
    const attempt = pending ?? {
      key: crypto.randomUUID(), action: "receive", revision: batch.revision, batch: batch.id,
      accepted: Number(accepted), damaged: Number(damaged),
    };
    const answer = await request<SupplierRequest>(address, account, attempt);
    if ("result" in answer) {
      refresh(answer.result);
      setPending(null);
      setMessage(t("تم تسجيل الاستلام.", "Receipt recorded."));
    } else if (answer.error === "unconfirmed") {
      setPending(attempt);
      setMessage(t("تعذّر تأكيد النتيجة. أعد محاولة التسجيل نفسها.", "The result could not be confirmed. Retry the same receipt."));
    } else if (answer.error === "stale" || answer.error === "status") {
      setPending(null);
      setBlocked(true);
      const latest = await request<SupplierRequest>(address, account);
      if ("result" in latest) {
        refresh(latest.result);
        setBlocked(false);
      }
      setMessage(t("تغيّرت الدفعة. راجع البيانات الحالية قبل تأكيد الاستلام.", "The batch changed. Review the current details before confirming receipt."));
    } else {
      setPending(null);
      setMessage(t("تعذّر تسجيل الاستلام. راجع الكميات وصلاحيتك.", "Couldn’t record receipt. Check the quantities and your access."));
    }
    lock.current = false;
    setBusy(false);
  }

  return <section className={css.card}>
    <h2>{t("الدفعة", "Batch")} {batch.number}</h2>
    {handed !== null && <p>{t("الوحدات المسلّمة", "Units handed over")} <bdi>{handed}</bdi></p>}
    {recorded && <dl className={css.facts}>
      <div><dt>{t("المقبول", "Accepted")}</dt><dd>{batch.accepted}</dd></div>
      <div><dt>{t("التالف", "Damaged")}</dt><dd>{batch.damaged}</dd></div>
      <div><dt>{t("الناقص", "Missing")}</dt><dd>{batch.missing}</dd></div>
    </dl>}
    {!recorded && handed === null && <p>{t("لم تُسلّم الدفعة بعد.", "This batch has not been handed over.")}</p>}
    {active && <form onSubmit={review}>
      <div className={css.facts}>
        <label>{t("الوحدات المقبولة", "Accepted units")}<input type="number" min={0} max={handed} step={1}
          required value={accepted} disabled={busy || !!pending} onChange={event => setAccepted(event.target.value)} /></label>
        <label>{t("الوحدات التالفة", "Damaged units")}<input type="number" min={0} max={handed} step={1}
          required value={damaged} disabled={busy || !!pending} onChange={event => setDamaged(event.target.value)} /></label>
      </div>
      {over && <p role="alert">{t("مجموع المقبول والتالف يتجاوز الوحدات المسلّمة.", "Accepted and damaged units exceed the units handed over.")}</p>}
      <button type="submit" className={css.primary} disabled={busy || over || blocked}>
        {pending ? t("إعادة محاولة التسجيل", "Retry receipt") : t("تأكيد استلام الدفعة", "Confirm batch receipt")}
      </button>
    </form>}
    <p role="status">{message}</p>
    <dialog ref={confirm} className={css.dialog} aria-labelledby={batch.id}>
      <h2 id={batch.id}>{t("تسجيل استلام الدفعة", "Record batch receipt")}</h2>
      <p>{t("المقبول", "Accepted")} {accepted} · {t("التالف", "Damaged")} {damaged}</p>
      <div className={css.actions}>
        <button type="button" onClick={() => confirm.current?.close()}>{t("إلغاء", "Cancel")}</button>
        <button type="button" className={css.primary} onClick={receive}>{t("تسجيل الاستلام", "Record receipt")}</button>
      </div>
    </dialog>
  </section>;
}

export function SupplierReceiptReview({ initial, ...binding }: Binding & { initial: SupplierRequest }) {
  const { lang, back } = binding;
  const t = words(lang);
  const [current, setCurrent] = useState(initial);
  const lock = useRef(false);
  const agreement = current.offers.find(offer => ["accepted", "production", "completed"].includes(offer.status));
  return <>
    <section className={css.card}>
      <a href={back}>{t("العودة إلى اتفاقيات التصنيع", "Back to manufacturing agreements")}</a>
      <h1>{t("استلام الإنتاج", "Production receipt")} <bdi>{current.number}</bdi></h1>
      {agreement ? <>
        <p>{agreement.factory.name[lang]}</p>
        {agreement.remainingUnits !== undefined && <p>{t("الوحدات المتبقية في الاتفاقية", "Units remaining on the agreement")} <bdi>{agreement.remainingUnits}</bdi></p>}
        {agreement.shortUnitsStayOwed !== undefined && <p>{agreement.shortUnitsStayOwed
          ? t("تظل الوحدات الناقصة أو التالفة مستحقة.", "Missing or damaged units remain owed.")
          : t("يُغلق مقدار الدفعة عند تسجيل الاستلام.", "Recording receipt settles the batch quantity.")}</p>}
      </> : <p>{t("لا توجد اتفاقية إنتاج لهذا الطلب.", "This request has no production agreement.")}</p>}
    </section>
    {agreement?.batches.map(batch => <BatchReceipt key={batch.id} {...binding} batch={batch} refresh={setCurrent} lock={lock} />)}
  </>;
}
