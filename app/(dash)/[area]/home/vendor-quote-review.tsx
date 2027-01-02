"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { countOf, type Option, type Product } from "../../../../lib/supplier-quotes";
import type { Locale } from "../../../../lib/catalog";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { FactoryProtected } from "./factory-protected-request";
import page from "./vendor-suppliers.module.css";

type QuoteOption = Pick<Option, "id" | "labelAr" | "labelEn">;
export type QuoteProduct = Pick<Product, "id" | "nameAr" | "nameEn" | "minimum"> & {
  options?: QuoteOption[];
};

export function VendorQuoteReview({ supplier, products, lang, back, previous, next }: {
  supplier: string;
  products: QuoteProduct[];
  lang: Locale;
  back: string;
  previous?: string;
  next?: string;
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [optionId, setOptionId] = useState("");
  const [quantity, setQuantity] = useState(String(products[0]?.minimum ?? ""));
  const [attempted, setAttempted] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const optionInput = useRef<HTMLSelectElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const moveFocus = useRef(false);

  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const number = (value: number) => value.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB");
  const productName = (product: QuoteProduct) => lang === "ar" ? product.nameAr : product.nameEn;
  const optionName = (option: QuoteOption) => lang === "ar" ? option.labelAr : option.labelEn;
  const product = products.find(({ id }) => id === productId);
  const option = product?.options?.find(({ id }) => id === optionId);
  const count = countOf(quantity);
  const optionError = Boolean(product?.options && !option);
  const countError = count === null ? t("أدخل عددًا صحيحًا من ١ إلى ١٬٠٠٠٬٠٠٠.", "Enter a whole number from 1 to 1,000,000.")
    : product && count < product.minimum ? t("الكمية أقل من الحد الأدنى.", "Quantity is below the minimum.") : "";
  const cancel = <a className={styles.secondary} href={back}>{t("إلغاء", "Cancel")}</a>;

  useLayoutEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [reviewing]);

  function changeProduct(id: string) {
    const next = products.find(product => product.id === id);
    if (!next) return;
    setProductId(next.id);
    setOptionId("");
    setQuantity(String(next.minimum));
    setAttempted(false);
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (optionError) optionInput.current?.focus();
    else if (countError) quantityInput.current?.focus();
    else {
      moveFocus.current = true;
      setReviewing(true);
      setAttempted(false);
    }
  }

  const pagination = (previous || next) && <nav className={page.actions} aria-label={t("صفحات المنتجات", "Product pages")}>
    {previous && <a className={styles.secondary} href={previous}>{t("المنتجات السابقة", "Previous products")}</a>}
    {next && <a className={styles.secondary} href={next}>{t("المنتجات التالية", "Next products")}</a>}
  </nav>;

  return <FactoryProtected>
    <section className={styles.panel} aria-labelledby="quote-preview-heading">
      <h2 id="quote-preview-heading" tabIndex={-1} ref={heading}>{reviewing
        ? t("مراجعة طلب عرض السعر (معاينة)", "Review quote request (preview)")
        : t("معاينة طلب عرض السعر", "Quote request preview")}</h2>
      {!product ? <>
        <p>{t("لا توجد منتجات متاحة لطلب عرض سعر.", "There are no products available for a quote request.")}</p>
        <div className={page.actions}>{cancel}</div>
      </> : reviewing && count !== null ? <>
        <dl className={page.reviewDetails}>
          <div><dt>{t("المورّد", "Supplier")}</dt><dd>{supplier}</dd></div>
          <div><dt>{t("المنتج", "Product")}</dt><dd>{productName(product)}</dd></div>
          {option && <div><dt>{t("الخيار", "Option")}</dt><dd>{optionName(option)}</dd></div>}
          <div><dt>{t("الكمية", "Quantity")}</dt><dd>{number(count)}</dd></div>
        </dl>
        <div className={page.actions}>
          <button type="button" className={styles.primary} onClick={() => {
            moveFocus.current = true;
            setReviewing(false);
          }}>{t("العودة للتعديل", "Back to edit")}</button>
          {cancel}
        </div>
      </> : <>
        <p className={styles.muted}>{supplier}</p>
        <form className={page.quoteForm + " " + page.form} onSubmit={review} noValidate>
          <div className={page.quoteField + " " + page.quoteProduct}>
            <label htmlFor="quote-preview-product">{t("المنتج", "Product")}</label>
            <select id="quote-preview-product" value={product.id} onChange={event => changeProduct(event.target.value)}>
              {products.map(product => <option key={product.id} value={product.id}>{productName(product)}</option>)}
            </select>
          </div>
          {product.options && <div className={page.quoteField}>
            <label htmlFor="quote-preview-option">{t("الخيار", "Option")}</label>
            <select id="quote-preview-option" required ref={optionInput} value={optionId}
              aria-invalid={attempted && optionError || undefined}
              aria-describedby={attempted && optionError ? "quote-preview-option-error" : undefined}
              onChange={event => setOptionId(event.target.value)}>
              <option value="" disabled>{t("اختر خيارًا", "Choose an option")}</option>
              {product.options.map(option => <option key={option.id} value={option.id}>{optionName(option)}</option>)}
            </select>
            {attempted && optionError && <span className={page.quoteError} id="quote-preview-option-error" role="alert">
              {t("اختر خيارًا لهذا المنتج.", "Choose an option for this product.")}
            </span>}
          </div>}
          <div className={page.quoteField}>
            <label htmlFor="quote-preview-quantity">{t("الكمية", "Quantity")}</label>
            <input id="quote-preview-quantity" ref={quantityInput} required dir="ltr" inputMode="numeric" autoComplete="off"
              aria-invalid={attempted && Boolean(countError) || undefined}
              aria-describedby={attempted && countError ? "quote-preview-minimum quote-preview-quantity-error" : "quote-preview-minimum"}
              value={quantity} onChange={event => setQuantity(event.target.value)} />
            <span className={styles.muted} id="quote-preview-minimum">
              {t("الحد الأدنى للكمية", "Minimum quantity")} <bdi>{number(product.minimum)}</bdi>
            </span>
            {attempted && countError && <span className={page.quoteError} id="quote-preview-quantity-error" role="alert">{countError}</span>}
          </div>
          <div className={page.actions}>
            <button className={styles.primary}>{t("مراجعة الطلب", "Review request")}</button>
            {cancel}
          </div>
        </form>
      </>}
      {!reviewing && pagination}
    </section>
  </FactoryProtected>;
}
