"use client";
import { useEffect, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { countItems, pieces, readStored, storedLines } from "../../lib/shop-basket";
import type { Visitor } from "../../lib/visitor";
import { CloseButton, HeaderWindow, useHeaderWindow } from "./header-window";
import css from "./basket-window.module.css";

/** The basket button. Only the empty basket has a drawn window (W008): with items in it, and while nobody knows, the button leads to
 * the basket's own page. */
export function BasketWindow({ lang, basket, visitor, owner }: { lang: Locale; basket: number | null; visitor: Visitor; owner?: string | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const own = useHeaderWindow();
  // Another tab may have filled the account's basket since this page came. The one of the device is followed by the page itself.
  const [now, setNow] = useState<number | "reading" | "failed">(0);
  useEffect(() => {
    if (!own.open || visitor !== "in") return;
    let here = true;
    setNow("reading");
    void readStored(fetch, owner ?? null).then(read => { if (here) setNow("value" in read ? pieces(storedLines(read.value, lang)) : "failed"); });
    return () => { here = false; };
  }, [own.open, visitor, owner, lang]);

  const picture = <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M2.2 1.9h.9q1.8 0 2 2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><path d="M4.9 3.3h14.5q1.7 0 1.6 1.7l-.1 1.7h-16z" /><rect x="4" y="8.5" width="17" height="8.2" rx="2.3" /><circle cx="8.2" cy="20.5" r="1.75" /><circle cx="16.2" cy="20.5" r="1.75" /></svg>;
  const name = basket === null ? t("السلة", "Cart") : t("السلة، ", "Cart, ") + basket;
  if (basket !== 0) {
    return <a className="action" href="/basket" aria-label={name}>{picture}{basket !== null && <span className="badge" aria-hidden="true">{basket}</span>}</a>;
  }
  const title = t("عربة التسوق", "Shopping cart");
  return (
    <>
      <button {...own.button} className={`action ${own.open ? css.pressed : ""}`} aria-label={name} onClick={own.toggle}>
        {picture}<span className="badge" aria-hidden="true">0</span>
      </button>
      <HeaderWindow of={own} label={title} className={css.place} shade>
        <div className={css.head}><h2>{title}</h2><CloseButton lang={lang} close={own.close} /></div>
        <div className={css.body} role="status">
          {now === 0 && <svg viewBox="0 0 60 60" width="60" height="60" fill="none" aria-hidden="true"><path d="M1 10h9q2 0 2 2v32h42M12 20h46" stroke="#e9ebf0" strokeWidth="4" /><path d="M12 22h46l-7 21H12z" fill="#686e7d" /><path d="M20 28v11m8-11v11m8-11v11m8-11v11" stroke="#9fa5b2" strokeWidth="2" /><circle cx="34" cy="13" r="14" fill="#f1f3f7" /><path d="m28.5 7.5 11 11m0-11-11 11" stroke="#686e7d" strokeWidth="2.2" /><circle cx="18" cy="53" r="4.5" fill="#9fa5b2" stroke="#4e5663" strokeWidth="3" /><circle cx="46" cy="53" r="4.5" fill="#9fa5b2" stroke="#4e5663" strokeWidth="3" /></svg>}
          <p>{now === "reading" ? t("جارٍ التحميل…", "Loading…")
            : now === "failed" ? t("تعذّرت قراءة سلتك الآن. افتح صفحة السلة للمحاولة مرة أخرى.", "Your cart could not be read right now. Open the cart page to try again.")
            : now > 0 ? t(`في سلتك الآن: ${countItems(now, lang)}.`, `In your cart now: ${countItems(now, lang)}.`)
            : <>{t("لا توجد عناصر بعد.", "No items yet.")}<br />{t("املأ عربة التسوق الخاصة بك الآن!", "Fill your shopping cart now!")}</>}</p>
        </div>
        {now === 0 && <p className={css.sum}><span>{t("المجموع الفرعي (0 عنصر)", "Subtotal (0 items)")}</span><bdi>{t("0 ر.س", "SAR 0")}</bdi></p>}
        {now === "failed" || typeof now === "number" && now > 0
          ? <a className={css.keep} href="/basket">{t("عرض السلة", "View cart")}</a>
          : <button type="button" className={css.keep} onClick={own.close}>{t("متابعة التسوق", "Keep shopping")}</button>}
      </HeaderWindow>
    </>
  );
}
