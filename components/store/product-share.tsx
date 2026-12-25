"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { productAddress, sharePlaces } from "../../lib/product-page";
import { openForm } from "./question";
import css from "./product-share.module.css";

type Props = { lang: Locale; slug: string; name: string };

/** The round button on the picture, and the window with the link of the product (W030). */
export function ProductShare({ className, ...product }: Props & { className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" aria-label={product.lang === "ar" ? "مشاركة المنتج" : "Share this product"} onClick={() => setOpen(true)}>
        <Icon d="M12 15V4M8.5 7 12 3.5 15.5 7M7 11H5v9h14v-9h-2" />
      </button>
      {open && <ShareBox {...product} close={() => setOpen(false)} />}
    </>
  );
}

function ShareBox({ lang, slug, name, close }: Props & { close: () => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null), id = useId();
  // Only a press draws this window, so the browser's own address is known. Whoever opens the link reads their own language.
  const [url] = useState(() => new URL(productAddress(slug), location.href).href);
  const [told, tell] = useState<string | null>(null);
  useEffect(() => openForm(box.current!), []);

  /** `place`: a network that takes no link from a page, so the person pastes it there. */
  async function copy(place?: string) {
    // The same words a second time are read out again.
    tell(null);
    try {
      await navigator.clipboard.writeText(url);
      tell(place ? t(`نُسخ الرابط، الصقه في ${place}`, `Link copied, paste it in ${place}`) : t("تم نسخ الرابط", "Link copied"));
    } catch {
      field.current?.focus();
      field.current?.select();
      tell(t("حدّدنا الرابط، انسخه يدويًا", "Link selected, copy it by hand"));
    }
  }

  return (
    <dialog className={css.share} ref={box} aria-labelledby={id} onClose={close} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className={css.sheet}>
        <div className={css.head}>
          <h2 id={id}>{t("مشاركة المنتج", "Share this product")}</h2>
          <button type="button" className={css.close} data-safe aria-label={t("إغلاق", "Close")} onClick={() => box.current!.close()}><Icon d="m6 6 12 12M18 6 6 18" /></button>
        </div>
        <label className={css.label} htmlFor={id + "link"}>{t("رابط المنتج", "Product link")}</label>
        <div className={css.link}>
          <input id={id + "link"} ref={field} type="text" dir="ltr" readOnly value={url} />
          <button type="button" aria-label={t("نسخ الرابط", "Copy the link")} onClick={() => void copy()}><Icon d="M9.5 7.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM4.8 16.5a2 2 0 0 1-1.3-1.9V5.5a2 2 0 0 1 2-2h9.1a2 2 0 0 1 1.9 1.3" /></button>
        </div>
        <p className={css.or} role="status">{told ?? t("أو شارك إلى", "or share to")}</p>
        <div className={css.places}>
          {Object.entries(sharePlaces).map(([key, { name: words, address }]) => {
            const place = words[lang === "ar" ? 0 : 1];
            return address ? (
              <a key={key} href={address(url, name)} target="_blank" rel="noopener noreferrer">{place}<span className="spoken"> {t("(يفتح في نافذة جديدة)", "(opens in a new window)")}</span></a>
            ) : <button type="button" key={key} onClick={() => void copy(place)}>{place}</button>;
          })}
        </div>
      </div>
    </dialog>
  );
}

const Icon = ({ d }: { d: string }) =>
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
