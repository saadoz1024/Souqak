"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Globe2 } from "lucide-react";
import type { Locale } from "../../lib/catalog";
import {
  openInventory,
  parseQuantity,
  readInventory,
  saveInventory,
  type Inventory,
} from "./vendor-inventory-client";
import styles from "./vendor-inventory.module.css";

const copy = {
  ar: {
    title: "المخزون",
    back: "لوحة التاجر",
    skip: "تخطّ إلى المحتوى",
    current: "الكمية الحالية",
    unknown: "الكمية غير محددة",
    quantity: "الكمية الجديدة",
    edit: "تعديل الكمية",
    save: "حفظ الكمية",
    cancel: "إلغاء",
    refresh: "تحديث الكمية الحالية",
    retry: "فتح المخزون مجددًا",
    loading: "جارٍ تحميل المخزون…",
    saving: "جارٍ حفظ الكمية…",
    refreshing: "جارٍ تحديث الكمية الحالية…",
    denied: "تعذّر الوصول إلى المخزون. افتحه مجددًا للتحقق من الجلسة.",
    unavailable: "المخزون غير متاح الآن.",
    uncertain: "تعذّر تأكيد الحفظ. حدّث الكمية الحالية قبل إعادة المحاولة.",
    refreshFailed:
      "تعذّر تحديث الكمية الحالية. القيمة التي أدخلتها ما زالت هنا.",
    saved: "حُفظت الكمية.",
    invalid: "أدخل عددًا صحيحًا من صفر إلى ٩٠٠٧١٩٩٢٥٤٧٤٠٩٩١.",
    conflict: "تغيّرت الكمية منذ فتح هذه الصفحة. حدّثها قبل الحفظ.",
    review: "راجع الكمية الحالية، ثم احفظ القيمة التي تريدها.",
  },
  en: {
    title: "Inventory",
    back: "Vendor home",
    skip: "Skip to content",
    current: "Current quantity",
    unknown: "Quantity unknown",
    quantity: "New quantity",
    edit: "Edit quantity",
    save: "Save quantity",
    cancel: "Cancel",
    refresh: "Refresh current quantity",
    retry: "Reopen inventory",
    loading: "Loading inventory…",
    saving: "Saving quantity…",
    refreshing: "Refreshing current quantity…",
    denied:
      "Inventory access could not be verified. Reopen inventory to check your session.",
    unavailable: "Inventory is unavailable right now.",
    uncertain:
      "The save could not be confirmed. Refresh the current quantity before trying again.",
    refreshFailed:
      "The current quantity could not be refreshed. Your entry is still here.",
    saved: "Quantity saved.",
    invalid: "Enter a whole number from 0 to 9007199254740991.",
    conflict:
      "The quantity changed since you opened this page. Refresh it before saving.",
    review: "Review the current quantity, then save the value you want.",
  },
};

type Editor = {
  instance: string;
  inventory: Inventory;
  draft: string | null;
  notice:
    | "saved"
    | "invalid"
    | "conflict"
    | "uncertain"
    | "refreshFailed"
    | "review"
    | null;
};
type State =
  { view: "loading" | "denied" | "unavailable" } | ({ view: "ready" } & Editor);
type Focus = "edit" | "input" | "refresh" | "retry";
type Operation =
  { action: "saving"; quantity: number } | { action: "refreshing" };

export function VendorInventory({
  initialLang,
  merchantSession,
}: {
  initialLang: Locale;
  merchantSession: boolean;
}) {
  const [lang, setLang] = useState(initialLang);
  const [state, setState] = useState<State>({ view: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<"saving" | "refreshing" | null>(null);
  const active = useRef<AbortController>(null);
  const nextFocus = useRef<Focus>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const words = copy[lang];
  const ar = lang === "ar";
  const digits = new Intl.NumberFormat(ar ? "ar-SA-u-nu-arab" : "en", {
    useGrouping: false,
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title =
      copy[lang].title + (lang === "ar" ? " | سوقك" : " | Souqak");
  }, [lang]);

  useEffect(() => {
    const controller = new AbortController();
    void openInventory(
      AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      fetch,
      merchantSession,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.status === "ready") {
        if (attempt > 0) nextFocus.current = "edit";
        setState({
          view: "ready",
          instance: result.instance,
          inventory: result.inventory,
          draft: null,
          notice: null,
        });
      } else {
        if (attempt > 0) nextFocus.current = "retry";
        setState({
          view: result.status === "denied" ? "denied" : "unavailable",
        });
      }
    });
    return () => {
      controller.abort();
      active.current?.abort();
    };
  }, [attempt, merchantSession]);

  useEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    ({ edit, input, refresh, retry })[target].current?.focus();
  }, [state, pending]);

  function switchLanguage() {
    const next = ar ? "en" : "ar";
    const url = new URL(window.location.href);
    url.searchParams.set("lang", next);
    window.history.replaceState(null, "", url);
    document.cookie =
      "souqak-lang=" + next + "; Path=/; SameSite=Lax; Max-Age=31536000";
    setLang(next);
  }

  const editor = state.view === "ready" ? state : null;
  const needsRefresh =
    editor?.notice === "conflict" ||
    editor?.notice === "uncertain" ||
    editor?.notice === "refreshFailed";
  const notice =
    pending ?? (state.view === "ready" ? state.notice : state.view);

  async function update(current: Editor, operation: Operation) {
    if (active.current) return;
    const { action } = operation;
    const controller = new AbortController();
    active.current = controller;
    setPending(action);
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(8000),
    ]);
    const result =
      operation.action === "saving"
        ? await saveInventory(
            current.instance,
            current.inventory.revision,
            operation.quantity,
            signal,
          )
        : await readInventory(signal, fetch, merchantSession ? current.instance : undefined);
    if (controller.signal.aborted) return;
    active.current = null;
    setPending(null);
    if (result.status === "denied") {
      nextFocus.current = "retry";
      setState({ view: "denied" });
      return;
    }
    if (
      result.status === "ready" &&
      (operation.action === "refreshing" ||
        (result.inventory.onHand === operation.quantity &&
          BigInt(result.inventory.revision) >
            BigInt(current.inventory.revision)))
    ) {
      const saved = action === "saving";
      nextFocus.current = saved ? "edit" : "input";
      setState({
        ...current,
        view: "ready",
        inventory: result.inventory,
        draft: saved ? null : current.draft,
        notice: saved ? "saved" : "review",
      });
      return;
    }
    const failure =
      action === "refreshing"
        ? "refreshFailed"
        : result.status === "invalid"
          ? "invalid"
          : result.status === "conflict"
            ? "conflict"
            : "uncertain";
    nextFocus.current = failure === "invalid" ? "input" : "refresh";
    setState({ ...current, view: "ready", notice: failure });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || editor.draft === null || needsRefresh || active.current)
      return;
    const quantity = parseQuantity(editor.draft);
    if (quantity === null) {
      nextFocus.current = "input";
      setState({ ...editor, notice: "invalid" });
      return;
    }
    void update(editor, { action: "saving", quantity });
  }

  return (
    <div className={styles.screen} lang={lang} dir={ar ? "rtl" : "ltr"}>
      <a className="dash-skip" href="#inventory">
        {words.skip}
      </a>
      <header className={styles.header}>
        <div>
          <a className={styles.back} href="/vendor/home">
            <ArrowLeft size={18} aria-hidden="true" />
            {words.back}
          </a>
          <button
            className={styles.control}
            type="button"
            lang={ar ? "en" : "ar"}
            onClick={switchLanguage}
          >
            <Globe2 size={18} aria-hidden="true" />
            {ar ? "English" : "العربية"}
          </button>
        </div>
      </header>
      <main className={styles.page} id="inventory" tabIndex={-1}>
        <h1>{words.title}</h1>
        <div className={styles.card}>
          {editor && (
            <>
              <h2>{editor.inventory.productName[lang]}</h2>
              <dl className={styles.quantity}>
                <div>
                  <dt>{words.current}</dt>
                  <dd>
                    {editor.inventory.onHand === null ? (
                      words.unknown
                    ) : (
                      <bdi>{digits.format(editor.inventory.onHand)}</bdi>
                    )}
                  </dd>
                </div>
              </dl>
            </>
          )}
          <form className={styles.form} onSubmit={submit}>
            {editor && editor.draft !== null && (
              <>
                <label htmlFor="inventory-quantity">{words.quantity}</label>
                <input
                  id="inventory-quantity"
                  ref={input}
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  autoComplete="off"
                  value={editor.draft}
                  readOnly={pending !== null}
                  aria-invalid={editor.notice === "invalid"}
                  aria-describedby="inventory-status"
                  onChange={(event) =>
                    setState({
                      ...editor,
                      draft: event.target.value,
                      notice:
                        editor.notice === "invalid" ? null : editor.notice,
                    })
                  }
                />
              </>
            )}
            <p className={styles.status} id="inventory-status" role="status">
              {notice && words[notice]}
            </p>
            {editor &&
              (editor.draft === null ? (
                <button
                  className={styles.primary}
                  type="button"
                  ref={edit}
                  onClick={() => {
                    nextFocus.current = "input";
                    setState({
                      ...editor,
                      draft:
                        editor.inventory.onHand === null
                          ? ""
                          : digits.format(editor.inventory.onHand),
                      notice: null,
                    });
                  }}
                >
                  {words.edit}
                </button>
              ) : (
                <div className={styles.actions}>
                  {needsRefresh ? (
                    <button
                      type="button"
                      ref={refresh}
                      className={styles.primary}
                      disabled={pending !== null}
                      onClick={() =>
                        void update(editor, { action: "refreshing" })
                      }
                    >
                      {words.refresh}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className={styles.primary}
                      disabled={pending !== null}
                    >
                      {words.save}
                    </button>
                  )}
                  {!needsRefresh && (
                    <button
                      type="button"
                      className={styles.control}
                      disabled={pending !== null}
                      onClick={() => {
                        nextFocus.current = "edit";
                        setState({ ...editor, draft: null, notice: null });
                      }}
                    >
                      {words.cancel}
                    </button>
                  )}
                </div>
              ))}
            {(state.view === "denied" || state.view === "unavailable") && (
              <button
                className={styles.primary}
                type="button"
                ref={retry}
                onClick={() => {
                  setState({ view: "loading" });
                  setAttempt(attempt + 1);
                }}
              >
                {words.retry}
              </button>
            )}
          </form>
        </div>
      </main>
    </div>
  );
}
