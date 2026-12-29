"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Eye, X } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import connected from "./factory-connected.module.css";
import order from "./vendor-order-drawer.module.css";
import { ProductChoiceLink } from "./vendor-product-choice";
import own from "./vendor-product-drawer.module.css";

/** V054, to read: one product over the list it was opened from, in the drawer of V012 (vendor-order-drawer.tsx). Its address
 * holds the list's own choices, so closing it is going to the address of the list. */
export function VendorProductDrawer({ lang, number, closeHref, children }: {
  lang: Locale;
  number?: number;
  closeHref: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null);
  const leave = () => location.assign(closeHref);

  useLayoutEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    title.current!.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  return <dialog ref={box} className={`${drawer.drawer} ${connected.connected} ${order.drawer}`} aria-labelledby="product-title"
    onCancel={event => { event.preventDefault(); leave(); }}
    onClick={event => { if (event.target === event.currentTarget) leave(); }}>
    <div className={drawer.sheet}>
      <header className={drawer.head}>
        <div>
          <h2 id="product-title" ref={title} tabIndex={-1}>{lang === "ar" ? "تفاصيل المنتج" : "Product details"}</h2>
          {number !== undefined && <p><bdi>#{number}</bdi></p>}
        </div>
        <a className={drawer.x} href={closeHref} data-testid="back" aria-label={lang === "ar" ? "العودة إلى المنتجات" : "Back to products"}>
          <X size={24} strokeWidth={1.5} aria-hidden="true" />
        </a>
      </header>
      {/* It scrolls, so the keyboard has to reach it. */}
      <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="product-title">{children}</div>
    </div>
  </dialog>;
}

/** Two lines, as drawn. The button is there only when there is more. */
export function VendorProductText({ lang, text }: { lang: Locale; text: string }) {
  const words = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const seen = words.current!;
    // Whether it is cut changes with the width and when the font arrives. Open, it says nothing about that.
    const watch = new ResizeObserver(() => { if (!open) setLong(seen.scrollHeight > seen.clientHeight + 1); });
    watch.observe(seen);
    return () => watch.disconnect();
  }, [open]);

  return <div className={own.text}>
    <p ref={words} id="product-text" data-open={open}><bdi>{text}</bdi></p>
    {long && <button type="button" aria-expanded={open} aria-controls="product-text" onClick={() => setOpen(!open)}>
      {open ? lang === "ar" ? "عرض أقل" : "Show less" : lang === "ar" ? "عرض المزيد" : "Show more"}</button>}
  </div>;
}

/** Opens a product and takes the chosen products along. The browser's Back then returns to this row, as closing the product does. */
export function VendorProductLink({ lang, href, id, nameId }: { lang: Locale; href: string; id: string; nameId: string }) {
  const self = "product-" + id;
  return <ProductChoiceLink id={self} className={own.open} href={href} aria-label={lang === "ar" ? "عرض التفاصيل" : "View details"}
    aria-labelledby={`${self} ${nameId}`}><Eye size={18} strokeWidth={1.5} aria-hidden="true" /></ProductChoiceLink>;
}
