"use client";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { mayQuote, offerWords, quoteOf, readQuote, requestAddress, requestTitle } from "../../lib/factory-requests";
import { countUnits, shown } from "../../lib/factories";
import type { Batch, FactoryRequest } from "../../lib/server/manufacturing";
import { day, money } from "../../lib/supplier-orders";
import { today } from "../../lib/supplier-quotes";
import { FactoryNotice } from "./factory-frame";
import { Field, FormEnd, Handover, Plan, send, type Form } from "./production-steps";
import { BatchCard, Facts, FormBox, History, SpecificationCard, StepSaid, useSteps } from "./supplier-requests";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import css from "./supplier-requests.module.css";

type Asking = { kind: "quote" | "reject" } | { kind: "plan"; batch: Batch | null } | { kind: "handover"; batch: Batch };

/** F003 and the steps of production: one request as its factory sees it. */
export function FactoryRequestPage({ lang, owner, store, back, request: given, rights }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string; back: string; request: FactoryRequest; rights: { quote: boolean; reject: boolean; plan: boolean; progress: boolean; handover: boolean };
}) {
  const [request, setRequest] = useState(given), [asking, setAsking] = useState<Asking | null>(null), t = (ar: string, en: string) => lang === "ar" ? ar : en, here = requestAddress(store, given.id);
  const steps = useSteps<FactoryRequest>({ lang, owner, side: "factory", store, id: given.id, took(now) {
    // Somebody who may do a step and not read gets only a short answer.
    if (now?.specification) setRequest(now); else location.reload();
  } });
  if (steps.other) return <FactoryNotice lang={lang} kind="other" title={requestTitle} />;
  const { status, trader, quote, batches, unplanned } = request, locked = !!steps.open || !!steps.working || undefined, Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const ask = (next: Asking) => { if (!locked) { steps.clear(); setAsking(next); } }, now = (action: string, revision: string, fields?: Record<string, unknown>) => { if (!locked) void steps.take(action, revision, fields); };
  const form: Form = { lang, steps, here, close: () => setAsking(null) }, toPlan = ["accepted", "production"].includes(status) && !!unplanned;
  const button = (words: string, act: () => void, look = quotes.line) => <button type="button" className={look} aria-disabled={locked} onClick={act}>{words}</button>;
  return (
    <div className={shared.page}>
      <div className={css.top}><a className={shared.act} href={back} aria-label={t("كل الطلبات", "All requests")}><Back size={18} strokeWidth={1.5} aria-hidden="true" /></a>
        <h1>{requestTitle[lang]} <bdi>#{request.number}</bdi></h1><span className={shared.pill + " " + css.pill} data-tone={status}>{t(...offerWords[status])}</span></div>
      {!asking && <StepSaid lang={lang} steps={steps} again={() => void steps.again()} here={here} />}
      <div className={css.parts}>
        <div className={css.main}>
          {quote && <section className={quotes.card}><div className={quotes.cardHead}><h2>{t("عرض السعر", "The quote")}</h2></div>
            <Facts facts={[[t("السعر الإجمالي", "Total price"), money(quote.totalMinor, lang)], [t("الكمية المتفق عليها", "Quantity in the quote"), countUnits(quote.quantity, lang)], [t("تاريخ الجاهزية", "Ready on"), day(quote.readyOn, lang)],
              [t("العرض صالح حتى", "Quote valid until"), status === "quoted" && quote.validUntil ? day(quote.validUntil, lang) : null], [t("الموعد المخطط", "Planned for"), request.plannedOn && request.plannedOn !== quote.readyOn ? day(request.plannedOn, lang) : null],
              [t("لم يُخطط بعد", "Not planned yet"), status !== "completed" && unplanned ? countUnits(unplanned, lang) : null], [t("ملاحظات العرض", "Notes of the quote"), quote.notes]]} />
            {batches.map(batch => <BatchCard key={batch.id} lang={lang} batch={batch} step={one => rights.progress && nextStep(batch) === one.number && (one.startedAt
              ? button(t("إنهاء المرحلة", "Finish the step"), () => now("finish", batch.revision, { batch: batch.id, step: one.number })) : button(t("بدء المرحلة", "Start the step"), () => now("start", batch.revision, { batch: batch.id, step: one.number })))}>
              {batch.status === "planned" && rights.plan && button(t("تعديل الخطة", "Change the plan"), () => ask({ kind: "plan", batch }))}
              {batch.status === "ready" && rights.handover && button(t("تسليم الدفعة", "Hand over the batch"), () => ask({ kind: "handover", batch }), quotes.main)}</BatchCard>)}</section>}
          <SpecificationCard lang={lang} store={store} specification={request.specification} />
        </div>
        <div className={css.side}>
          {(mayQuote(status) && (rights.quote || rights.reject) || toPlan && rights.plan) && <section className={quotes.card}>
            {mayQuote(status) && rights.quote && button(status === "quoted" ? t("تعديل العرض", "Change the quote") : t("إنشاء عرض سعر", "Create quote"), () => ask({ kind: "quote" }), quotes.main)}
            {status === "new" && rights.quote && button(t("بدء المراجعة", "Start the review"), () => now("review", request.revision))}
            {status === "review" && rights.quote && button(t("جاهز للتسعير", "Ready to price"), () => now("ready", request.revision))}
            {toPlan && rights.plan && button(t("خطة إنتاج جديدة", "New production plan"), () => ask({ kind: "plan", batch: null }), quotes.main)}
            {mayQuote(status) && rights.reject && button(t("رفض الطلب", "Reject request"), () => ask({ kind: "reject" }), quotes.second)}</section>}
          <section className={quotes.card}><div className={quotes.cardHead}><h2><bdi>{shown(trader?.name, lang) || t("تاجر بلا اسم منشور", "Trader without a public name")}</bdi></h2></div>
            <Facts facts={[[t("المدينة", "City"), shown(trader?.city, lang)], [t("تاريخ الطلب", "Request date"), day(request.sentAt, lang)], [t("الحد الأدنى لمصنعك", "Your minimum (MOQ)"), countUnits(request.factory.minimumUnits, lang)], [t("سبب الاعتذار", "Why you declined"), request.reason]]} /></section>
          <History lang={lang} lines={request.timeline} />
        </div>
      </div>
      {asking?.kind === "quote" && <Quote {...form} request={request} />}
      {asking?.kind === "reject" && <Reject {...form} revision={request.revision} />}
      {asking?.kind === "plan" && <Plan {...form} batch={asking.batch} request={request} />}
      {asking?.kind === "handover" && <Handover {...form} batch={asking.batch} />}
    </div>
  );
}
/** The one step that can be started or finished now: they go one after the other. */
const nextStep = ({ status, steps }: Batch) => ["planned", "started"].includes(status) ? steps.find(({ finishedAt }) => !finishedAt)?.number : undefined;

function Quote({ request, ...form }: Form & { request: FactoryRequest }) {
  const { lang, steps } = form, t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [filled, setFilled] = useState(() => quoteOf(request)), edit = (change: Partial<typeof filled>) => { setFilled(now => ({ ...now, ...change })); steps.clear(); };
  return (
    <FormBox title={request.status === "quoted" ? t("تعديل العرض", "Change the quote") : t("عرض سعر جديد", "New quote")} close={form.close}>
      <p className={quotes.hint}>{t(`طلب التاجر ${countUnits(request.specification.quantity ?? 0, "ar")}. السعر للكمية كلها.`, `The trader asked for ${countUnits(request.specification.quantity ?? 0, "en")}. The price is for the whole quantity.`)}</p>
      <div className={quotes.terms}>
        <Field lang={lang} steps={steps} name="quantity" label={t("الكمية", "Quantity")} unit={t("قطعة", "pieces")} input={given => <input {...given} inputMode="numeric" autoComplete="off" maxLength={10} value={filled.quantity} onChange={event => edit({ quantity: event.target.value })} />} />
        <Field lang={lang} steps={steps} name="totalMinor" label={t("السعر الإجمالي", "Total price")} unit={t("ر.س", "SAR")} input={given => <input {...given} inputMode="decimal" autoComplete="off" maxLength={16} value={filled.total} onChange={event => edit({ total: event.target.value })} />} />
        <Field lang={lang} steps={steps} name="readyOn" label={t("تاريخ الجاهزية", "Ready on")} input={given => <input {...given} type="date" min={today()} value={filled.readyOn} onChange={event => edit({ readyOn: event.target.value })} />} />
        <Field lang={lang} steps={steps} wide name="notes" label={t("ملاحظات (اختياري)", "Notes (optional)")} input={given => <textarea {...given} rows={3} maxLength={2000} value={filled.notes} onChange={event => edit({ notes: event.target.value })} />} /></div>
      <FormEnd {...form} yes={t("إرسال العرض", "Send the quote")} save={() => void send(form, "quote", request.revision, readQuote(filled))} />
    </FormBox>
  );
}

function Reject({ revision, ...form }: Form & { revision: string }) {
  const { lang, steps } = form, t = (ar: string, en: string) => lang === "ar" ? ar : en, [reason, setReason] = useState("");
  return (
    <FormBox title={t("رفض هذا الطلب؟", "Reject this request?")} close={form.close}>
      <p className={quotes.hint}>{t("يرى التاجر السبب، ولا يمكن التراجع بعد ذلك.", "The trader sees the reason, and this cannot be undone.")}</p>
      <div className={quotes.terms}><Field lang={lang} steps={steps} wide name="reason" label={t("السبب", "Reason")} input={given => <textarea {...given} rows={3} maxLength={500} value={reason} onChange={event => { setReason(event.target.value); steps.clear(); }} />} /></div>
      <FormEnd {...form} red yes={t("رفض الطلب", "Reject request")} save={() => void send(form, "reject", revision, reason.trim() ? { fields: { reason: reason.trim() } } : { errors: { reason: "required" } })} />
    </FormBox>
  );
}
