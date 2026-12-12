"use client";

import { useCallback, useEffect, useState } from "react";
import type { DashboardProps } from "./contract";
import Drawer, { useRecordTrigger } from "./drawer";
import styles from "./factory.module.css";

const requestId = "r1";
const attachmentId = "f1";

const copy = {
  ar: {
    list: "طلبات التصنيع",
    current: "الطلب الحالي",
    details: "التفاصيل",
    show: "عرض التفاصيل",
    production: "طلب التصنيع",
    readOnly: "للقراءة فقط",
    unavailable: "غير متاح",
    hint: "تظهر هنا صلاحية الوصول فقط، دون محتوى المرفق.",
    title: "حالة طلب التصنيع",
    statusLink: "حالة الطلب",
    fileLink: "صلاحية المرفق",
    request: "رقم الطلب",
    status: "الحالة",
    open: "مفتوح",
    file: "مرجع المرفق",
    permitted: "الوصول مسموح",
    check: "إعادة التحقق",
    loading: "جارٍ تحميل حالة الطلب…",
    denied: "الطلب غير متاح",
    failed: "تعذّر تحميل حالة الطلب",
    incomplete: "تعذّر إكمال التحقق. حاول مرة أخرى.",
    retry: "إعادة المحاولة",
    back: "رجوع",
    entry: "لم يتم تحديد طلب",
    view: "عرض حالة الطلب",
  },
  en: {
    list: "Production requests",
    current: "Current request",
    details: "Details",
    show: "View details",
    production: "Production request",
    readOnly: "Read only",
    unavailable: "Unavailable",
    hint: "This shows the permission decision only. File contents stay private.",
    title: "Production request status",
    statusLink: "Request status",
    fileLink: "Attachment access",
    request: "Request ID",
    status: "Status",
    open: "Open",
    file: "Attachment ID",
    permitted: "Access permitted",
    check: "Check again",
    loading: "Loading request status…",
    denied: "Request unavailable",
    failed: "Couldn’t load request status",
    incomplete: "Couldn’t complete the check. Try again.",
    retry: "Retry",
    back: "Back",
    entry: "No request selected",
    view: "View request status",
  },
};

type View = "loading" | "denied" | "entry" | "failed" | "open" | "permitted" | "incomplete";

function useFactoryRead(run: DashboardProps["run"]) {
  const [view, setView] = useState<View>("loading");
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!open || view !== "loading") return;
    let current = true;

    async function read() {
      if (!current) return;
      let request;
      try {
        request = await run({ action: "factory.request.read", id: requestId });
      } catch {
        if (current) setView("failed");
        return;
      }
      if (!current) return;
      if (request?.id !== requestId || request.status !== "open") {
        setView("denied");
        return;
      }

      // A refusal can mean loss of the parent grant, not just the file grant.
      // Keep the private details hidden until the server confirms the parent.
      let fallback: "open" | "incomplete" = "open";
      try {
        const file = await run({
          action: "factory.attachment.read",
          id: attachmentId,
          parentId: request.id,
        });
        if (!current) return;
        if (file?.id === attachmentId) {
          setView("permitted");
          return;
        }
      } catch {
        fallback = "incomplete";
      }
      if (!current) return;
      try {
        const parent = await run({ action: "factory.request.read", id: requestId });
        if (current) {
          setView(parent?.id === requestId && parent.status === "open" ? fallback : "denied");
        }
      } catch {
        if (current) setView("failed");
      }
    }

    // A discarded mount must not start a read or publish an old decision.
    queueMicrotask(read);
    return () => { current = false; };
  }, [run, view, open]);

  const close = useCallback(() => {
    setOpen(false);
    setView(previous => previous === "loading" ? "entry" : previous);
  }, []);

  function check() {
    setView("loading");
    setOpen(true);
  }

  return { view, open, close, check };
}

const lock = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="5" y="10" width="14" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
  </svg>
);

export default function Factory({ lang, run }: DashboardProps) {
  const text = copy[lang];
  const { view, open, close, check } = useFactoryRead(run);
  const trigger = useRecordTrigger(open);
  const readable = view === "open" || view === "permitted" || view === "incomplete";
  const retry = view === "failed" || view === "incomplete";
  const status = <span className={styles.chip}>{text.open}</span>;

  return (
    <>
      <section className={styles.list} aria-labelledby="factory-list">
        <h1 id="factory-list">{text.list}</h1>
        <div className={styles.panel}>
          <h2 id="factory-current">{text.current}</h2>
          <table aria-labelledby="factory-current">
            <thead>
              <tr>
                <th scope="col">{text.request}</th>
                <th scope="col">{text.status}</th>
                <th scope="col">{text.details}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td data-label={text.request}>{readable ? <bdi dir="ltr">{requestId}</bdi> : "—"}</td>
                <td>{readable ? status : view === "denied" ? text.unavailable : "—"}</td>
                <td>
                  <button ref={trigger} type="button" data-testid="open-record" aria-haspopup="dialog"
                    className={styles.trigger} onClick={check}>
                    <span>{view === "denied" || view === "entry" ? text.view : text.show}</span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className={styles.read}>{lock}{text.readOnly}</p>
      </section>

      {open && (
        <Drawer lang={lang} onClose={close} title={text.title}>
          <div className={styles.content}>
            <p className={styles.read}>{lock}{text.readOnly}</p>
            <div aria-live="polite" aria-atomic="true">
              {readable ? (
                <>
                  <h2>{text.production}</h2>
                  <dl>
                    <div><dt>{text.request}</dt><dd><bdi dir="ltr">{requestId}</bdi></dd></div>
                    <div><dt>{text.statusLink}</dt><dd>{status}</dd></div>
                  </dl>
                  {view === "permitted" && (
                    <section className={styles.attachment}>
                      <h2>
                        <a href="#factory-attachment" onClick={event => {
                          event.preventDefault();
                          document.getElementById("factory-attachment")?.focus();
                        }}>{text.fileLink}</a>
                      </h2>
                      <div id="factory-attachment" className={styles.reference} tabIndex={-1}>
                        <span className={styles.paper}>
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M13 2H5a1 1 0 0 0-1 1v18a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9zM13 2v7h7M8 13h8m-8 4h5" />
                          </svg>
                        </span>
                        <span>{text.file} <bdi dir="ltr">{attachmentId}</bdi></span>
                        <span className={styles.access}>
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6zM8 12l3 3 5-6" />
                          </svg>
                          {text.permitted}
                        </span>
                      </div>
                      <p className={styles.hint}>{text.hint}</p>
                    </section>
                  )}
                  {view === "incomplete" && <p className={styles.hint}>{text.incomplete}</p>}
                </>
              ) : (
                <h2 className={styles.message}>{text[view]}</h2>
              )}
            </div>
            <button
              type="button"
              className={styles.check}
              aria-disabled={view === "loading"}
              onClick={() => {
                if (view === "denied") close();
                else if (view !== "loading") check();
              }}
            >
              {view === "denied" ? text.back : retry ? text.retry : text.check}
            </button>
          </div>
        </Drawer>
      )}
    </>
  );
}
