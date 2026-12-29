import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { FileText } from "lucide-react";
import type { DashboardProps } from "./contract";
import { formatQuoteTotal, parseQuoteQuantity, parseQuoteTotal } from "./factory-quote-values";
import styles from "./factory-quote-draft.module.css";

const copy = {
  ar: {
    start: "إعداد مسودة عرض سعر",
    editTitle: "مسودة عرض سعر",
    reviewTitle: "مسودة عرض سعر غير مرسلة",
    draftHint: "تبقى المسودة في هذه النافذة فقط وتُحذف عند إغلاقها.",
    sessionHint: "يمكنك متابعة هذه المسودة في علامة التبويب هذه خلال جلستك الحالية.",
    total: "إجمالي العرض (ر.س)",
    currency: "ر.س",
    quantity: "الكمية بالقطع",
    notes: "ملاحظات",
    optionalNotes: "ملاحظات (اختياري)",
    totalError: "أدخل إجماليًا موجبًا برقمين عشريين على الأكثر، دون فواصل الآلاف.",
    quantityError: "أدخل عددًا صحيحًا موجبًا دون فواصل الآلاف.",
    review: "مراجعة المسودة",
    edit: "تعديل المسودة",
    cancel: "إلغاء المسودة",
    back: "العودة إلى الطلب",
    backToList: "العودة إلى طلبات التصنيع",
    resume: "متابعة مسودة عرض السعر",
  },
  en: {
    start: "Prepare quote draft",
    editTitle: "Quote draft",
    reviewTitle: "Unsent quote draft",
    draftHint: "This draft is discarded when you close the request.",
    sessionHint: "You can resume this draft in this tab during your current session.",
    total: "Total quote amount (SAR)",
    currency: "SAR",
    quantity: "Quantity in units",
    notes: "Notes",
    optionalNotes: "Notes (optional)",
    totalError: "Enter a positive total with up to two decimal places and no thousands separators.",
    quantityError: "Enter a positive whole number with no thousands separators.",
    review: "Review draft",
    edit: "Edit draft",
    cancel: "Cancel draft",
    back: "Back to request",
    backToList: "Back to manufacturing requests",
    resume: "Resume quote draft",
  },
};

type DraftStep = "edit" | "review";
export type FactoryQuoteDraftState = {
  total: string;
  quantity: string;
  notes: string;
  tried: boolean;
  resumeStep: DraftStep | null;
};
export function hasQuoteDraftContent(draft: FactoryQuoteDraftState) {
  return Boolean(draft.total.trim() || draft.quantity.trim() || draft.notes.trim());
}

const emptyDraft: FactoryQuoteDraftState = { total: "", quantity: "", notes: "", tried: false, resumeStep: null };
type Step = "start" | DraftStep;
export default function FactoryQuoteDraft({ lang, readable, recheck, onPreparingChange, memory, onBackToList }: Pick<DashboardProps, "lang"> & {
  readable: boolean;
  recheck: () => Promise<boolean>;
  onPreparingChange?: (preparing: boolean) => void;
  onBackToList?: () => void;
  memory?: {
    draft: FactoryQuoteDraftState | undefined;
    save: (draft: FactoryQuoteDraftState | null) => void;
  };
}) {
  const text = copy[lang];
  const id = useId();
  const [step, setStep] = useState<Step>("start");
  const [localDraft, setLocalDraft] = useState<FactoryQuoteDraftState | null>(null);
  const draft = (memory ? memory.draft : localDraft) ?? emptyDraft;
  const saveDraft = memory?.save ?? setLocalDraft;
  const [checking, setChecking] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const total = useRef<HTMLInputElement>(null);
  const quantity = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef<Step | null>(null);
  const mounted = useRef(false);
  const attempt = useRef(0);
  const totalHalalas = parseQuoteTotal(draft.total);
  const units = parseQuoteQuantity(draft.quantity);
  const invalidTotal = draft.tried && totalHalalas === null;
  const invalidQuantity = draft.tried && units === null;

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (!readable || focusNext.current !== step) return;
    focusNext.current = null;
    if (step === "edit") total.current?.focus();
    else if (step === "review") reviewHeading.current?.focus();
    else start.current?.focus();
  }, [readable, step]);

  function discard() {
    attempt.current++;
    returnToRequest();
    saveDraft(null);
  }

  function returnToRequest() {
    focusNext.current = "start";
    setChecking(false);
    setStep("start");
    onPreparingChange?.(false);
  }

  useEffect(() => {
    if (!readable || (step === "start" && !draft.resumeStep)) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void recheck();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [readable, recheck, step, draft.resumeStep]);

  async function advance(next: DraftStep) {
    if (checking) return;
    const current = ++attempt.current;
    setChecking(true);
    const allowed = await recheck();
    if (!mounted.current || current !== attempt.current) return;
    setChecking(false);
    if (allowed) {
      saveDraft({ ...draft, tried: draft.tried || next === "review", resumeStep: next });
      focusNext.current = next;
      setStep(next);
      onPreparingChange?.(true);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (checking) return;
    if (totalHalalas !== null && units !== null) {
      void advance("review");
      return;
    }
    saveDraft({ ...draft, tried: true });
    if (totalHalalas === null) total.current?.focus();
    else quantity.current?.focus();
  }

  if (!readable) return null;

  const cancel = (
    <button className={styles.secondary} type="button" onClick={discard}>
      {text.cancel}
    </button>
  );

  return (
    <div className={styles.draft} data-factory-protected>
      {step === "start" && (
        <button ref={start} className={styles.primary} type="button" data-testid="factory-quote-start"
          aria-disabled={checking} onClick={() => void advance(draft.resumeStep ?? "edit")}>
          <FileText aria-hidden="true" /> {draft.resumeStep ? text.resume : text.start}
        </button>
      )}
      {step !== "start" && (onPreparingChange || onBackToList) && (
        <div className={styles.actions}>
          <button className={styles.secondary} type="button" aria-disabled={checking}
            onClick={() => { if (!checking) returnToRequest(); }}>
            {text.back}
          </button>
          {onBackToList && (
            <button className={styles.secondary} type="button" onClick={onBackToList}>{text.backToList}</button>
          )}
        </div>
      )}
      {step === "edit" && (
        <form className={styles.form} aria-labelledby={id + "-edit"} onSubmit={submit} noValidate>
          <h2 id={id + "-edit"}>{text.editTitle}</h2>
          <p>{memory ? text.sessionHint : text.draftHint}</p>
          <div className={styles.numbers}>
            <div className={styles.field}>
              <label htmlFor={id + "-total"}>{text.total}</label>
              <input ref={total} id={id + "-total"} dir="ltr" inputMode="decimal" autoComplete="off"
                value={draft.total} readOnly={checking} required aria-invalid={invalidTotal}
                aria-describedby={invalidTotal ? id + "-total-error" : undefined}
                onChange={event => saveDraft({ ...draft, total: event.target.value })} />
              {invalidTotal && <p id={id + "-total-error"} className={styles.error} role="alert">{text.totalError}</p>}
            </div>
            <div className={styles.field}>
              <label htmlFor={id + "-quantity"}>{text.quantity}</label>
              <input ref={quantity} id={id + "-quantity"} dir="ltr" inputMode="numeric" autoComplete="off"
                value={draft.quantity} readOnly={checking} required aria-invalid={invalidQuantity}
                aria-describedby={invalidQuantity ? id + "-quantity-error" : undefined}
                onChange={event => saveDraft({ ...draft, quantity: event.target.value })} />
              {invalidQuantity && <p id={id + "-quantity-error"} className={styles.error} role="alert">{text.quantityError}</p>}
            </div>
          </div>
          <div className={styles.field}>
            <label htmlFor={id + "-notes"}>{text.optionalNotes}</label>
            <textarea id={id + "-notes"} dir="auto" rows={3} autoComplete="off"
              value={draft.notes} readOnly={checking}
              onChange={event => saveDraft({ ...draft, notes: event.target.value })} />
          </div>
          <div className={styles.actions}>
            <button className={styles.primary} type="submit" aria-disabled={checking}>{text.review}</button>
            {cancel}
          </div>
        </form>
      )}
      {step === "review" && totalHalalas !== null && units !== null && (
        <section className={styles.form} aria-labelledby={id + "-review"}>
          <h2 id={id + "-review"} ref={reviewHeading} tabIndex={-1}>{text.reviewTitle}</h2>
          <dl>
            <div>
              <dt>{text.total}</dt>
              <dd><bdi dir="ltr">{formatQuoteTotal(totalHalalas, lang)}</bdi> {text.currency}</dd>
            </div>
            <div>
              <dt>{text.quantity}</dt>
              <dd><bdi dir="ltr">{new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-arab" : "en").format(units)}</bdi></dd>
            </div>
            {draft.notes.trim() && <div className={styles.notes}><dt>{text.notes}</dt><dd dir="auto">{draft.notes}</dd></div>}
          </dl>
          <div className={styles.actions}>
            <button className={styles.primary} type="button" aria-disabled={checking} onClick={() => void advance("edit")}>
              {text.edit}
            </button>
            {cancel}
          </div>
        </section>
      )}
    </div>
  );
}
