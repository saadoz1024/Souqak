"use client";

import { useId, useRef, useState } from "react";
import { Copy, Share2, X } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import styles from "./product-share.module.css";

const destinations = [
  { ar: "واتساب", en: "WhatsApp" },
  { ar: "إنستغرام", en: "Instagram" },
  { ar: "فيسبوك", en: "Facebook" },
  { ar: "X (تويتر)", en: "X (Twitter)" },
  { ar: "ماسنجر", en: "Messenger" },
  { ar: "لينكد إن", en: "LinkedIn" },
];

export function ProductShare({
  origin,
  product,
  lang,
}: {
  origin: string;
  product: Pick<Product, "slug">;
  lang: Locale;
}) {
  const ar = lang === "ar";
  const title = ar ? "مشاركة المنتج" : "Share product";
  const permalink = new URL("/product/" + encodeURIComponent(product.slug), origin);
  permalink.searchParams.set("lang", lang);
  const url = permalink.href;
  const titleId = useId();
  const urlId = useId();
  const availabilityId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const [status, setStatus] = useState<"copied" | "manual" | null>(null);

  async function copy() {
    const current = ++request.current;
    setStatus(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(url);
      if (dialog.current?.open && request.current === current) setStatus("copied");
    } catch {
      if (dialog.current?.open && request.current === current) {
        setStatus("manual");
        field.current?.focus();
        field.current?.select();
      }
    }
  }

  return (
    <>
      <button
        ref={trigger}
        className={`outline ${styles.trigger}`}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          ++request.current;
          setStatus(null);
          dialog.current?.showModal();
          close.current?.focus();
        }}
      >
        <Share2 size={18} aria-hidden="true" />
        {title}
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={titleId}
        lang={lang}
        dir={ar ? "rtl" : "ltr"}
        onClose={(event) => {
          if (!event.currentTarget.open) trigger.current?.focus({ preventScroll: true });
        }}
      >
        <div className={styles.content}>
          <header className={styles.header}>
            <h2 id={titleId}>{title}</h2>
            <button
              ref={close}
              type="button"
              className={styles.iconButton}
              aria-label={ar ? "إغلاق" : "Close"}
              onClick={() => dialog.current?.close()}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <label htmlFor={urlId}>{ar ? "رابط المنتج" : "Product link"}</label>
          <div className={styles.link}>
            <input id={urlId} ref={field} type="text" dir="ltr" value={url} readOnly />
            <button
              type="button"
              className={styles.iconButton}
              aria-label={ar ? "نسخ الرابط" : "Copy link"}
              onClick={copy}
            >
              <Copy size={20} aria-hidden="true" />
            </button>
          </div>
          <p role="status" className={styles.status}>
            {status === "copied"
              ? ar ? "تم نسخ الرابط." : "Link copied."
              : status === "manual"
                ? ar ? "حدّد الرابط وانسخه يدويًا." : "Select and copy the link manually."
                : null}
          </p>
          <p className={styles.divider}>{ar ? "أو شارك إلى" : "Or share to"}</p>
          <div className={styles.destinations}>
            {destinations.map((destination) => (
              <button key={destination.en} type="button" aria-describedby={availabilityId} disabled>
                <bdi>{destination[lang]}</bdi>
              </button>
            ))}
          </div>
          <p id={availabilityId} className={styles.availability}>
            {ar ? "المشاركة المباشرة غير متاحة. يمكنك نسخ الرابط." : "Direct sharing is unavailable. You can copy the link."}
          </p>
        </div>
      </dialog>
    </>
  );
}
