"use client";
import { ChevronLeft, ChevronRight, ImageOff, X, ZoomIn } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import css from "./product-gallery.module.css";
import { openForm } from "./question";

/** W027, the pictures of one product: the large one, the row below it, and all of them in a window of their own. The row and
 * the arrows are there from two pictures on. */
export function ProductGallery({ lang, name, pictures, chosen, children }: {
  lang: Locale;
  name: string;
  /** Their addresses, the first one first. */
  pictures: string[];
  /** The picture of the choice the person made, such as a colour. It comes to the front when the choice changes. */
  chosen?: string | null;
  /** What lies over the large picture: the discount, the heart, sharing. */
  children?: React.ReactNode;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const id = useId(), dialog = useRef<HTMLDialogElement>(null);
  const [picked, pick] = useState(0);
  // Another product, or fewer pictures than before.
  const at = picked < pictures.length ? picked : 0, many = pictures.length > 1;
  const alt = (index: number) => many ? t(`${name}، صورة ${index + 1} من ${pictures.length}`, `${name}, picture ${index + 1} of ${pictures.length}`) : t("صورة المنتج: ", "Product photo: ") + name;

  const front = chosen ? pictures.indexOf(chosen) : -1;
  useEffect(() => { if (front >= 0) pick(front); }, [front]);

  const step = (by: number) => pick((at + by + pictures.length) % pictures.length);
  function keys(event: React.KeyboardEvent) {
    const ahead = lang === "ar" ? "ArrowLeft" : "ArrowRight", back = lang === "ar" ? "ArrowRight" : "ArrowLeft";
    if (!many || event.key !== ahead && event.key !== back) return;
    event.preventDefault();
    step(event.key === ahead ? 1 : -1);
  }
  const small = (index: number) => (
    <button type="button" aria-current={index === at || undefined} aria-label={alt(index)} onClick={() => pick(index)}><img src={pictures[index]} alt="" loading="lazy" /></button>
  );

  return (
    <div className={css.pictures}>
      <div className={css.large}>
        {pictures.length ? (
          <button type="button" className={css.open} aria-haspopup="dialog" onClick={() => openForm(dialog.current!)}>
            <img src={pictures[at]} alt={alt(at)} /><span className={css.zoom}><ZoomIn size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("تكبير", "Enlarge")}</span></span></button>
        ) : <p className={css.none}><ImageOff size={64} strokeWidth={1.1} aria-hidden="true" />{t("لا توجد صورة لهذا المنتج بعد", "There is no picture of this product yet")}</p>}
        {children}
      </div>
      {many && <ul className={css.row} aria-label={t("صور المنتج", "Product pictures")}>{pictures.map((src, index) => <li key={src}>{small(index)}</li>)}</ul>}

      {pictures.length > 0 && (
        <dialog ref={dialog} className={css.viewer} aria-labelledby={id + "title"} onKeyDown={keys} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
          <div className={css.inside}>
            <div className={css.head}><h2 id={id + "title"}>{t("صور المنتج", "Product pictures")}</h2>
              <button type="button" data-safe="" className={css.close} aria-label={t("إغلاق", "Close")} onClick={() => dialog.current?.close()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
            <div className={css.body} data-many={many || undefined}>
              <div className={css.main}>
                <img src={pictures[at]} alt={alt(at)} />
                {many && <>
                  <button type="button" className={css.back} aria-label={t("الصورة السابقة", "Previous picture")} onClick={() => step(-1)}>{lang === "ar" ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}</button>
                  <button type="button" className={css.next} aria-label={t("الصورة التالية", "Next picture")} onClick={() => step(1)}>{lang === "ar" ? <ChevronLeft aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}</button>
                </>}
              </div>
              {many && <ul className={css.list}>{pictures.map((src, index) => <li key={src}>{small(index)}</li>)}</ul>}
              <p className="spoken" role="status">{alt(at)}</p>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
