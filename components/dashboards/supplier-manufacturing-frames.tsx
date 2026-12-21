"use client";

import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, FileText, ImageOff, Package } from "lucide-react";
import {
  blankDraft, draftErrors, type DraftErrorField, type DraftField,
} from "./supplier-request-draft-state";
import styles from "./supplier-manufacturing-frames.module.css";

const copy = {
  ar: {
    title: "مسودة طلب تصنيع",
    notice: "مسودة غير مرسلة. ستُحذف عند إغلاقها أو إعادة التحقق من الوصول.",
    factory: "المصنع",
    steps: ["نوع المنتج", "الملفات والتصاميم", "الشحن والتفاصيل"],
    productHint: "أدخل نوع المنتج الذي ترغب في تصنيعه.",
    category: "فئة المنتج",
    categoryPending: "اختيار فئة المنتج قيد الإعداد.",
    image: "صورة المنتج",
    addImage: "إضافة صورة",
    imagePending: "صور المنتج المرجعية وإضافة الصور قيد الإعداد.",
    specifications: "المواصفات",
    specsHint: "حدد الكمية وصف المنتج ومواصفاته.",
    specsPending: "حقول المقاس واللون والقماش والطباعة أو التطريز قيد الإعداد.",
    sampleStatus: "حالات توضيحية للملفات",
    documentsPending: "إضافة ملفات التصميم وإدارتها قيد الإعداد.",
    transfer: "قيد الرفع في المثال",
    available: "مكتمل في المثال",
    sampleTransfer: "تصميم تجريبي.pdf",
    sampleAvailable: "مواصفات تجريبية.pdf",
    sizes: ["٣٢ كيلوبايت", "٣٢ ميغابايت"],
    additionalNotes: "ملاحظات إضافية",
    additionalHint: "اكتب أي ملاحظات أو تفاصيل إضافية تريد أن يعرفها المصنع عن مشروعك.",
    additionalPlaceholder: "اكتب ملاحظاتك هنا ...",
    shippingHint: "أدخل تاريخ التسليم المطلوب، إن وجد.",
    shippingPending: "سرعات الشحن والتكاليف المعروضة أمثلة. اختيار سرعة الشحن قيد الإعداد.",
    shipping: [
      ["اقتصادي", "٤٦–٦٠ يومًا", "خصم ٥٪"],
      ["عادي", "٣١–٤٥ يومًا", "بدون تكلفة إضافية"],
      ["سريع", "٢١–٣٠ يومًا", "تكلفة إضافية ٥٪"],
    ],
    packagingTitle: "التغليف والتعبئة",
    packagingExamples: "أمثلة على خيارات التغليف",
    packagingOptions: [
      ["بدون تغليف مخصص", "بدون تغليف خاص"],
      ["تغليف مخصص", "تغليف خاص بعلامتك التجارية"],
      ["تغليف أساسي", "تغليف قياسي للمصنع"],
    ],
    notesTitle: "ملاحظات ومطالب خاصة (اختياري)",
    notesHint: "مثل فحص الجودة قبل الشحن أو الشهادات المطلوبة.",
    next: "التالي",
    back: "العودة",
    save: "حفظ كمسودة",
    savePending: "حفظ المسودة قيد الإعداد.",
    nextPending: "الانتقال إلى الخطوة التالية بعد الشحن قيد الإعداد.",
    cancel: "إلغاء المسودة",
    review: "مراجعة المسودة",
    edit: "تعديل المسودة",
    none: "لم يُحدد",
    fields: {
      productType: "نوع المنتج",
      description: "وصف المنتج ومواصفاته",
      quantity: "الكمية (وحدة)",
      delivery: "تاريخ التسليم المطلوب (اختياري)",
      packaging: "التغليف (اختياري)",
      notes: "ملاحظات التسليم (اختياري)",
    },
    errors: {
      productType: "أدخل نوع المنتج.",
      description: "أدخل وصف المنتج ومواصفاته.",
      quantity: "أدخل كمية صحيحة أكبر من صفر.",
      delivery: "أدخل تاريخًا صالحًا.",
    },
  },
  en: {
    title: "Manufacturing request draft",
    notice: "Unsent draft. It clears when you close it or when access is rechecked.",
    factory: "Factory",
    steps: ["Product type", "Files and designs", "Shipping and details"],
    productHint: "Enter the type of product you want to manufacture.",
    category: "Product category",
    categoryPending: "Selecting a product category is pending.",
    image: "Product image",
    addImage: "Add an image",
    imagePending: "Product reference images and image selection are pending.",
    specifications: "Specifications",
    specsHint: "Enter the quantity and describe the product specifications.",
    specsPending: "Separate size, color, fabric, and printing or embroidery fields are pending.",
    sampleStatus: "Sample file statuses",
    documentsPending: "Adding and managing design files is pending.",
    transfer: "Sample upload in progress",
    available: "Sample completed upload",
    sampleTransfer: "Sample design.pdf",
    sampleAvailable: "Sample specifications.pdf",
    sizes: ["32 KB", "32 MB"],
    additionalNotes: "Additional notes",
    additionalHint: "Add any other details you want the factory to know about your project.",
    additionalPlaceholder: "Write your notes here ...",
    shippingHint: "Enter a requested delivery date if you have one.",
    shippingPending: "Shipping speeds and costs are examples. Selecting a shipping speed is pending.",
    shipping: [
      ["Economy", "46–60 days", "5% discount"],
      ["Standard", "31–45 days", "No extra charge"],
      ["Express", "21–30 days", "5% surcharge"],
    ],
    packagingTitle: "Packaging",
    packagingExamples: "Example packaging options",
    packagingOptions: [
      ["No custom packaging", "No special packaging"],
      ["Custom packaging", "Packaging tailored to your brand"],
      ["Basic packaging", "Standard factory packaging"],
    ],
    notesTitle: "Special requirements (optional)",
    notesHint: "For example, quality checks before shipping or required certificates.",
    next: "Next",
    back: "Back",
    save: "Save as draft",
    savePending: "Saving the draft is pending.",
    nextPending: "The step after shipping is pending.",
    cancel: "Cancel draft",
    review: "Review draft",
    edit: "Edit draft",
    none: "Not specified",
    fields: {
      productType: "Product type",
      description: "Product description and specifications",
      quantity: "Quantity (units)",
      delivery: "Requested delivery date (optional)",
      packaging: "Packaging (optional)",
      notes: "Delivery notes (optional)",
    },
    errors: {
      productType: "Enter the product type.",
      description: "Enter a product description and specifications.",
      quantity: "Enter a whole quantity greater than zero.",
      delivery: "Enter a valid date.",
    },
  },
};

const fieldIds = {
  productType: "sup-017-product-type",
  description: "sup-017-description",
  quantity: "sup-017-quantity",
  delivery: "sup-019-delivery",
  packaging: "sup-019-packaging",
  notes: "sup-019-notes",
} satisfies Record<Exclude<DraftField, "additionalNotes">, string>;

type LabeledDraftField = keyof typeof fieldIds;
const steps = ["details", "documents", "delivery"] as const;
const frameIds = ["supplier-frame-s016", "supplier-frame-s017", "supplier-frame-s018"];
type Step = typeof steps[number] | "review";
type Lang = keyof typeof copy;

function Panel({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <section className={styles.panel}>
      <header>
        <h3>{title}</h3>
        {hint && <p>{hint}</p>}
      </header>
      {children}
    </section>
  );
}

function Examples({ items, label }: { items: string[][]; label: string }) {
  return (
    <ul className={styles.examples} aria-label={label}>
      {items.map(([title, ...details]) => (
        <li key={title}>
          <strong>{title}</strong>
          {details.map(detail => <span key={detail}>{detail}</span>)}
        </li>
      ))}
    </ul>
  );
}

function DocumentStatus({ text }: { text: typeof copy.en }) {
  return (
    <Panel title={text.steps[1]}>
      <div className={styles.documents}>
        <p className={styles.documentsPending}><FileText size={28} aria-hidden="true" />{text.documentsPending}</p>
        <p>{text.sampleStatus}</p>
        <ul className={styles.documentsList} aria-label={text.sampleStatus}>
          {[text.sampleTransfer, text.sampleAvailable].map((fileName, index) => (
            <li key={fileName}>
              <span className={styles.fileIcon} aria-hidden="true">
                <FileText size={20} />
                PDF
              </span>
              <div className={styles.fileDetails}>
                <strong dir="auto">{fileName}</strong>
                <span>{text.sizes[index]} · {index === 0 ? text.transfer : text.available}</span>
                {index === 0 && <div className={styles.progress}>
                  <progress value={90} max={100} aria-label={text.transfer} />
                  <span dir="ltr">90%</span>
                </div>}
              </div>
              {index === 1 && <Check className={styles.fileComplete} size={20} aria-hidden="true" />}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

export default function SupplierManufacturingFrames({ lang, factory, onCancel }: {
  lang: Lang;
  factory: string;
  onCancel: () => void;
}) {
  const text = copy[lang];
  const [step, setStep] = useState<Step>("details");
  const [draft, setDraft] = useState(blankDraft);
  const [errors, setErrors] = useState<DraftErrorField[]>([]);
  const prefix = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const invalidFocus = useRef<DraftErrorField | undefined>(undefined);
  const stepIndex = step === "review" ? steps.length : steps.indexOf(step);

  useLayoutEffect(() => {
    if (!invalidFocus.current) heading.current?.focus();
  }, [step]);

  useLayoutEffect(() => {
    const field = invalidFocus.current;
    if (field) form.current?.querySelector<HTMLElement>(`[data-testid="${fieldIds[field]}"]`)?.focus();
    invalidFocus.current = undefined;
  }, [errors]);

  function goTo(next: Step) {
    setErrors([]);
    setStep(next);
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "documents") {
      goTo("delivery");
      return;
    }
    const invalid = draftErrors(draft).filter(field => step === "delivery" || field !== "delivery");
    if (dateInput.current?.validity.badInput && !invalid.includes("delivery")) invalid.push("delivery");
    const firstError = invalid[0];
    if (firstError) {
      invalidFocus.current = firstError;
      if (firstError !== "delivery") setStep("details");
      setErrors(invalid);
      return;
    }
    goTo(step === "details" ? "documents" : "review");
  }

  function field(key: LabeledDraftField) {
    const id = prefix + "-" + key;
    const invalid = errors.some(error => error === key);
    const props = {
      id,
      value: draft[key],
      "data-testid": fieldIds[key],
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid ? id + "-error" : undefined,
      onChange: (event: FormEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.currentTarget.value;
        setDraft(current => ({ ...current, [key]: value }));
        if (invalid) setErrors(current => current.filter(field => field !== key));
      },
    };
    return (
      <div className={styles.field}>
        <label htmlFor={id}>{text.fields[key]}</label>
        {key === "description" || key === "packaging" || key === "notes" ? (
          <textarea {...props} dir="auto" rows={key === "packaging" ? 2 : 3} maxLength={2000}
            required={key === "description"} />
        ) : key === "delivery" ? (
          <input {...props} ref={dateInput} type="date" />
        ) : (
          <input {...props} dir="auto" type="text" required
            inputMode={key === "quantity" ? "numeric" : undefined}
            maxLength={key === "quantity" ? 16 : 200} />
        )}
        {invalid && key in text.errors && (
          <p id={id + "-error"} role="alert">{text.errors[key as keyof typeof text.errors]}</p>
        )}
      </div>
    );
  }

  const delivery = step === "review" && draft.delivery
    ? new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory" : "en", {
        dateStyle: "medium", timeZone: "UTC",
      }).format(new Date(draft.delivery))
    : text.none;

  return (
    <section className={styles.root} dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}
      aria-labelledby={prefix + "-title"} data-testid={step === "review" ? "sup-020-review" : frameIds[stepIndex]}>
      <header className={styles.heading}>
        <Package size={24} aria-hidden="true" />
        <div>
          <h2 ref={heading} tabIndex={-1} id={prefix + "-title"}>
            {step === "review" ? text.review : text.title}
            {step !== "review" && <span className={styles.visuallyHidden}> · {text.steps[stepIndex]}</span>}
          </h2>
          <p>{text.notice}</p>
          <p className={styles.factory}>{text.factory} <bdi>{factory}</bdi></p>
        </div>
      </header>
      {step === "review" ? (
        <>
          <dl className={styles.summary}>
            {(Object.keys(fieldIds) as LabeledDraftField[]).map(key => (
              <div key={key}>
                <dt>{text.fields[key]}</dt>
                <dd dir="auto" data-testid={key === "delivery" ? "sup-019-reviewed-delivery" : undefined}>
                  {key === "delivery" ? delivery : draft[key].trim() ? draft[key] : text.none}
                </dd>
              </div>
            ))}
          </dl>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} data-testid="sup-020-edit" onClick={() => goTo("details")}>
              {text.edit}
            </button>
            <button type="button" data-testid="sup-020-cancel" onClick={onCancel}>{text.cancel}</button>
          </div>
        </>
      ) : (
        <>
          <ol className={styles.steps}>
            {text.steps.map((label, index) => (
              <li key={label} aria-current={index === stepIndex ? "step" : undefined}
                className={index < stepIndex ? styles.completed : undefined}>
                <span aria-hidden="true">{new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-arab" : "en").format(index + 1)}</span>
                {label}
              </li>
            ))}
          </ol>
          <form ref={form} noValidate autoComplete="off" onSubmit={advance}>
            {step === "details" && (
              <>
                <Panel title={text.steps[0]} hint={text.productHint}>
                  <div className={styles.fields}>
                    {field("productType")}
                    <div className={styles.field}>
                      <label htmlFor={prefix + "-category"}>{text.category}</label>
                      <input id={prefix + "-category"} disabled value="—" aria-describedby={prefix + "-category-pending"} />
                      <p id={prefix + "-category-pending"} className={styles.pending}>{text.categoryPending}</p>
                    </div>
                  </div>
                  <Panel title={text.image} hint={text.imagePending}>
                    <div className={styles.imageStrip} aria-hidden="true">
                      {[0, 1, 2].map(image => <span key={image}><ImageOff size={24} /></span>)}
                    </div>
                    <button type="button" disabled>{text.addImage}</button>
                  </Panel>
                </Panel>
                <Panel title={text.specifications} hint={text.specsHint}>
                  {field("quantity")}
                  {field("description")}
                  <p className={styles.pending}>{text.specsPending}</p>
                </Panel>
              </>
            )}
            {step === "documents" && (
              <>
                <DocumentStatus text={text} />
                  <Panel title={text.additionalNotes} hint={text.additionalHint}>
                    <div className={styles.field}>
                      <label className={styles.visuallyHidden} htmlFor={prefix + "-additional-notes"}>
                        {text.additionalNotes}
                      </label>
                      <textarea
                        id={prefix + "-additional-notes"}
                        data-testid="s017-additional-notes"
                        dir="auto"
                        rows={3}
                        maxLength={2000}
                        placeholder={text.additionalPlaceholder}
                        value={draft.additionalNotes}
                        onChange={event => {
                          const additionalNotes = event.currentTarget.value;
                          setDraft(current => ({ ...current, additionalNotes }));
                        }}
                      />
                    </div>
                  </Panel>
              </>
            )}
            {step === "delivery" && (
              <>
                <Panel title={text.steps[2]} hint={text.shippingHint}>
                  <Examples items={text.shipping} label={text.steps[2]} />
                  <p className={styles.pending}>{text.shippingPending}</p>
                  {field("delivery")}
                </Panel>
                <Panel title={text.packagingTitle} hint={text.packagingExamples}>
                  <Examples items={text.packagingOptions} label={text.packagingExamples} />
                  {field("packaging")}
                </Panel>
                <Panel title={text.notesTitle} hint={text.notesHint}>{field("notes")}</Panel>
              </>
            )}
            <footer className={styles.footer}>
              <div className={styles.actions}>
                <button type="button" disabled aria-describedby={prefix + "-save-pending"}>{text.save}</button>
                <button type="button" data-testid="sup-020-cancel" onClick={onCancel}>{text.cancel}</button>
              </div>
              <div className={styles.actions}>
                {step !== "details" && (
                  <button type="button" className={styles.back} onClick={() => goTo(steps[stepIndex - 1])}>
                    {text.back}
                  </button>
                )}
                {step === "delivery" && (
                  <button type="button" disabled aria-describedby={prefix + "-next-pending"}>{text.next}</button>
                )}
                <button type="submit" className={styles.primary}
                  data-testid={step === "delivery" ? "sup-020-review-action" : undefined}>
                  {step === "delivery" ? text.review : text.next}
                </button>
              </div>
              <p id={prefix + "-save-pending"} className={styles.pending}>{text.savePending}</p>
              {step === "delivery" && <p id={prefix + "-next-pending"} className={styles.pending}>{text.nextPending}</p>}
            </footer>
          </form>
        </>
      )}
    </section>
  );
}
