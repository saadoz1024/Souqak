"use client";

import { useId, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import type { Locale, Product } from "../lib/catalog";
import styles from "./product-share.module.css";

export function ProductShare({
  origin,
  product,
  lang,
}: {
  origin: string;
  product: Pick<Product, "slug" | "name">;
  lang: Locale;
}) {
  const ar = lang === "ar";
  const title = ar ? "مشاركة المنتج" : "Share product";
  const permalink = new URL("/product/" + encodeURIComponent(product.slug), origin);
  permalink.searchParams.set("lang", lang);
  const url = permalink.href;
  const titleId = useId();
  const urlId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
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
          cancel.current?.focus();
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
        <h2 id={titleId}>{title}</h2>
        <p><bdi>{product.name[lang]}</bdi></p>
        <label htmlFor={urlId}>{ar ? "رابط المنتج" : "Product link"}</label>
        <input id={urlId} ref={field} type="text" dir="ltr" value={url} readOnly />
        <p role="status" className={styles.status}>
          {status === "copied"
            ? ar ? "تم نسخ الرابط." : "Link copied."
            : status === "manual"
              ? ar ? "حدّد الرابط وانسخه يدويًا." : "Select and copy the link manually."
              : null}
        </p>
        <div className={styles.actions}>
          <button
            ref={cancel}
            type="button"
            className="outline"
            onClick={() => dialog.current?.close()}
          >
            {ar ? "إلغاء" : "Cancel"}
          </button>
          <button type="button" className="primary" onClick={copy}>
            {ar ? "نسخ الرابط" : "Copy link"}
          </button>
        </div>
      </dialog>
    </>
  );
}
