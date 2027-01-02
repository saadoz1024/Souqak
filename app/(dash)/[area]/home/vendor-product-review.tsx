"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Eye, ImageOff, Info, Layers, Ruler, Shapes, Tag, Weight } from "lucide-react";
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
    basicsHint: "Add the details that identify your product.", shippingHint: "Enter the packed product’s dimensions and weight.",
    priceHint: "Set the selling price.", stockHint: "Enter the quantity available for sale.",
    intro: "This is a preview. Your entries disappear when you exit.",
    name: "Product name", description: "Description", category: "Category", brand: "Brand",
    required: "(required)",
    categoryEmpty: "Choose a category", home: "Home", office: "Office",
    nameError: "Enter a product name.", categoryError: "Choose a category.",
    price: "Selling price", stock: "Available quantity", weight: "Weight", width: "Width",
    units: { price: "SAR", weight: "kg", width: "cm" },
    examples: { name: "e.g. Desk organizer", description: "Describe the product and its main features.", brand: "Enter a brand (optional)", width: "e.g. 12", weight: "e.g. 0.25" },
    descriptionTip: "Describe what the product does and what’s included.",
    priceError: "Enter a price above zero with up to two decimal places.",
    stockError: "Enter zero or a positive whole number.",
    samples: "Choose from two sample images.", select: "Select image", promote: "Make main image",
    main: "Main image", preview: "Product preview", noImage: "No images selected.",
    noPrice: "Price not entered", noName: "Product name not entered", noDescription: "No description yet.", noValue: "Not entered",
    a: "Sample image A", b: "Sample image B", next: "Next", back: "Back", exit: "Exit review",
    sampleCaptions: { a: "Image A", b: "Image B" },
    ended: "Your access to this review ended.", return: "Return to Products",
  },
  ar: {
    basics: "المعلومات الأساسية", images: "الصور", pricing: "السعر والمخزون", shipping: "معلومات الشحن",
    priceGroup: "السعر", stockGroup: "المخزون", dimensions: "الأبعاد",
    basicsHint: "أضف المعلومات الأساسية لمنتجك.", shippingHint: "أضف أبعاد المنتج ووزنه بعد التغليف.",
    priceHint: "حدد سعر البيع.", stockHint: "أدخل الكمية المتاحة للبيع.",
    intro: "هذه معاينة. ستختفي المدخلات عند الخروج.",
    name: "اسم المنتج", description: "الوصف", category: "الفئة", brand: "العلامة التجارية",
    required: "(مطلوب)",
    categoryEmpty: "اختر فئة", home: "المنزل", office: "المكتب",
    nameError: "أدخل اسم المنتج.", categoryError: "اختر فئة.",
    price: "سعر البيع", stock: "الكمية المتاحة", weight: "الوزن", width: "العرض",
    units: { price: "ر.س.", weight: "كجم", width: "سم" },
    examples: { name: "مثال: منظم مكتب", description: "اكتب وصفًا للمنتج وأبرز مميزاته.", brand: "أدخل العلامة التجارية (اختياري)", width: "مثال: ١٢", weight: "مثال: ٠٫٢٥" },
    descriptionTip: "وضّح استخدام المنتج وما تتضمنه العبوة.",
    priceError: "أدخل سعرًا أكبر من صفر بمنزلتين عشريتين على الأكثر.",
    stockError: "أدخل صفرًا أو عددًا صحيحًا موجبًا.",
    samples: "اختر من صورتين تجريبيتين.", select: "اختيار الصورة", promote: "تعيين كصورة رئيسية",
    main: "الصورة الرئيسية", preview: "معاينة المنتج", noImage: "لم يتم اختيار صور.",
    noPrice: "لم يُدخل السعر", noName: "لم يُدخل اسم المنتج", noDescription: "لا يوجد وصف بعد.", noValue: "غير مدخل",
    a: "الصورة التجريبية أ", b: "الصورة التجريبية ب", next: "التالي", back: "رجوع", exit: "الخروج من المعاينة",
    sampleCaptions: { a: "صورة أ", b: "صورة ب" },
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
const summaries = [
  ["category", Shapes], ["brand", Tag], ["stock", Layers], ["weight", Weight], ["width", Ruler],
] as const;

type ReviewProps = { lang: Locale; title: string; exitHref: string };

export function VendorProductReview({ lang, title, exitHref }: ReviewProps) {
  const { access } = useFactoryAccess();
  const reviewEnded = useVendorReviewEnded() || access === "ended";
  const ended = useRef<HTMLParagraphElement>(null);
  const leaving = useRef(false);
  const t = copy[lang];
  useEffect(() => {
    if (reviewEnded && !leaving.current) ended.current?.focus();
  }, [reviewEnded]);

  if (!reviewEnded) return <ReviewSteps lang={lang} title={title} exitHref={exitHref} leaving={leaving} />;
  return <>
    <h1>{title}</h1>
    <section className={`${shared.panel} ${styles.ended}`}>
      <p ref={ended} tabIndex={-1} role="alert">{t.ended}</p>
      <a className={shared.secondary} href={exitHref}>{t.return}</a>
    </section>
  </>;
}

function ReviewSteps({ lang, title, exitHref, leaving }: ReviewProps & { leaving: RefObject<boolean> }) {
  const { access, recheck } = useFactoryAccess();
  const [step, setStep] = useState<ProductReviewStep>("basics");
  const [values, setValues] = useState(blank);
  const [images, setImages] = useState<Sample[]>([]);
  const imageFocus = useRef<{ sample: Sample; origin: Element | null } | null>(null);
  const [checked, setChecked] = useState(false);
  const [moving, setMoving] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<ProductReviewStep | null>(null);
  const focus = useRef<{ target: string; origin?: Element | null } | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const retryFocused = useRef(false);
  const goingBack = useRef(false);
  const operation = useRef(0);
  const reviewAddress = useRef("");
  const historyCorrection = useRef<{
    destination: ProductReviewStep;
    field: FieldName;
    restoreFocus: boolean;
    focusOrigin?: Element | null;
  } | null>(null);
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

  const showStep = useCallback((target: ProductReviewStep, fromHistory: boolean, restoreFocus = true, recovering = false) => {
    const nextIndex = productReviewSteps.indexOf(target);
    const invalid = nextIndex > 0 && invalidBasics ? invalidBasics : nextIndex > 2 ? invalidPricing : "";
    const destination = invalid === "name" || invalid === "category" ? "basics" : invalid ? "pricing" : target;
    if (fromHistory && invalid) {
      // Return to the existing valid step without turning the rejected entry into a duplicate.
      historyCorrection.current = {
        destination, field: invalid, restoreFocus, focusOrigin: recovering ? document.activeElement : undefined,
      };
      history.back();
      return;
    }
    if (!fromHistory) {
      const address = new URL(location.href);
      address.searchParams.set("review", destination);
      history.pushState(null, "", address);
      reviewAddress.current = address.pathname + address.search;
    }
    focus.current = null;
    if (restoreFocus) {
      const target = invalid ? fieldId(invalid) : step === "shipping" && destination === "pricing" ? nextId : headingId;
      focus.current = { target };
    }
    setChecked(!!invalid);
    setStep(destination);
    setHistoryTarget(null);
  }, [invalidBasics, invalidPricing, step]);

  const move = useCallback(async (target: ProductReviewStep, fromHistory: boolean, retrying = false) => {
    const issued = ++operation.current;
    if (fromHistory) setHistoryTarget(target);
    setMoving(true);
    const allowed = await recheck(true, true);
    if (leaving.current) return;
    if (issued !== operation.current) return;
    if (allowed) showStep(target, fromHistory,
      !retrying || document.activeElement === document.body || document.activeElement === retryButton.current,
      retrying);
    setMoving(false);
  }, [leaving, recheck, showStep]);

  function retry() {
    if (leaving.current) return;
    if (historyTarget) void move(historyTarget, true, true);
    else void recheck(true);
  }

  const moveFromHistory = useEffectEvent((target: ProductReviewStep) => {
    void move(target, true);
  });

  // Another listener can trigger a commit while popstate is being dispatched.
  useEffect(() => {
    reviewAddress.current ||= location.pathname + location.search;
    const restored = () => {
      if (leaving.current) return;
      // A fragment belongs to the current step, even while the visible step is waiting for access.
      const address = location.pathname + location.search;
      const target = productReviewStep(new URLSearchParams(location.search).get("review"));
      const correction = historyCorrection.current;
      if (correction && target) {
        reviewAddress.current = address;
        if (productReviewSteps.indexOf(target) > productReviewSteps.indexOf(correction.destination)) {
          history.back();
          return;
        }
        historyCorrection.current = null;
        const returnedToField = target === correction.destination;
        focus.current = correction.restoreFocus
          ? { target: returnedToField ? fieldId(correction.field) : headingId, origin: correction.focusOrigin }
          : null;
        setChecked(returnedToField);
        setStep(target);
        setHistoryTarget(null);
        return;
      }
      if (address === reviewAddress.current) {
        if (goingBack.current) history.back();
        return;
      }
      goingBack.current = false;
      reviewAddress.current = address;
      if (target) moveFromHistory(target);
    };
    window.addEventListener("popstate", restored);
    return () => window.removeEventListener("popstate", restored);
  }, [leaving]);
  useEffect(() => () => { operation.current++; }, []);
  useEffect(() => {
    function trackFocus(event: FocusEvent) {
      retryFocused.current = event.target === retryButton.current;
    }
    document.addEventListener("focusin", trackFocus);
    return () => document.removeEventListener("focusin", trackFocus);
  }, []);
  useEffect(() => {
    if (leaving.current || access !== "ready" || moving || !historyTarget || historyCorrection.current) return;
    // A corrective popstate can reach the earlier entry before its state update commits.
    if (new URLSearchParams(location.search).get("review") !== historyTarget) return;
    showStep(historyTarget, true, document.activeElement === document.body, true);
  }, [access, leaving, moving, historyTarget, showStep]);
  useLayoutEffect(() => {
    if (leaving.current) return;
    if (access === "failed" && retryFocused.current && document.activeElement === document.body) {
      retryButton.current?.focus();
    }
    if (access !== "ready" || moving || historyTarget) return;
    const requested = focus.current;
    const active = document.activeElement;
    const target = requested?.target ?? (retryFocused.current && active === document.body ? headingId : "");
    focus.current = null;
    retryFocused.current = false;
    // A correction can yield to the user both during traversal and before this commit.
    if (target && (requested?.origin === undefined || requested.origin === active || active === document.body))
      document.getElementById(target)?.focus();
  }, [access, leaving, moving, historyTarget, step]);

  function next(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (leaving.current || moving || step === "shipping") return;
    const invalid = step === "basics" ? invalidBasics : step === "pricing" ? invalidPricing : "";
    if (invalid) {
      setChecked(true);
      document.getElementById(fieldId(invalid))?.focus();
      return;
    }
    void move(productReviewSteps[index + 1], false);
  }

  function leaveReview(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // The pending access check can finish before the new document triggers pagehide.
    leaving.current = true;
  }

  function field(name: FieldName, inputMode?: "decimal" | "numeric") {
    const id = fieldId(name);
    const required = name in errors;
    const error = checked && required ? errors[name as keyof typeof errors] : "";
    const unit = name === "price" || name === "weight" || name === "width" ? t.units[name] : undefined;
    const placeholder = name in t.examples ? t.examples[name as keyof typeof t.examples] : undefined;
    const requiredCue = name === "category" ? id + "-required" : undefined;
    const description = [requiredCue, error ? id + "-error" : name === "description" ? id + "-tip" : undefined]
      .filter(Boolean).join(" ");
    const props = { id, required, value: values[name], "aria-invalid": error ? true : undefined,
      "aria-describedby": description || undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        setValues({ ...values, [name]: event.currentTarget.value });
      } };
    const input = <input {...props} placeholder={placeholder} inputMode={inputMode} maxLength={inputMode ? 32 : 120}
      dir={inputMode ? "ltr" : "auto"} data-number={!!inputMode || undefined} autoComplete="off" />;
    return <div className={styles.field}>
      <label htmlFor={id}>
        {t[name]}{unit && <span className={styles.visuallyHidden}> ({unit})</span>}
        {required && <span id={requiredCue} aria-hidden="true" className={styles.required}> {t.required}</span>}
      </label>
      {name === "category" ? <select {...props} aria-required={required}><option value="">{t.categoryEmpty}</option>
        <option value="home">{t.home}</option><option value="office">{t.office}</option></select>
        : name === "description" ? <div className={styles.description}>
          <textarea {...props} placeholder={placeholder} rows={3} maxLength={500} dir="auto" />
          <p id={id + "-tip"} className={styles.tip}><Info size={16} aria-hidden="true" />{t.descriptionTip}</p>
        </div>
        : unit ? <div className={styles.unitField} data-unit-position={name === "price" ? "start" : "end"}>
          <span aria-hidden="true">{unit}</span>{input}
        </div> : input}
      {error && <p id={id + "-error"} role="alert">{error}</p>}
    </div>;
  }

  useLayoutEffect(() => {
    const requested = imageFocus.current;
    imageFocus.current = null;
    if (leaving.current || !requested) return;
    const active = document.activeElement;
    // The main tile replaces the action that activated it. Keep any newer focus.
    if (active === requested.origin || (active === document.body && !requested.origin?.isConnected))
      document.getElementById(`product-review-image-${requested.sample}`)?.focus();
  }, [images, leaving]);

  function choose(sample: Sample) {
    const selected = images.includes(sample);
    if (selected || images.length === 0)
      imageFocus.current = { sample, origin: document.activeElement };
    setImages(selected ? [sample, ...images.filter(image => image !== sample)] : [...images, sample]);
  }

  function sampleImage(sample: Sample, alt: string = t[sample]) {
    return <img src={sampleImages[sample]} alt={alt} width={240} height={144} />;
  }

  const price = validReviewPrice(values.price) ? values.price.trim() : "";
  const summaryValues: Record<(typeof summaries)[number][0], ReactNode> = {
    category: values.category === "home" ? t.home : values.category === "office" ? t.office : "",
    brand: values.brand.trim() && <bdi>{values.brand.trim()}</bdi>,
    stock: validReviewStock(values.stock) ? <bdi>{values.stock.trim()}</bdi> : "",
    weight: values.weight.trim() && <><bdi>{values.weight.trim()}</bdi> {t.units.weight}</>,
    width: values.width.trim() && <><bdi>{values.width.trim()}</bdi> {t.units.width}</>,
  };
  const heading = step === "pricing" ? t.priceGroup : t[step];
  const stepHint = { basics: t.basicsHint, images: t.samples, pricing: t.priceHint, shipping: t.shippingHint }[step];

  const ready = access === "ready" && !moving && !historyTarget;
  const Previous = lang === "ar" ? ArrowRight : ArrowLeft;
  const Next = lang === "ar" ? ArrowLeft : ArrowRight;
  const exit = <a id="product-review-exit" className={ready && step === "shipping" ? shared.primary : `${shared.secondary} ${styles.exit}`}
    href={exitHref} onClick={leaveReview}>{t.exit}</a>;

  return <div className={styles.review}>
    <div className={styles.flow}>
      <header className={styles.reviewHeader}>
        <h1>{title}</h1>
        <p>{t.intro}</p>
      </header>
      {access === "failed" ? <div className={`${shared.panel} ${styles.ended}`}>
        <p role="alert">{lang === "ar" ? "تعذّر التحقّق من الجلسة." : "Couldn’t verify the session."}</p>
        <button ref={retryButton} type="button" className={shared.secondary} onClick={retry}>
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
          <section className={`${shared.panel} ${styles.card}`} data-step={step}>
            <div className={styles.cardHeading}>
              <h2 id={headingId} tabIndex={-1}>{heading}</h2>
              <p className={styles.hint}>{stepHint}</p>
            </div>
            {step === "basics" && <div className={styles.basics}>
              {field("name")}{field("description")}
              <div className={styles.fields}>{field("brand")}{field("category")}</div>
            </div>}
            {step === "images" && <>
              <p role="status" className={styles.visuallyHidden}>
                {images[0] ? `${t.main}: ${t[images[0]]}` : ""}
              </p>
              <ul className={styles.samples} role="list">
                {[...images, ...samples.filter(sample => !images.includes(sample))].map(sample =>
                  <li key={sample} id={`product-review-image-${sample}`} tabIndex={-1}>
                    <div className={styles.sampleImage}>
                      {sampleImage(sample, "")}
                      {sample === images[0] && <span className={styles.mainBadge} aria-hidden="true">
                        {new Intl.NumberFormat(lang).format(1)}
                      </span>}
                    </div>
                    <span>{t.sampleCaptions[sample]}</span>
                    {sample === images[0] ? <strong className={styles.mainImage}>{t.main}</strong>
                      : <button type="button" className={shared.secondary} onClick={() => choose(sample)}
                        aria-label={`${images.includes(sample) ? t.promote : t.select} · ${t[sample]}`}>
                        {images.includes(sample) ? t.promote : t.select}
                      </button>}
                  </li>)}
              </ul>
            </>}
            {step === "pricing" && <div className={styles.narrowField}>
              {field("price", "decimal")}
            </div>}
            {step === "shipping" && <>
              <div className={`${styles.group} ${styles.dimensions}`}>
                <h3>{t.dimensions}</h3>
                <div className={styles.widthField}>{field("width", "decimal")}</div>
              </div>
              {field("weight", "decimal")}
            </>}
          </section>
          {step === "pricing" && <section className={`${shared.panel} ${styles.card} ${styles.group}`}>
            <div className={styles.cardHeading}>
              <h3>{t.stockGroup}</h3>
              <p className={styles.hint}>{t.stockHint}</p>
            </div>
            <div className={styles.narrowField}>{field("stock", "numeric")}</div>
          </section>}
          <div className={`${shared.panel} ${styles.actions}`}>
            {step !== "shipping" && exit}
            <div className={styles.stepButtons}>
              {index > 0 && <button type="button" className={shared.secondary} onClick={() => {
                if (leaving.current || goingBack.current) return;
                goingBack.current = true;
                history.back();
              }}>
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
      </ol> : <p className={styles.emptyImage}><ImageOff size={24} aria-hidden="true" />{t.noImage}</p>}
      <p className={price ? styles.previewPrice : styles.placeholder}>
        {price ? <><bdi>{price}</bdi> {t.units.price}</> : t.noPrice}
      </p>
      <h3 className={values.name.trim() ? undefined : styles.placeholder}><bdi>{values.name.trim() || t.noName}</bdi></h3>
      <p dir={values.description.trim() ? "auto" : undefined} className={values.description.trim() ? undefined : styles.placeholder}>
        {values.description.trim() || t.noDescription}
      </p>
      <dl>
        {summaries.map(([name, Icon]) => <div key={name}>
          <dt><Icon size={15} aria-hidden="true" />{t[name]}</dt>
          <dd className={summaryValues[name] ? undefined : styles.placeholder}>
            {summaryValues[name] || t.noValue}
          </dd>
        </div>)}
      </dl>
    </aside>}
  </div>;
}
