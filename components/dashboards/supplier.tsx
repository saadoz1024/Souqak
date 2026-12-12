"use client";

import { useEffect, useRef, useState } from "react";
import type { DashboardProps } from "./contract";
import Drawer, { useRecordTrigger } from "./drawer";
import styles from "./supplier.module.css";

const orderId = "o1";
const documentId = "d1";

const copy = {
  ar: {
    orders: "طلبات المورّد", title: "حالة الطلب", list: "قائمة الطلبات", details: "التفاصيل",
    summary: "ملخص الطلب", open: "عرض حالة الطلب", loading: "جارٍ تحميل حالة الطلب…",
    order: "رقم الطلب", status: "الحالة", pending: "قيد الانتظار",
    linked: "المستند المرتبط", note: "يمكنك الاطّلاع على رقم المستند فقط.",
    show: "عرض رقم المستند", checking: "جارٍ التحقق من المستند…", reference: "رقم المستند",
    denied: "هذا المحتوى غير متاح.", retry: "إعادة المحاولة",
    orderError: "تعذّر تحميل حالة الطلب.", documentError: "تعذّر تحميل رقم المستند.",
  },
  en: {
    orders: "Supplier orders", title: "Order status", list: "Order list", details: "Details",
    summary: "Order summary", open: "View order status", loading: "Loading order status…",
    order: "Order ID", status: "Status", pending: "Pending",
    linked: "Linked document", note: "Only the document ID is available.",
    show: "Show document ID", checking: "Checking document…", reference: "Document ID",
    denied: "This content is unavailable.", retry: "Try again",
    orderError: "Couldn’t load the order status.", documentError: "Couldn’t load the document ID.",
  },
};

type View = "entry" | "listed" | "loading" | "unavailable" | "orderError" | "order"
  | "checking" | "documentError" | "reference" | "rechecking" | "recheckError" | "orderOnly"
  | "recovering" | "recoveryError";

function Status({ label }: { label: string }) {
  return (
    <span className={styles.badge}>
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2"/>
      </svg>
      <span>{label}</span>
    </span>
  );
}

export default function Supplier({ lang, run }: DashboardProps) {
  const text = copy[lang];
  const [view, setView] = useState<View>("loading");
  const heading = useRef<HTMLHeadingElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const reference = useRef<HTMLDivElement>(null);
  const currentRun = useRef(run);
  const generation = useRef(0);
  const orderFailed = view === "orderError" || view === "recheckError" || view === "recoveryError";
  const loading = view === "loading" || view === "rechecking" || view === "recovering";

  // A language change may replace the callback without starting another read.
  useEffect(() => { currentRun.current = run; }, [run]);

  useEffect(() => {
    if (view === "unavailable") refusal.current?.focus();
    if (orderFailed || view === "documentError") retry.current?.focus();
    if (view === "reference") reference.current?.focus();
    if (view === "orderOnly") heading.current?.focus();
    if (!loading && view !== "checking") return;

    const request = ++generation.current;
    async function read() {
      // Skip a superseded mount and ignore any response arriving after Back.
      await Promise.resolve();
      if (request !== generation.current) return;
      try {
        if (view === "checking") {
          const result = await currentRun.current({
            action: "supplier.document.read", id: documentId, parentId: orderId,
          });
          // A refused document may also mean that order access has expired.
          if (request !== generation.current) return;
          setView(result?.id === documentId ? "reference" : "rechecking");
          return;
        }
        const result = await currentRun.current({ action: "supplier.order.read", id: orderId });
        if (request !== generation.current) return;
        if (result?.id !== orderId || result.status !== "pending") {
          setView("unavailable");
          return;
        }
        if (view === "rechecking") setView("orderOnly");
        else if (view === "recovering") setView("documentError");
        else setView("order");
      } catch {
        if (request !== generation.current) return;
        // A transport failure can coincide with session loss. Hide both surfaces
        // until the parent is authorized again, even before offering a retry.
        if (view === "checking") setView("recovering");
        else if (view === "rechecking") setView("recheckError");
        else if (view === "recovering") setView("recoveryError");
        else setView("orderError");
      }
    }
    void read();
    return () => { generation.current++; };
  }, [view, loading, orderFailed]);

  const hasOrder = view === "order" || view === "checking" || view === "documentError"
    || view === "reference" || view === "orderOnly";

  const isOpen = view !== "entry" && view !== "listed";
  const triggerRef = useRecordTrigger(isOpen);
  const listed = hasOrder || view === "listed";

  function close() {
    // Retain only the authorized order row. Reopening always starts a fresh read.
    generation.current++;
    setView(hasOrder ? "listed" : "entry");
  }

  function retryOrder() {
    if (view === "recoveryError") setView("recovering");
    else if (view === "recheckError") setView("rechecking");
    else setView("loading");
  }

  const trigger = (
    <button ref={triggerRef} type="button" className={styles.trigger} data-testid="open-record"
      aria-haspopup="dialog" onClick={() => setView("loading")}>
      <span>{text.open}</span>
      <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
        <path d="m15 5-7 7 7 7"/>
      </svg>
    </button>
  );

  return (
    <>
      <section className={styles.list} aria-label={text.orders}>
        <h1>{text.orders}</h1>
        <div className={styles.panel}>
          <h2>{text.list}</h2>
          {listed ? (
            <table aria-label={text.list}>
              <thead>
                <tr>
                  <th scope="col">{text.order}</th>
                  <th scope="col">{text.status}</th>
                  <th scope="col">{text.details}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><bdi dir="ltr">{orderId}</bdi></td>
                  <td><Status label={text.pending} /></td>
                  <td>{trigger}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <div className={styles.empty}>{trigger}</div>
          )}
        </div>
      </section>

      {isOpen && (
        <Drawer lang={lang} onClose={close} title={text.title}>
          <div className={styles.detail}>
            {loading && <p role="status">{text.loading}</p>}
            {view === "unavailable" && (
              <p ref={refusal} role="alert" tabIndex={-1}>{text.denied}</p>
            )}
            {orderFailed && (
              <>
                <p role="alert">{text.orderError}</p>
                <button type="button" ref={retry} className={styles.primary} onClick={retryOrder}>
                  {text.retry}
                </button>
              </>
            )}
            {hasOrder && (
              <section aria-label={text.summary}>
                <h2 ref={heading} tabIndex={-1}>
                  <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5V13"/>
                  </svg>
                  {text.summary}
                </h2>
                <dl className={styles.summary}>
                  <div>
                    <dt>{text.order}</dt>
                    <dd><bdi dir="ltr">{orderId}</bdi></dd>
                  </div>
                  <div>
                    <dt>{text.status}</dt>
                    <dd><Status label={text.pending} /></dd>
                  </div>
                </dl>
              </section>
            )}
            {hasOrder && view !== "orderOnly" && (
              <section className={styles.document} aria-label={text.linked}>
                <h2>
                  <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 3h10l5 5v13H5zM15 3v6h5M9 13h7m-7 4h5"/>
                  </svg>
                  {text.linked}
                </h2>
                {view === "reference" ? (
                  <div className={styles.reference} role="group" aria-label={text.reference} ref={reference} tabIndex={-1}>
                    <span>{text.reference}</span>
                    <bdi dir="ltr">{documentId}</bdi>
                  </div>
                ) : (
                  <>
                    {view === "documentError" ? <p role="alert">{text.documentError}</p> : <p>{text.note}</p>}
                    <button type="button" ref={retry} className={styles.primary} aria-disabled={view === "checking"}
                      onClick={() => { if (view !== "checking") setView("checking"); }}>
                      {view === "checking" ? text.checking : view === "documentError" ? text.retry : text.show}
                    </button>
                  </>
                )}
              </section>
            )}
          </div>
        </Drawer>
      )}
    </>
  );
}
