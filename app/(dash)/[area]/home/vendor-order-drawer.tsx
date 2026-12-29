"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Locale } from "../../../../lib/catalog";
import drawer from "../../../../components/store/supplier-drawer.module.css";
import connected from "./factory-connected.module.css";
import own from "./vendor-order-drawer.module.css";

/** V012, to read: one order over the list it was opened from. Its address holds the list's own choices, so closing it is
 * going to the address of the list. */
export function VendorOrderDrawer({ lang, number, status, closeHref, children }: {
  lang: Locale;
  number?: string;
  status?: ReactNode;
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

  return <dialog ref={box} className={`${drawer.drawer} ${connected.connected} ${own.drawer}`} aria-labelledby="order-title"
    onCancel={event => { event.preventDefault(); leave(); }}
    onClick={event => { if (event.target === event.currentTarget) leave(); }}>
    <div className={drawer.sheet}>
      <header className={drawer.head}>
        <div>
          <h2 id="order-title" ref={title} tabIndex={-1}>{lang === "ar" ? "تفاصيل الطلب" : "Order details"}</h2>
          {number && <p><bdi>{number}</bdi></p>}
        </div>
        {status}
        <a className={drawer.x} href={closeHref} aria-label={lang === "ar" ? "العودة إلى الطلبات" : "Back to orders"}>
          <X size={24} strokeWidth={1.5} aria-hidden="true" />
        </a>
      </header>
      {/* It scrolls, so the keyboard has to reach it. */}
      <div className={drawer.body} tabIndex={0} role="group" aria-labelledby="order-title">{children}</div>
    </div>
  </dialog>;
}

/** Opens an order. The browser's Back then returns to this row, as closing the order does. */
export function VendorOrderLink({ id, href, children }: { id: string; href: string; children: ReactNode }) {
  return <a id={id} className={own.open} href={href} onClick={event => {
    if (!(event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) history.replaceState(history.state, "", "#" + id);
  }}>{children}</a>;
}
