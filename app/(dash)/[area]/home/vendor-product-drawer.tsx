"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Eye, ImageOff, X } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import connected from "./factory-connected.module.css";
import order from "./vendor-order-drawer.module.css";
import { ProductChoiceLink } from "./vendor-product-choice";
import own from "./vendor-product-drawer.module.css";

/** V054, to read: one product over the list it was opened from, in the drawer of V012 (vendor-order-drawer.tsx). Its address
 * holds the list's own choices, so closing it is going to the address of the list. */
export function VendorProductDrawer({ lang, number, closeHref, children, footer }: {
  lang: Locale;
  number?: number;
  closeHref: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const leave = () => location.assign(closeHref);

  useLayoutEffect(() => {
    const dialog = box.current!;
    dialog.showModal();
    (focused.current ?? title.current!).focus({ preventScroll: true });
    return () => {
      // If React restarts this effect on the same drawer, keep focus that was already restored.
      const active = document.activeElement;
      focused.current = active instanceof HTMLElement && dialog.contains(active) ? active : null;
      dialog.close();
    };
  }, []);

  return <dialog ref={box} className={`${drawer.drawer} ${connected.connected} ${order.drawer} ${own.panel}`} aria-labelledby="product-title"
    onCancel={event => { event.preventDefault(); leave(); }}
    onClick={event => { if (event.target === event.currentTarget) leave(); }}>
    <div className={drawer.sheet}>
      <header className={drawer.head}>
        <div>
          <h2 id="product-title" ref={title} tabIndex={-1} data-recheck-initial-focus="">{lang === "ar" ? "تفاصيل المنتج" : "Product details"}</h2>
          {number !== undefined && <p><bdi>#{number}</bdi></p>}
        </div>
        <a id="product-close" className={drawer.x} href={closeHref} data-testid="back"
          aria-label={lang === "ar" ? "العودة إلى المنتجات" : "Back to products"}>
          <X size={24} strokeWidth={1.5} aria-hidden="true" />
        </a>
      </header>
      {/* It scrolls, so the keyboard has to reach it. */}
      <div className={`${drawer.body} ${own.body}`} tabIndex={0} role="group" aria-labelledby="product-title">{children}</div>
      {footer && <footer className={`${drawer.foot} ${own.foot}`}>{footer}</footer>}
    </div>
  </dialog>;
}

export function VendorProductGallery({ ids, lang, name, store }: { ids: string[]; lang: Locale; name: string; store: string }) {
  const [selected, select] = useState<string>();
  const [failed, setFailed] = useState<string[]>([]);
  const available = ids.filter(id => !failed.includes(id));
  const shown = selected && available.includes(selected) ? selected : available[0];
  const source = (id: string) => `/api/files/${encodeURIComponent(id)}?as=${encodeURIComponent(store)}`;
  const skip = (id: string) => setFailed(previous => previous.includes(id) ? previous : [...previous, id]);

  const nothingLoaded = (image: HTMLImageElement | null, id: string) => {
    if (image?.complete && !image.naturalWidth) skip(id);
  };

  return <div className={own.gallery}>
    {shown ? <img key={shown} className={own.picture} alt={name} src={source(shown)} ref={image => nothingLoaded(image, shown)} onError={() => skip(shown)} />
      : <p className={own.imageWell} role="status"><ImageOff size={22} aria-hidden="true" />
        {lang === "ar" ? "صور المنتج غير متاحة هنا." : "Product images are unavailable here."}
      </p>}
    {available.length > 1 && <div className={own.thumbnails}>
      {available.map(id => <button key={id} type="button" aria-pressed={id === shown} onClick={() => select(id)}
        aria-label={lang === "ar" ? `عرض الصورة ${ids.indexOf(id) + 1}` : `Show image ${ids.indexOf(id) + 1}`}>
        <img alt="" src={source(id)} ref={image => nothingLoaded(image, id)} onError={() => skip(id)} />
      </button>)}
    </div>}
  </div>;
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
