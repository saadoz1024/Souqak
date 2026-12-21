"use client";

import { createContext, useContext, useId, useRef, useState, type ReactNode } from "react";
import type { Locale } from "../../lib/catalog";
import {
  previewDeliveryOptions,
  validatePreviewDelivery,
} from "./options";
import styles from "./guest-checkout-preview.module.css";

const PreviewPermission = createContext(false);

export function GuestCheckoutPreviewPermission({
  allowed,
  children,
}: {
  allowed: boolean;
  children: ReactNode;
}) {
  return <PreviewPermission.Provider value={allowed}>{children}</PreviewPermission.Provider>;
}

const copy = {
  ar: {
    open: "فتح معاينة إتمام الطلب",
    title: "معاينة إتمام الطلب",
    note: "هذه معاينة محلية بخيارات توصيل افتراضية. الطلب والدفع غير متاحين.",
    selected: "المنتجات المختارة",
    subtotal: "المجموع الفرعي للسلة",
    gift: "تحديد المنتجات المختارة كهدية",
    giftSummary: "هدية",
    yes: "نعم",
    no: "لا",
    delivery: "خيار التوصيل التجريبي",
    choose: "اختر خيارًا",
    error: "اختر خيار توصيل تجريبيًا.",
    review: "مراجعة خيارات المعاينة",
    edit: "تعديل خيارات المعاينة",
    payment: "طرق الدفع",
    card: "بطاقة ائتمان أو خصم — غير متاحة",
    cash: "الدفع عند الاستلام — غير متاح",
    back: "العودة إلى السلة",
  },
  en: {
    open: "Open checkout preview",
    title: "Checkout preview",
    note: "This local preview uses sample delivery options. Ordering and payment are unavailable.",
    selected: "Selected items",
    subtotal: "Basket subtotal",
    gift: "Mark selected items as a gift",
    giftSummary: "Gift",
    yes: "Yes",
    no: "No",
    delivery: "Sample delivery option",
    choose: "Choose an option",
    error: "Choose a sample delivery option.",
    review: "Review preview choices",
    edit: "Edit preview choices",
    payment: "Payment methods",
    card: "Credit or debit card — unavailable",
    cash: "Cash on delivery — unavailable",
    back: "Back to basket",
  },
};

export function GuestCheckoutPreview({
  lang,
  lines,
  subtotal,
}: {
  lang: Locale;
  lines: { slug: string; name: string; quantity: number }[];
  subtotal: string;
}) {
  const allowed = useContext(PreviewPermission);
  const labels = copy[lang];
  const id = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const deliveryField = useRef<HTMLSelectElement>(null);
  const [gift, setGift] = useState(false);
  const [delivery, setDelivery] =
    useState<ReturnType<typeof validatePreviewDelivery>>(null);
  const [showError, setShowError] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const deliveryError = showError && !delivery;

  if (!allowed) return null;

  function resetChoices() {
    setGift(false);
    setDelivery(null);
    setShowError(false);
    setReviewing(false);
  }

  function open() {
    resetChoices();
    modal.current?.showModal();
    title.current?.focus();
  }

  function review() {
    if (!delivery) {
      setShowError(true);
      deliveryField.current?.focus();
      return;
    }
    setReviewing(true);
    title.current?.focus();
  }

  function edit() {
    setReviewing(false);
    title.current?.focus();
  }

  return (
    <>
      <button type="button" className="outline" onClick={open}>
        {labels.open}
      </button>
      <dialog
        ref={modal}
        className={styles.dialog}
        lang={lang}
        dir={lang === "ar" ? "rtl" : "ltr"}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-note`}
        onClose={(event) => {
          if (!event.currentTarget.open) resetChoices();
        }}
      >
        <div className={styles.content}>
          <header>
            <h2 ref={title} id={`${id}-title`} tabIndex={-1}>
              {labels.title}
            </h2>
            <p className={styles.note} id={`${id}-note`}>
              {labels.note}
            </p>
          </header>
          <section className={styles.summary}>
            <h3 id={`${id}-selected`}>{labels.selected}</h3>
            <ul aria-labelledby={`${id}-selected`}>
              {lines.map(({ slug, name, quantity }) => (
                <li key={slug}>
                  <bdi>{name}</bdi>
                  <bdi>{quantity.toLocaleString(lang)} ×</bdi>
                </li>
              ))}
            </ul>
            <dl>
              <div>
                <dt>{labels.subtotal}</dt>
                <dd>
                  <bdi>{subtotal}</bdi>
                </dd>
              </div>
              {reviewing && delivery && (
                <>
                  <div>
                    <dt>{labels.giftSummary}</dt>
                    <dd>{gift ? labels.yes : labels.no}</dd>
                  </div>
                  <div>
                    <dt>{labels.delivery}</dt>
                    <dd>{previewDeliveryOptions[delivery][lang]}</dd>
                  </div>
                </>
              )}
            </dl>
          </section>
          {reviewing ? (
            <section
              aria-labelledby={`${id}-payment`}
              className={styles.payment}
            >
              <h3 id={`${id}-payment`}>{labels.payment}</h3>
              <button className="outline" type="button" disabled>
                {labels.card}
              </button>
              <button className="outline" type="button" disabled>
                {labels.cash}
              </button>
            </section>
          ) : (
            <div className={styles.choices}>
              <label className={styles.gift}>
                <input
                  type="checkbox"
                  checked={gift}
                  onChange={(event) => setGift(event.currentTarget.checked)}
                />
                {labels.gift}
              </label>
              <div className={styles.delivery}>
                <label htmlFor={`${id}-delivery`}>{labels.delivery}</label>
                <select
                  ref={deliveryField}
                  id={`${id}-delivery`}
                  value={delivery ?? ""}
                  onChange={(event) =>
                    setDelivery(
                      validatePreviewDelivery(event.currentTarget.value),
                    )
                  }
                  required
                  aria-invalid={deliveryError || undefined}
                  aria-describedby={deliveryError ? `${id}-error` : undefined}
                >
                  <option value="">{labels.choose}</option>
                  {Object.entries(previewDeliveryOptions).map(
                    ([value, label]) => (
                      <option value={value} key={value}>
                        {label[lang]}
                      </option>
                    ),
                  )}
                </select>
                {deliveryError && (
                  <p id={`${id}-error`} role="alert" className={styles.error}>
                    {labels.error}
                  </p>
                )}
              </div>
            </div>
          )}
          <div className={styles.actions}>
            <button
              className="primary"
              type="button"
              onClick={reviewing ? edit : review}
            >
              {reviewing ? labels.edit : labels.review}
            </button>
            <button
              className="outline"
              type="button"
              onClick={() => modal.current?.close()}
            >
              {labels.back}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
