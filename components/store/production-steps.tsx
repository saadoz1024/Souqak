"use client";
import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import { errorWords, mostSteps, planOf, readHandover, readPlan, type PlanStep } from "../../lib/factory-requests";
import { countUnits } from "../../lib/factories";
import type { Batch, FactoryRequest } from "../../lib/server/manufacturing";
import { FormBox, StepSaid, useSteps } from "./supplier-requests";
import css from "./production-steps.module.css";
import quotes from "./supplier-quotes.module.css";

export type Steps = ReturnType<typeof useSteps<FactoryRequest>>;
/** What every form over a request needs. */
export type Form = { lang: Locale; steps: Steps; here: string; close: () => void };
type Given = { id: string; disabled: boolean; "aria-invalid"?: true; "aria-describedby"?: string };

/** One field with its own error. `name` is the name that the server uses for it. */
export function Field({ lang, steps, name, label, unit, wide, input }: { lang: Locale; steps: Steps; name: string; label: string; unit?: string; wide?: boolean; input: (given: Given) => ReactNode }) {
  const error = steps.errors[name], given: Given = { id: name, disabled: !!steps.open || !!steps.working, ...(error && { "aria-invalid": true as const, "aria-describedby": name + "-error" }) };
  return <div className={wide ? quotes.wide : undefined}><label htmlFor={name}>{label}</label>{wide ? input(given) : <span className={quotes.box}>{input(given)}{unit && <span className={quotes.unit}>{unit}</span>}</span>}
    {error && <p id={name + "-error"} className={quotes.error}>{errorWords(error, lang)}</p>}</div>;
}

/** Shows what is wrong, or takes the step and closes the form. */
export async function send({ steps, close }: Form, action: string, revision: string, read: ReturnType<typeof readPlan>) {
  if ("errors" in read) {
    steps.setErrors(read.errors);
    setTimeout(() => document.querySelector<HTMLElement>("dialog[open] [aria-invalid]")?.focus());
  } else if (await steps.take(action, revision, read.fields)) close();
}
export function FormEnd({ lang, steps, here, close, yes, save, red }: Form & { yes: string; save: () => void; red?: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return <><StepSaid lang={lang} steps={steps} again={() => void steps.again().then(done => done && close())} here={here} />
    <div className={quotes.buttons}><button type="button" className={quotes.second} data-safe onClick={close}>{t("رجوع", "Go back")}</button>
      <button type="button" className={quotes.main + (red ? " " + css.red : "")} aria-disabled={!!steps.open || !!steps.working || undefined} onClick={save}>{steps.working ? t("جارٍ الحفظ…", "Saving…") : yes}</button></div></>;
}

/** The steps of one batch, new or changed while nothing of it has started. */
export function Plan({ batch, request, ...form }: Form & { batch: Batch | null; request: FactoryRequest }) {
  const { lang, steps } = form, t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [plan, setPlan] = useState(() => planOf(batch, request.unplanned ?? 0, lang));
  const edit = (change: Partial<typeof plan>) => { setPlan(now => ({ ...now, ...change })); steps.clear(); };
  const change = (at: number, fields: Partial<PlanStep>) => edit({ steps: plan.steps.map((one, n) => n === at ? { ...one, ...fields } : one) });
  const text = (n: number, field: keyof PlanStep, most?: number) => (given: Given) => <input {...given} type={most ? "text" : "date"} maxLength={most} value={plan.steps[n]![field]} onChange={event => change(n, { [field]: event.target.value })} />;
  return (
    <FormBox title={batch ? t(`تعديل خطة الدفعة ${batch.number}`, `Change the plan of batch ${batch.number}`) : t("خطة إنتاج جديدة", "New production plan")} close={form.close}>
      <div className={quotes.terms}><Field lang={lang} steps={steps} name="quantity" label={t("الكمية", "Quantity")} unit={t("قطعة", "pieces")} input={given => <input {...given} inputMode="numeric" autoComplete="off" maxLength={10} value={plan.quantity} onChange={event => edit({ quantity: event.target.value })} />} /></div>
      {plan.steps.map((_, n) => <fieldset key={n} className={quotes.terms + " " + css.step}><legend>{t(`المرحلة ${n + 1}`, `Step ${n + 1}`)}</legend>
        <Field lang={lang} steps={steps} name={`steps.${n}.name`} label={t("اسم المرحلة", "Step name")} input={text(n, "name", 120)} /><Field lang={lang} steps={steps} name={`steps.${n}.line`} label={t("خط الإنتاج (اختياري)", "Production line (optional)")} input={text(n, "line", 60)} />
        <Field lang={lang} steps={steps} name={`steps.${n}.startsOn`} label={t("تاريخ البدء", "Start date")} input={text(n, "startsOn")} /><Field lang={lang} steps={steps} name={`steps.${n}.endsOn`} label={t("تاريخ الانتهاء", "End date")} input={text(n, "endsOn")} />
        {plan.steps.length > 1 && <button type="button" className={css.quiet} onClick={() => edit({ steps: plan.steps.filter((_, at) => at !== n) })}><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />{t(`حذف المرحلة ${n + 1}`, `Remove step ${n + 1}`)}</button>}</fieldset>)}
      {plan.steps.length < mostSteps && <button type="button" className={css.quiet} onClick={() => edit({ steps: [...plan.steps, { name: "", line: "", startsOn: plan.steps.at(-1)?.endsOn ?? "", endsOn: "" }] })}><Plus size={16} strokeWidth={1.5} aria-hidden="true" />{t("إضافة مرحلة", "Add a step")}</button>}
      <FormEnd {...form} yes={t("حفظ الخطة", "Save the plan")} save={() => void send(form, "plan", (batch ?? request).revision, readPlan(plan, batch, lang))} />
    </FormBox>
  );
}

export function Handover({ batch, ...form }: Form & { batch: Batch }) {
  const { lang, steps } = form, t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [filled, setFilled] = useState({ quantity: String(batch.quantity), notes: "" }), edit = (change: Partial<typeof filled>) => { setFilled(now => ({ ...now, ...change })); steps.clear(); };
  return (
    <FormBox title={t("كم قطعة تُسلّم؟", "How many pieces do you hand over?")} close={form.close}>
      <p className={quotes.hint}>{t(`في هذه الدفعة ${countUnits(batch.quantity, "ar")}. يؤكد التاجر ما استلمه.`, `This batch has ${countUnits(batch.quantity, "en")}. The trader confirms what arrived.`)}</p>
      <div className={quotes.terms}><Field lang={lang} steps={steps} name="quantity" label={t("الكمية", "Quantity")} unit={t("قطعة", "pieces")} input={given => <input {...given} inputMode="numeric" autoComplete="off" maxLength={10} value={filled.quantity} onChange={event => edit({ quantity: event.target.value })} />} />
        <Field lang={lang} steps={steps} wide name="notes" label={t("ملاحظات (اختياري)", "Notes (optional)")} input={given => <textarea {...given} rows={3} maxLength={2000} value={filled.notes} onChange={event => edit({ notes: event.target.value })} />} /></div>
      <FormEnd {...form} yes={t("تسليم الدفعة", "Hand over the batch")} save={() => void send(form, "handover", batch.revision, readHandover(batch, filled))} />
    </FormBox>
  );
}
