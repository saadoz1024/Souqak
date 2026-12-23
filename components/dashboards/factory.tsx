"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DashboardProps } from "./contract";
import Drawer, { useRecordTrigger } from "./drawer";
import FactoryQuoteDraft from "./factory-quote-draft";
import { sessionState } from "./session";
import styles from "./factory.module.css";

const requestId = "r1";
const attachmentId = "f1";
const requestRead = { action: "factory.request.read", id: requestId };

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
type RunFactoryRead = (
  command: Parameters<DashboardProps["run"]>[0],
  signal?: AbortSignal,
) => ReturnType<DashboardProps["run"]>;

function canRead(view: View) {
  return view === "open" || view === "permitted" || view === "incomplete";
}

async function readSessionInstance(signal: AbortSignal) {
  const response = await fetch("/api/dashboard/session", {
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (response.status === 403) return null;
  if (response.status !== 204) throw new Error("Session check unavailable");
  const instance = response.headers.get("X-Session-Instance");
  return instance && /^[a-f0-9]{32}$/.test(instance) ? instance : null;
}

async function readFactory(run: RunFactoryRead, signal: AbortSignal): Promise<View | null> {
  const request = await run(requestRead, signal);
  if (signal.aborted) return null;
  if (request?.id !== requestId || request.status !== "open") return "denied";

  // A refused attachment can also mean the parent grant has changed.
  let fallback: View = "open";
  try {
    const file = await run({ action: "factory.attachment.read", id: attachmentId, parentId: request.id }, signal);
    if (signal.aborted) return null;
    if (file?.id === attachmentId) return "permitted";
  } catch {
    fallback = "incomplete";
  }
  if (signal.aborted) return null;
  const parent = await run(requestRead, signal);
  if (signal.aborted) return null;
  return parent?.id === requestId && parent.status === "open" ? fallback : "denied";
}

function useFactoryRead(run: RunFactoryRead) {
  const [view, setView] = useState<View>("loading");
  const [open, setOpen] = useState(true);
  const [draftVersion, setDraftVersion] = useState(0);
  const parked = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const session = useRef<string | null>(null);
  const away = useRef(new AbortController());
  const check = useCallback(async () => {
    if (parked.current) return false;
    operation.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setView("loading");
    try {
      await Promise.resolve();
      if (signal.aborted) return false;
      if (!session.current) {
        // The first command opens the normal shared session. Its payload
        // cannot be shown until fresh reads are bracketed by a session check.
        // Closing the drawer must not abort it, as on the other dashboards:
        // the reply is only discarded here. Leaving the page still cancels it.
        const bootstrap = await run(requestRead, away.current.signal);
        if (signal.aborted) return false;
        if (!bootstrap) {
          setView("denied");
          return false;
        }
      }
      const expected = await readSessionInstance(signal);
      if (signal.aborted) return false;
      if (!expected || (session.current && session.current !== expected)) {
        setView("denied");
        return false;
      }
      session.current = expected;
      const result = await readFactory(run, signal);
      if (signal.aborted || !result) return false;
      if (canRead(result)) {
        // A refreshed request can have the same ID in a replacement session.
        const after = await readSessionInstance(signal);
        if (signal.aborted) return false;
        if (after !== expected) {
          setView("denied");
          return false;
        }
      }
      setView(result);
      return canRead(result);
    } catch {
      if (!signal.aborted) setView("failed");
      return false;
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }, [run]);

  const close = useCallback(() => {
    operation.current?.abort();
    setOpen(false);
    setView(previous => previous === "loading" ? "entry" : previous);
  }, []);

  useEffect(() => {
    void check();
    return () => operation.current?.abort();
  }, [check]);

  useEffect(() => {
    const leave = () => {
      // Clear form state and rendered private data before a history snapshot.
      parked.current = true;
      away.current.abort();
      away.current = new AbortController();
      flushSync(() => {
        operation.current?.abort();
        operation.current = null;
        setDraftVersion(value => value + 1);
        setView("loading");
      });
    };
    const restore = () => {
      if (!parked.current) return;
      parked.current = false;
      // The shared watcher normally supplies the authorization event. A page
      // parked during its first bootstrap may not yet have a session to check.
      queueMicrotask(() => {
        if (sessionState() === "active" && !operation.current) void check();
      });
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
    };
  }, [check]);

  function show() {
    setOpen(true);
    void check();
  }

  return { view, open, close, check, show, draftVersion, parked };
}

const lock = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="5" y="10" width="14" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" />
  </svg>
);

export default function Factory({ lang, run }: DashboardProps) {
  const text = copy[lang];
  const { view, open, close, check, show, draftVersion, parked } = useFactoryRead(run);
  const trigger = useRecordTrigger(open);
  const checkButton = useRef<HTMLButtonElement>(null);
  const recoveryFocus = useRef(false);
  function dismiss() {
    recoveryFocus.current = false;
    close();
  }
  const recheck = useCallback(() => {
    if (document.activeElement?.closest("[data-factory-protected]") || document.activeElement === document.body)
      recoveryFocus.current = true;
    return check();
  }, [check]);
  useEffect(() => {
    const returned = () => {
      if (parked.current) return;
      // The shared session can become visible before the request check resolves.
      if (open) recoveryFocus.current = true;
      flushSync(() => { void recheck(); });
    };
    window.addEventListener("souqak-session-returned", returned);
    return () => window.removeEventListener("souqak-session-returned", returned);
  }, [open, parked, recheck]);
  useLayoutEffect(() => {
    const button = checkButton.current;
    if (!open || !recoveryFocus.current || !button?.getClientRects().length) return;
    if (view === "loading") button.focus();
    else {
      recoveryFocus.current = false;
      if (!canRead(view)) button.focus();
    }
  });
  const readable = canRead(view);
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
                    className={styles.trigger} onClick={show}>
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
        <Drawer lang={lang} onClose={dismiss} title={text.title}>
          <div className={styles.content}>
            <p className={styles.read}>{lock}{text.readOnly}</p>
            <div aria-live="polite" aria-atomic="true">
              {readable ? (
                <>
                  <h2>{text.production}</h2>
                  <dl data-factory-protected>
                    <div><dt>{text.request}</dt><dd><bdi dir="ltr">{requestId}</bdi></dd></div>
                    <div><dt>{text.statusLink}</dt><dd>{status}</dd></div>
                  </dl>
                  {view === "permitted" && (
                    <section className={styles.attachment} data-factory-protected>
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
              ref={checkButton}
              type="button"
              className={styles.check}
              aria-disabled={view === "loading"}
              onClick={() => {
                if (view === "denied") dismiss();
                else if (view !== "loading") void recheck();
              }}
            >
              {view === "denied" ? text.back : retry ? text.retry : text.check}
            </button>
            {view !== "denied" && (
              <FactoryQuoteDraft key={requestId + "-" + draftVersion} lang={lang}
                readable={readable} recheck={recheck} />
            )}
          </div>
        </Drawer>
      )}
    </>
  );
}
