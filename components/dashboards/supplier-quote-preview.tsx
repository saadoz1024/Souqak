"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { QuotePreview, PreviewEdit, PreviewResult } from "../../lib/supplier-quote-preview-contract.ts";
import { createSupplierPreviewClient, halalasToSar, quoteQuantity, sarToHalalas } from "./supplier-quote-preview-client.ts";
import styles from "./supplier-quote-preview.module.css";

const labels = {
  ar: {
    title: "معاينة عرض السعر", open: "فتح معاينة عرض السعر", close: "إغلاق المعاينة",
    disclaimer: "معاينة توضيحية. لا يتم الحفظ أو الإرسال.",
    checking: "جارٍ التحقق من إذن المعاينة…",
    denied: "لم تعد المعاينة متاحة.", failed: "تعذر التحقق من المعاينة. أغلق التفاصيل وافتحها مجددًا.",
    qty: "الكمية", price: "سعر الوحدة (ر.س)", currency: "ر.س", lineTotal: "إجمالي البند",
    total: "الإجمالي", calculate: "حساب الإجمالي", busy: "جارٍ الحساب…",
    missing: "السعر غير متوفر", missingHelp: "أدخل أسعار الوحدات الناقصة لحساب الإجمالي.",
    dirty: "احسب الإجمالي لتحديث المعاينة.", overflow: "الإجمالي كبير جدًا. خفّض الكمية أو السعر.",
    invalid: "تحقق من الكميات والأسعار.", qtyError: "أدخل عددًا صحيحًا موجبًا.",
    priceError: "أدخل سعرًا من صفر فأكثر بمنزلتين عشريتين على الأكثر.",
    terms: "شروط غير مرسلة", delivery: "شروط التسليم", notes: "ملاحظات",
    review: "مراجعة الشروط", revise: "تعديل الشروط", empty: "لم يُضف نص",
    termsHint: "استخدم نصًا تجريبيًا فقط.",
  },
  en: {
    title: "Quote preview", open: "Open quote preview", close: "Close preview",
    disclaimer: "Illustrative preview. Nothing is saved or sent.",
    checking: "Checking preview access…",
    denied: "The preview is no longer available.", failed: "The preview could not be checked. Close and reopen the details.",
    qty: "Quantity", price: "Unit price (SAR)", currency: "SAR", lineTotal: "Line total",
    total: "Total", calculate: "Calculate total", busy: "Calculating…",
    missing: "Missing unit price", missingHelp: "Enter any missing unit prices to calculate a total.",
    dirty: "Calculate the total to update the preview.", overflow: "The total is too large. Reduce the quantity or unit price.",
    invalid: "Check the quantities and unit prices.", qtyError: "Enter a positive whole number.",
    priceError: "Enter a price of zero or more with up to two decimal places.",
    terms: "Unsent terms", delivery: "Delivery terms", notes: "Notes",
    review: "Review terms", revise: "Edit terms", empty: "No text added",
    termsHint: "Use sample text only.",
  },
} as const;

type Lang = keyof typeof labels;
type Editable = "quantity" | "unitPriceHalalas";
type Calculation = PreviewResult | "invalid" | "overflow" | null;

export function SupplierQuoteTerms({ lang }: { lang: Lang }) {
  const text = labels[lang];
  const [delivery, setDelivery] = useState("");
  const [notes, setNotes] = useState("");
  const [review, setReview] = useState(false);

  return (
    <section className={styles.terms}>
      <h3>{text.terms}</h3>
      <div hidden={review}>
        <p>{text.termsHint}</p>
        <label>
          <span>{text.delivery}</span>
          <textarea dir="auto" rows={2} maxLength={300} value={delivery}
            onChange={event => setDelivery(event.currentTarget.value)} />
        </label>
        <label>
          <span>{text.notes}</span>
          <textarea dir="auto" rows={3} maxLength={1000} value={notes}
            onChange={event => setNotes(event.currentTarget.value)} />
        </label>
      </div>
      <dl hidden={!review}>
        <div><dt>{text.delivery}</dt><dd dir="auto">{delivery || text.empty}</dd></div>
        <div><dt>{text.notes}</dt><dd dir="auto">{notes || text.empty}</dd></div>
      </dl>
      <button type="button" onClick={() => setReview(!review)}>
        {review ? text.revise : text.review}
      </button>
    </section>
  );
}

export function SupplierQuoteEditor({ lang, preview, calculate, showTerms = true, onTotalChange }: {
  lang: Lang;
  preview: QuotePreview;
  calculate: (edits: PreviewEdit[]) => Promise<Calculation>;
  showTerms?: boolean;
  onTotalChange?: (total: number | null) => void;
}) {
  const text = labels[lang];
  const labelsId = useId();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<Calculation>(preview.result);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const displayed = typeof result === "object" && result?.status === "calculated" ? result : null;
  const total = displayed?.totalHalalas ?? null;
  useEffect(() => onTotalChange?.(total), [onTotalChange, total]);
  const money = (value: number) => halalasToSar(value) + " " + text.currency;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const changes: PreviewEdit[] = [];
    const invalid: string[] = [];
    for (const [index, line] of preview.lines.entries()) {
      const edit: PreviewEdit = { lineId: line.id };
      const quantityKey = index + "-quantity";
      const priceKey = index + "-unitPriceHalalas";
      if (line.quantityEditable && edits[quantityKey] !== undefined) {
        const quantity = quoteQuantity(edits[quantityKey]);
        if (quantity === null) invalid.push(quantityKey);
        else if (quantity !== line.quantity) edit.quantity = quantity;
      }
      if (line.unitPriceEditable && edits[priceKey] !== undefined
        && (edits[priceKey].trim() !== "" || line.unitPriceHalalas !== null)) {
        const price = sarToHalalas(edits[priceKey]);
        if (price === null) invalid.push(priceKey);
        else if (price !== line.unitPriceHalalas) edit.unitPriceHalalas = price;
      }
      if (edit.quantity !== undefined || edit.unitPriceHalalas !== undefined) changes.push(edit);
    }
    setErrors(invalid);
    if (invalid.length) {
      document.getElementById(labelsId + invalid[0])?.focus();
      setResult("invalid");
      return;
    }
    sending.current = true;
    setBusy(true);
    setResult(null);
    try {
      setResult(await calculate(changes));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function field(index: number, key: Editable, label: string, value: string, editable: boolean) {
    const fieldKey = index + "-" + key;
    const id = labelsId + fieldKey;
    const error = errors.includes(fieldKey);
    if (!editable) return <div><span>{label}</span><bdi>{value || text.missing}</bdi></div>;
    return (
      <label htmlFor={id}>
        <span>{label}</span>
        <input id={id} dir="ltr" type="text" inputMode={key === "quantity" ? "numeric" : "decimal"}
          maxLength={20} value={edits[fieldKey] ?? value}
          aria-invalid={error || undefined} aria-describedby={error ? id + "-error" : undefined}
          onChange={event => {
            setEdits({ ...edits, [fieldKey]: event.currentTarget.value });
            setErrors(errors.filter(current => current !== fieldKey));
            setResult(null);
          }} />
        {error && <small id={id + "-error"}>{key === "quantity" ? text.qtyError : text.priceError}</small>}
      </label>
    );
  }

  return (
    <div className={styles.editor} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <form onSubmit={submit}>
        {preview.lines.map((line, index) => {
          const priced = displayed?.lines.find(entry => entry.id === line.id);
          return (
            <fieldset key={line.id} disabled={busy}>
              <legend>{line.label[lang]}</legend>
              <div className={styles.fields}>
                {field(index, "quantity", text.qty, String(line.quantity), line.quantityEditable)}
                {field(index, "unitPriceHalalas", text.price,
                  line.unitPriceHalalas === null ? "" : halalasToSar(line.unitPriceHalalas), line.unitPriceEditable)}
              </div>
              {priced && <p>{text.lineTotal} <bdi>{money(priced.lineTotalHalalas)}</bdi></p>}
            </fieldset>
          );
        })}
        <div className={styles.total} role="status" aria-atomic="true">
          {displayed ? (!onTotalChange && <><span>{text.total}</span><strong><bdi>{money(displayed.totalHalalas)}</bdi></strong></>)
            : <span>{busy ? text.busy : result === "invalid" ? text.invalid : result === "overflow" ? text.overflow
              : result?.status === "missing-price" ? text.missing + ". " + text.missingHelp : text.dirty}</span>}
        </div>
        <button type="submit" className={styles.primary} aria-disabled={busy}>{text.calculate}</button>
      </form>
      {showTerms && <SupplierQuoteTerms lang={lang} />}
    </div>
  );
}

export default function SupplierQuotePreview({ lang, quoteId, renderEditor }: {
  lang: Lang;
  quoteId: string;
  renderEditor?: (preview: QuotePreview, calculate: (edits: PreviewEdit[]) => Promise<Calculation>) => ReactNode;
}) {
  const text = labels[lang];
  const editorId = useId();
  const embedded = renderEditor !== undefined;
  const client = useMemo(() => createSupplierPreviewClient(quoteId), [quoteId]);
  const [preview, setPreview] = useState<QuotePreview>();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<"denied" | "failed">();
  const [expiresAt, setExpiresAt] = useState(0);
  const [checking, setChecking] = useState(false);

  const authorized = useRef(false);
  const rechecking = useRef(false);
  const generation = useRef(0);
  const protectedContent = useRef<HTMLDivElement>(null);
  const checkingNotice = useRef<HTMLParagraphElement>(null);
  const previousFocus = useRef<HTMLElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);

  function discard(status: "denied" | "failed") {
    generation.current++;
    authorized.current = false;
    rechecking.current = false;
    previousFocus.current = null;
    setChecking(false);
    setOpen(false);
    setPreview(undefined);
    setExpiresAt(0);
    setMessage(status);
  }

  useEffect(() => {
    async function verify(initial = false) {
      if (!initial && !authorized.current) return;
      const issued = ++generation.current;
      if (!initial && !rechecking.current) {
        rechecking.current = true;
        const focused = document.activeElement;
        if (focused && focused instanceof HTMLElement && protectedContent.current?.contains(focused)) {
          previousFocus.current = focused;
        }
        // The general session can reveal the dashboard as soon as this event returns.
        // Commit the concealed supplier view before that happens or the request starts.
        flushSync(() => setChecking(true));
        if (previousFocus.current) checkingNotice.current?.focus();
      }

      const reply = await (initial ? client.request() : client.revalidate());
      if (issued !== generation.current) return;
      if (reply.status === "ready") {
        authorized.current = true;
        if (initial) setPreview(reply.preview);
        setExpiresAt(reply.expiresAt);
        if (rechecking.current) {
          rechecking.current = false;
          if (document.activeElement !== checkingNotice.current) previousFocus.current = null;
          setChecking(false);
        }
      } else if (reply.status !== "superseded" && (authorized.current || embedded)) {
        discard(reply.status === "failed" ? "failed" : "denied");
      }
    }
    void verify(true);
    const returned = () => { if (!document.hidden) void verify(); };
    const interval = window.setInterval(() => {
      if (!rechecking.current) returned();
    }, 15_000);
    window.addEventListener("souqak-session-returned", returned);
    return () => {
      generation.current++;
      authorized.current = false;
      client.clear();
      window.clearInterval(interval);
      window.removeEventListener("souqak-session-returned", returned);
    };
  }, [client, embedded]);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(() => {
      client.clear();
      discard("denied");
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [client, expiresAt]);

  useLayoutEffect(() => {
    if (checking || !previousFocus.current) return;
    const target = previousFocus.current;
    previousFocus.current = null;
    if (target.isConnected) target.focus();
  }, [checking]);

  useEffect(() => { if (message) notice.current?.focus(); }, [message]);

  async function calculate(edits: PreviewEdit[]): Promise<Calculation> {
    if (!authorized.current || rechecking.current) return null;
    const issued = generation.current;
    const reply = await client.request(edits);
    if (issued !== generation.current) return null;
    if (reply.status === "ready") {
      setExpiresAt(reply.expiresAt);
      return reply.preview.result;
    }
    if (reply.status === "invalid" || reply.status === "overflow") return reply.status;
    if (reply.status !== "superseded") discard(reply.status === "failed" ? "failed" : "denied");
    return null;
  }

  if (!preview) return message ? <p role="status" ref={notice} tabIndex={-1}>{text[message]}</p>
    : renderEditor ? <p role="status">{text.checking}</p> : null;
  return (
    <>
      {checking && <p role="status" ref={checkingNotice} tabIndex={-1}>{text.checking}</p>}
      <div ref={protectedContent} hidden={checking} inert={checking}>
        {renderEditor ? renderEditor(preview, calculate) : <section className={styles.root} aria-label={text.title}>
          <p>{text.disclaimer}</p>
          <button type="button" aria-expanded={open} aria-controls={editorId}
            onClick={() => setOpen(!open)}>{open ? text.close : text.open}</button>
          <div id={editorId}>
            {open && <SupplierQuoteEditor lang={lang} preview={preview} calculate={calculate} />}
          </div>
        </section>}
      </div>
    </>
  );
}
