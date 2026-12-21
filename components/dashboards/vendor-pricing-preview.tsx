"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import styles from "./vendor-inventory.module.css";

const copy = {
  ar: {
    title: "إضافة منتج جديد",
    pricing: "السعر والمخزون",
    price: "سعر البيع (ر.س.)",
    stock: "الكمية المتاحة",
    priceError: "أدخل سعرًا بالأرقام مع منزلتين عشريتين على الأكثر.",
    stockError: "أدخل الكمية كعدد صحيح غير سالب.",
    shipping: "معلومات الشحن",
    method: "طريقة الشحن",
    sampleMethod: "شحن عادي",
    delivery: "مدة التوصيل المتوقعة",
    sampleDelivery: "٢–٥ أيام عمل",
    next: "التالي",
    back: "العودة",
  },
  en: {
    title: "Add a new product",
    pricing: "Price and stock",
    price: "Selling price (SAR)",
    stock: "Available quantity",
    priceError: "Enter a price in digits with up to two decimal places.",
    stockError: "Enter a whole number of zero or more.",
    shipping: "Shipping information",
    method: "Shipping method",
    sampleMethod: "Standard shipping",
    delivery: "Estimated delivery",
    sampleDelivery: "2–5 business days",
    next: "Next",
    back: "Back",
  },
};

function normalizeNumber(value: string) {
  return value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace("٫", ".");
}

export function VendorPricingPreview({ lang }: { lang: keyof typeof copy }) {
  const t = copy[lang];
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [checked, setChecked] = useState(false);
  const [shipping, setShipping] = useState(false);
  const priceInput = useRef<HTMLInputElement>(null);
  const stockInput = useRef<HTMLInputElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const shippingHeading = useRef<HTMLHeadingElement>(null);
  const historyScope = useRef<string | null>(null);
  const returning = useRef(false);
  const focusStage = useRef(false);
  const priceValid = /^\d+(?:\.\d{1,2})?$/.test(normalizeNumber(price));
  const stockValid = /^\d+$/.test(normalizeNumber(stock));

  useEffect(() => {
    const scope = crypto.randomUUID();
    historyScope.current = scope;
    const restore = (event: PopStateEvent) => {
      returning.current = false;
      focusStage.current = true;
      setShipping(event.state?.souqakPricingShipping === scope);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useEffect(() => {
    if (!focusStage.current) return;
    focusStage.current = false;
    (shipping ? shippingHeading.current : nextButton.current)?.focus();
  }, [shipping]);

  function continueToShipping(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!priceValid || !stockValid) {
      (priceValid ? stockInput.current : priceInput.current)?.focus();
      return;
    }
    if (
      !historyScope.current ||
      window.history.state?.souqakPricingShipping === historyScope.current
    )
      return;
    window.history.pushState(
      { souqakPricingShipping: historyScope.current },
      "",
    );
    focusStage.current = true;
    setShipping(true);
  }

  function back() {
    if (returning.current) return;
    returning.current = true;
    window.history.back();
  }

  return (
    <main
      className={`${styles.screen} ${styles.page}`}
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <h1>{t.title}</h1>
      {shipping ? (
        <section className={styles.card} aria-labelledby="shipping-title">
          <h2 id="shipping-title" ref={shippingHeading} tabIndex={-1}>
            {t.shipping}
          </h2>
          <dl className={styles.quantity}>
            <dt>{t.method}</dt>
            <dd>{t.sampleMethod}</dd>
            <dt>{t.delivery}</dt>
            <dd>{t.sampleDelivery}</dd>
          </dl>
          <button type="button" className={styles.control} onClick={back}>
            {t.back}
          </button>
        </section>
      ) : (
        <section className={styles.card} aria-labelledby="pricing-title">
          <h2 id="pricing-title">{t.pricing}</h2>
          <form className={styles.form} onSubmit={continueToShipping}>
            <p>
              <label htmlFor="selling-price">{t.price}</label>
              <input
                id="selling-price"
                ref={priceInput}
                dir="ltr"
                inputMode="decimal"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                aria-invalid={checked && !priceValid}
                aria-describedby={
                  checked && !priceValid ? "selling-price-error" : undefined
                }
              />
              {checked && !priceValid && (
                <span
                  id="selling-price-error"
                  className={styles.status}
                  role="alert"
                >
                  {t.priceError}
                </span>
              )}
            </p>
            <p>
              <label htmlFor="available-stock">{t.stock}</label>
              <input
                id="available-stock"
                ref={stockInput}
                dir="ltr"
                inputMode="numeric"
                value={stock}
                onChange={(event) => setStock(event.target.value)}
                aria-invalid={checked && !stockValid}
                aria-describedby={
                  checked && !stockValid ? "available-stock-error" : undefined
                }
              />
              {checked && !stockValid && (
                <span
                  id="available-stock-error"
                  className={styles.status}
                  role="alert"
                >
                  {t.stockError}
                </span>
              )}
            </p>
            <button type="submit" className={styles.primary} ref={nextButton}>
              {t.next}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
