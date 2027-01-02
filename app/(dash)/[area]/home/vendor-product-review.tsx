"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Eye } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import { productReviewStep, productReviewSteps, validReviewPrice, validReviewStock, type ProductReviewStep } from "../../../../lib/product-review";
import shared from "../../../../components/dashboards/vendor-home.module.css";
import { FactoryAccessStatus, useFactoryAccess } from "./factory-protected-request";
import { useVendorReviewEnded } from "./vendor-product-review-access";
import styles from "./vendor-product-review.module.css";

const copy = {
  en: {
    basics: "Basic information", images: "Images", pricing: "Price and stock", shipping: "Shipping information",
    priceGroup: "Price", stockGroup: "Stock", dimensions: "Dimensions",
    intro: "This is a preview. Your entries disappear when you exit.",
    name: "Product name", description: "Description", category: "Category", brand: "Brand",
    categoryEmpty: "Choose a category", home: "Home", office: "Office",
    nameError: "Enter a product name.", categoryError: "Choose a category.",
    price: "Selling price (SAR)", stock: "Available quantity", weight: "Weight (kg)", width: "Width (cm)",
    priceError: "Enter a price above zero with up to two decimal places.",
    stockError: "Enter zero or a positive whole number.",
    samples: "Choose from two sample images.", select: "Select image", promote: "Make main image",
    main: "Main image", preview: "Product preview", noImage: "No images selected.",
    a: "Sample image A", b: "Sample image B", next: "Next", back: "Back", exit: "Exit review",
    ended: "Your access to this review ended.", return: "Return to Products",
  },
  ar: {
    basics: "المعلومات الأساسية", images: "الصور", pricing: "السعر والمخزون", shipping: "معلومات الشحن",
    priceGroup: "السعر", stockGroup: "المخزون", dimensions: "الأبعاد",
    intro: "هذه معاينة. ستختفي المدخلات عند الخروج.",
    name: "اسم المنتج", description: "الوصف", category: "الفئة", brand: "العلامة التجارية",
    categoryEmpty: "اختر فئة", home: "المنزل", office: "المكتب",
    nameError: "أدخل اسم المنتج.", categoryError: "اختر فئة.",
    price: "سعر البيع (ر.س.)", stock: "الكمية المتاحة", weight: "الوزن (كجم)", width: "العرض (سم)",
    priceError: "أدخل سعرًا أكبر من صفر بمنزلتين عشريتين على الأكثر.",
    stockError: "أدخل صفرًا أو عددًا صحيحًا موجبًا.",
    samples: "اختر من صورتين تجريبيتين.", select: "اختيار الصورة", promote: "تعيين كصورة رئيسية",
    main: "الصورة الرئيسية", preview: "معاينة المنتج", noImage: "لم يتم اختيار صور.",
    a: "الصورة التجريبية أ", b: "الصورة التجريبية ب", next: "التالي", back: "رجوع", exit: "الخروج من المعاينة",
    ended: "انتهت صلاحية وصولك إلى هذه المعاينة.", return: "العودة إلى المنتجات",
  },
} as const;

const sampleImages = {
  a: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 144'%3E%3Cpath fill='%23e2e8ff' d='M0 0h240v144H0z'/%3E%3Ccircle fill='%233b5d9a' cx='120' cy='72' r='30'/%3E%3C/svg%3E",
  b: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 144'%3E%3Cpath fill='%23f4dfce' d='M0 0h240v144H0z'/%3E%3Crect fill='%23995b39' x='91' y='43' width='58' height='58' rx='8'/%3E%3C/svg%3E",
} as const;
type Sample = keyof typeof sampleImages;
const samples = Object.keys(sampleImages) as Sample[];
const blank = { name: "", description: "", category: "", brand: "", price: "", stock: "", weight: "", width: "" };
type FieldName = keyof typeof blank;
const fieldId = (field: FieldName) => `product-review-${field}`;
const headingId = "product-review-step";
const nextId = "product-review-next";

type ReviewProps = { lang: Locale; title: string; exitHref: string };

export function VendorProductReview({ lang, title, exitHref }: ReviewProps) {
  const { access } = useFactoryAccess();
  const reviewEnded = useVendorReviewEnded() || access === "ended";
  const ended = useRef<HTMLParagraphElement>(null);
  const t = copy[lang];
  useEffect(() => {
    if (reviewEnded) ended.current?.focus();
  }, [reviewEnded]);

  if (!reviewEnded) return <ReviewSteps lang={lang} title={title} exitHref={exitHref} />;
  return <>
    <h1>{title}</h1>
    <section className={`${shared.panel} ${styles.ended}`}>
      <p ref={ended} tabIndex={-1} role="alert">{t.ended}</p>
      <a className={shared.secondary} href={exitHref}>{t.return}</a>
    </section>
  </>;
}

function ReviewSteps({ lang, title, exitHref }: ReviewProps) {
  const { access, recheck } = useFactoryAccess();
  const [step, setStep] = useState<ProductReviewStep>("basics");
  const [values, setValues] = useState(blank);
  const [images, setImages] = useState<Sample[]>([]);
  const [checked, setChecked] = useState(false);
  const [moving, setMoving] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<ProductReviewStep | null>(null);
  const focus = useRef("");
  const operation = useRef(0);
  const t = copy[lang];
  const index = productReviewSteps.indexOf(step);
  const errors = {
    name: values.name.trim() ? "" : t.nameError,
    category: values.category ? "" : t.categoryError,
    price: validReviewPrice(values.price) ? "" : t.priceError,
    stock: validReviewStock(values.stock) ? "" : t.stockError,
  };
  const invalidBasics = errors.name ? "name" : errors.category ? "category" : "";
  const invalidPricing = errors.price ? "price" : errors.stock ? "stock" : "";

  const showStep = useCallback((target: ProductReviewStep, fromHistory: boolean) => {
    const nextIndex = productReviewSteps.indexOf(target);
    const invalid = nextIndex > 0 && invalidBasics ? invalidBasics : nextIndex > 2 ? invalidPricing : "";
    const destination = invalid === "name" || invalid === "category" ? "basics" : invalid ? "pricing" : target;
    if (!fromHistory || invalid) {
      const address = new URL(location.href);
      address.searchParams.set("review", destination);
      if (fromHistory) history.replaceState(null, "", address);
      else history.pushState(null, "", address);
    }
    focus.current = invalid ? fieldId(invalid) : step === "shipping" && destination === "pricing" ? nextId : headingId;
    setChecked(!!invalid);
    setStep(destination);
    setHistoryTarget(null);
  }, [invalidBasics, invalidPricing, step]);

  const move = useCallback(async (target: ProductReviewStep, fromHistory: boolean) => {
    const issued = ++operation.current;
    if (fromHistory) setHistoryTarget(target);
    setMoving(true);
    const allowed = await recheck(true);
    if (issued !== operation.current) return;
    if (allowed) showStep(target, fromHistory);
    setMoving(false);
  }, [recheck, showStep]);

  function retry() {
    if (historyTarget) void move(historyTarget, true);
    else void recheck(true);
  }

  useEffect(() => {
    const restored = () => {
      const target = productReviewStep(new URL(location.href).searchParams.get("review"));
      if (target) void move(target, true);
    };
    window.addEventListener("popstate", restored);
    return () => window.removeEventListener("popstate", restored);
  }, [move]);
  useEffect(() => () => { operation.current++; }, []);
  useEffect(() => {
    // A successful background access check can also recover a failed history move.
    if (access === "ready" && !moving && historyTarget) showStep(historyTarget, true);
  }, [access, moving, historyTarget, showStep]);
  useLayoutEffect(() => {
    if (access !== "ready" || moving || historyTarget || !focus.current) return;
    document.getElementById(focus.current)?.focus();
    focus.current = "";
  }, [access, moving, historyTarget, step]);

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (moving || step === "shipping") return;
    const invalid = step === "basics" ? invalidBasics : step === "pricing" ? invalidPricing : "";
    if (invalid) {
      setChecked(true);
      document.getElementById(fieldId(invalid))?.focus();
      return;
    }
    void move(productReviewSteps[index + 1], false);
  }

  function field(name: FieldName, inputMode?: "decimal" | "numeric") {
    const id = fieldId(name);
    const error = checked && name in errors ? errors[name as keyof typeof errors] : "";
    const props = { id, value: values[name], "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? id + "-error" : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        setValues({ ...values, [name]: event.currentTarget.value });
      } };
    return <div className={styles.field}>
      <label htmlFor={id}>{t[name]}</label>
      {name === "category" ? <select {...props}><option value="">{t.categoryEmpty}</option>
        <option value="home">{t.home}</option><option value="office">{t.office}</option></select>
        : name === "description" ? <textarea {...props} rows={3} maxLength={500} dir="auto" />
        : <input {...props} inputMode={inputMode} maxLength={inputMode ? 32 : 120} dir={inputMode ? "ltr" : "auto"}
          autoComplete="off" />}
      {error && <p id={id + "-error"} role="alert">{error}</p>}
    </div>;
  }

  function choose(sample: Sample) {
    const selected = images.includes(sample);
    setImages(selected ? [sample, ...images.filter(image => image !== sample)] : [...images, sample]);
    if (selected || images.length === 0)
      requestAnimationFrame(() => document.getElementById(`product-review-image-${sample}`)?.focus());
  }

  function sampleImage(sample: Sample, alt: string = t[sample]) {
    return <img src={sampleImages[sample]} alt={alt} width={240} height={144} />;
  }

  function summary(label: string, value: ReactNode) {
    return value && <div><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>;
  }

  const ready = access === "ready" && !moving && !historyTarget;
  const Previous = lang === "ar" ? ArrowRight : ArrowLeft;
  const Next = lang === "ar" ? ArrowLeft : ArrowRight;
  const exit = <a id="product-review-exit" className={ready && step === "shipping" ? shared.primary : shared.secondary}
    href={exitHref}>{t.exit}</a>;

  return <div className={styles.review}>
    <div className={styles.flow}>
      <header className={styles.reviewHeader}>
        <h1>{title}</h1>
        <p>{t.intro}</p>
      </header>
      {access === "failed" ? <div className={`${shared.panel} ${styles.ended}`}>
        <p role="alert">{lang === "ar" ? "تعذّر التحقّق من الجلسة." : "Couldn’t verify the session."}</p>
        <button type="button" className={shared.secondary} onClick={retry}>
          {lang === "ar" ? "إعادة المحاولة" : "Retry"}
        </button>
      </div> : <FactoryAccessStatus lang={lang} />}
      {!ready ? <div>{exit}</div> : <>
        <ol className={`${shared.panel} ${styles.steps}`} aria-label={lang === "ar" ? "خطوات المعاينة" : "Review steps"}>
          {productReviewSteps.map((item, position) => <li key={item} aria-current={step === item ? "step" : undefined}
            data-complete={position < index || undefined}>
            <span aria-hidden="true">{new Intl.NumberFormat(lang).format(position + 1)}</span>{t[item]}
          </li>)}
        </ol>
        <form className={styles.flow} onSubmit={next} noValidate autoComplete="off" aria-labelledby={headingId}>
          <section className={`${shared.panel} ${styles.card}`}>
            <h2 id={headingId} tabIndex={-1}>{t[step]}</h2>
            {step === "basics" && <div className={styles.basics}>
              {field("name")}{field("description")}
              <div className={styles.fields}>{field("brand")}{field("category")}</div>
            </div>}
            {step === "images" && <>
              <p className={styles.hint}>{t.samples}</p>
              <ul className={styles.samples} role="list">
                {[...images, ...samples.filter(sample => !images.includes(sample))].map(sample =>
                  <li key={sample} id={`product-review-image-${sample}`} tabIndex={-1}>
                    <div className={styles.sampleImage}>
                      {sampleImage(sample, "")}
                      {sample === images[0] && <span className={styles.mainBadge} aria-hidden="true">
                        {new Intl.NumberFormat(lang).format(1)}
                      </span>}
                    </div>
                    <span>{t[sample]}</span>
                    {sample === images[0] ? <strong className={styles.mainImage}>{t.main}</strong>
                      : <button type="button" className={shared.secondary} onClick={() => choose(sample)}
                        aria-label={`${images.includes(sample) ? t.promote : t.select} · ${t[sample]}`}>
                        {images.includes(sample) ? t.promote : t.select}
                      </button>}
                  </li>)}
              </ul>
            </>}
            {step === "pricing" && <div className={styles.group}>
              <h3>{t.priceGroup}</h3>
              {field("price", "decimal")}
            </div>}
            {step === "shipping" && <>
              <div className={`${styles.group} ${styles.dimensions}`}>
                <h3>{t.dimensions}</h3>
                {field("width", "decimal")}
              </div>
              {field("weight", "decimal")}
            </>}
          </section>
          {step === "pricing" && <section className={`${shared.panel} ${styles.card} ${styles.group}`}>
            <h3>{t.stockGroup}</h3>
            {field("stock", "numeric")}
          </section>}
          <div className={`${shared.panel} ${styles.actions}`}>
            {step !== "shipping" && exit}
            <div className={styles.stepButtons}>
              {index > 0 && <button type="button" className={shared.secondary} onClick={() => history.back()}>
                <Previous size={16} aria-hidden="true" />{t.back}
              </button>}
              {step === "shipping" ? exit : <button id={nextId} type="submit" className={shared.primary}>
                {t.next}<Next size={16} aria-hidden="true" />
              </button>}
            </div>
          </div>
        </form>
      </>}
    </div>
    {ready && <aside className={`${shared.panel} ${styles.preview}`} aria-labelledby="product-review-preview">
      <h2 id="product-review-preview"><Eye size={18} aria-hidden="true" />{t.preview}</h2>
      {images.length ? <ol className={styles.previewImages} aria-label={t.images}>
        {images.map(sample => <li key={sample}>{sampleImage(sample)}</li>)}
      </ol> : <p className={styles.empty}>{t.noImage}</p>}
      {validReviewPrice(values.price) && <p className={styles.previewPrice}>{t.price} <bdi>{values.price}</bdi></p>}
      {values.name && <h3><bdi>{values.name}</bdi></h3>}
      {values.description && <p dir="auto">{values.description}</p>}
      <dl>
        {summary(t.category, values.category === "home" ? t.home : values.category === "office" ? t.office : "")}
        {summary(t.brand, values.brand)}
        {summary(t.stock, validReviewStock(values.stock) && values.stock)}
        {summary(t.weight, values.weight)}
        {summary(t.width, values.width)}
      </dl>
    </aside>}
  </div>;
}
