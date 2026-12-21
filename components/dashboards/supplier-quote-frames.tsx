"use client";

import { useId, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Package, Plus, Search } from "lucide-react";
import styles from "./supplier-quote-frames.module.css";

const labels = {
  ar: {
    title: "إنشاء عرض سعر", quotes: "عروض الأسعار", steps: "خطوات إنشاء عرض سعر",
    products: "إضافة المنتجات", details: "تفاصيل العرض",
    summary: "ملخص العرض", productsHint: "أضف المنتجات والكميات المطلوبة",
    termsHint: "حدد شروط العرض والمعلومات الأساسية", next: "التالي", back: "العودة", cancel: "إلغاء",
    send: "إرسال العرض للتاجر", draft: "حفظ كمسودة", unavailable: "الإرسال والحفظ غير متاحين في المعاينة.",
    review: "مراجعة عرض السعر", reviewed: "عرض السعر جاهز للمراجعة", unsent: "هذه معاينة تجريبية. لم يُحفظ العرض أو يُرسل إلى التاجر.",
    addProduct: "إضافة منتج جديد",
    categoryUnavailable: "تعرض هذه المعاينة المنتجات المخصصة للعرض. استخدم الإغلاق لتجاهل التغييرات غير المطبقة.",
    searchProduct: "ابحث باسم المنتج أو رمز المنتج", noProducts: "لا توجد منتجات مطابقة.",
    apply: "إضافة المنتجات المحددة", selected: "المنتجات المحددة",
    sku: "رمز المنتج", categories: "التصنيفات", all: "الكل",
  },
  en: {
    title: "Quote preview", quotes: "Quotes", steps: "Quote steps",
    products: "Add products", details: "Quote details",
    summary: "Quote summary", productsHint: "Add products and requested quantities",
    termsHint: "Enter quote terms and basic information", next: "Next", back: "Back", cancel: "Cancel",
    send: "Send quote to merchant", draft: "Save as draft", unavailable: "Sending and saving are unavailable in this preview.",
    review: "Review quote", reviewed: "Quote ready for review", unsent: "This is a sample preview. The quote hasn’t been saved or sent to the merchant.",
    addProduct: "Add a product",
    categoryUnavailable: "This preview shows the assigned products. Use Close to discard unapplied changes.",
    searchProduct: "Search by product name or SKU", noProducts: "No matching products.",
    apply: "Add selected products", selected: "Selected products",
    sku: "SKU", categories: "Categories", all: "All",
  },
} as const;

type Lang = keyof typeof labels;
type QuoteFrame = "S004" | "S005";

export type SupplierQuoteProduct = {
  id: string;
  name: string;
  sku?: string;
  price?: string;
  stock?: string;
  artworkSrc?: string;
};

export type SupplierQuoteFramesProps = {
  lang: Lang;
  frame: QuoteFrame;
  onNext?: () => void;
  onBack?: () => void;
  onOpenProducts?: () => void;
  summary?: ReactNode;
  children?: ReactNode;
};

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\u0640\u064b-\u065f]/g, "").trim();
}

function SearchField({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.search}>
      <Search aria-hidden="true" size={20} />
      <input type="search" aria-label={label} placeholder={label} dir="auto" value={value}
        onChange={event => onChange(event.currentTarget.value)} />
    </label>
  );
}

export function SupplierQuoteFrames({ lang, frame,
  onNext, onBack, onOpenProducts, summary, children }: SupplierQuoteFramesProps) {
  const text = labels[lang];
  const title = useId();
  const unavailable = useId();
  const details = frame === "S005";
  const activeStep = details ? 1 : 0;
  const NextArrow = lang === "ar" ? ArrowLeft : ArrowRight;

  return (
    <section className={styles.frame} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} aria-labelledby={title} data-frame={frame}>
      <div className={styles.content}>
        <header className={styles.heading}>
          <h2 id={title}>{text.title}</h2>
          <p>{text.quotes} <span aria-hidden="true">/</span> {text.title}</p>
        </header>
        <ol className={styles.steps} aria-label={text.steps}>
          {[text.products, text.details].map((step, index) => (
            <li key={step} aria-current={index === activeStep ? "step" : undefined} data-reached={index <= activeStep}>
              <span aria-hidden="true">{index < activeStep ? <Check size={15} /> : index + 1}</span>
              {step}
            </li>
          ))}
        </ol>
        <div className={styles.workArea}>
          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div className={styles.heading}>
                <h3>{details ? text.details : text.products}</h3>
                <p>{details ? text.termsHint : text.productsHint}</p>
              </div>
              {!details && onOpenProducts && (
                <button className={styles.secondary} type="button" onClick={onOpenProducts}>
                  <Plus aria-hidden="true" size={18} /> {text.addProduct}
                </button>
              )}
            </header>
            {children}
          </section>
          {summary != null && (
            <aside className={styles.side}>
              <section className={styles.panel}><h3>{text.summary}</h3>{summary}</section>
            </aside>
          )}
        </div>
      </div>
      <footer className={styles.footer}>
        {details ? (
          <>
            {onNext && <button className={styles.primary} type="button" onClick={onNext}>{text.review}</button>}
            {onBack && <button className={styles.secondary} type="button" onClick={onBack}>{text.back}</button>}
            <button className={styles.secondary} type="button" disabled aria-describedby={unavailable}>{text.send}</button>
            <button className={styles.secondary} type="button" disabled aria-describedby={unavailable}>{text.draft}</button>
            <p id={unavailable} className={styles.unavailable}>{text.unavailable}</p>
          </>
        ) : (
          <>
            {onNext && (
              <button className={styles.primary} type="button" onClick={onNext}>
                {text.next} <NextArrow aria-hidden="true" size={18} />
              </button>
            )}
            {onBack && <button className={styles.secondary} type="button" onClick={onBack}>{text.back}</button>}
          </>
        )}
      </footer>
    </section>
  );
}

export function SupplierQuoteConfirmation({ lang, artworkSrc }: { lang: Lang; artworkSrc?: string }) {
  const text = labels[lang];
  return (
    <div className={`${styles.frame} ${styles.confirmation}`} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-frame="S006">
      {artworkSrc && <img className={styles.confirmationArt} src={artworkSrc} alt="" />}
      <h3>{text.reviewed}</h3>
      <p>{text.unsent}</p>
    </div>
  );
}

export type SupplierQuoteProductPickerProps = {
  lang: Lang;
  products: readonly SupplierQuoteProduct[];
  selectedIds: readonly string[];
  onToggle?: (id: string) => void;
  onApply?: () => void;
};

export function SupplierQuoteProductPicker({ lang, products, selectedIds, onToggle, onApply }: SupplierQuoteProductPickerProps) {
  const text = labels[lang];
  const [query, setQuery] = useState("");
  const term = normalize(query);
  const matches = products.filter(product => [product.name, product.sku].some(value => value && normalize(value).includes(term)));
  const count = products.filter(product => selectedIds.includes(product.id)).length;
  const availability = useId();

  return (
    <div className={`${styles.frame} ${styles.productPicker}`} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-frame="S007">
      <div className={styles.productFilters}>
        <SearchField label={text.searchProduct} value={query} onChange={setQuery} />
        <button type="button" className={styles.categories} aria-describedby={availability} disabled>
          <span>{text.categories} <strong>{text.all}</strong></span>
          <ChevronDown aria-hidden="true" size={16} />
        </button>
      </div>
      {matches.length === 0 ? <p role="status">{text.noProducts}</p> : (
        <ul className={styles.productGrid}>
          {matches.map(product => {
            const selected = selectedIds.includes(product.id);
            return (
              <li key={product.id} className={styles.productCard} data-selected={selected}>
                <div className={styles.productMedia}>
                  {product.artworkSrc
                    ? <img className={styles.productArt} src={product.artworkSrc} alt="" />
                    : <Package className={styles.productPlaceholder} aria-hidden="true" size={40} />}
                  <button type="button" className={styles.productToggle} aria-pressed={selected}
                    aria-label={product.name} disabled={!onToggle} onClick={() => onToggle?.(product.id)}>
                    {selected && <Check aria-hidden="true" size={16} />}
                  </button>
                </div>
                <div className={styles.productInfo}>
                  <h4><bdi>{product.name}</bdi></h4>
                  {product.sku && <p>{text.sku} <bdi>{product.sku}</bdi></p>}
                  {product.price && <strong><bdi>{product.price}</bdi></strong>}
                  {product.stock && <p><bdi>{product.stock}</bdi></p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <footer className={styles.productFooter}>
        <p id={availability} className={styles.unavailable}>{text.categoryUnavailable}</p>
        <p role="status">{text.selected} <bdi>{count.toLocaleString(lang === "ar" ? "ar-SA" : "en-SA")}</bdi></p>
        <div className={styles.productActions}>
          {onApply && <button type="button" className={styles.primary} disabled={!count} onClick={onApply}>{text.apply}</button>}
          <button type="button" className={styles.secondary} aria-describedby={availability} disabled>{text.cancel}</button>
        </div>
      </footer>
    </div>
  );
}
