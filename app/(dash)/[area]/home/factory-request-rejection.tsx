"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import drawer from "./factory-request-drawer.module.css";
import styles from "./factory-request-rejection.module.css";

export type RejectionAttempt = { key: string; revision: string; reason: string };
export type RejectionReply =
  | { outcome: "review"; revision: string; quoted: boolean }
  | { outcome: "saved" | "ended" | "changed" | "invalid" | "unavailable" | "unconfirmed" };
export type LocalRejection = {
  number: string;
  revision: string;
  quoted: boolean;
  submit: (attempt: RejectionAttempt) => Promise<RejectionReply>;
};

export function FactoryRequestRejection({ lang, rejection, onOpen, onResult }: {
  lang: "ar" | "en";
  rejection: LocalRejection;
  onOpen: (open: boolean) => void;
  onResult: (outcome: "saved" | "ended" | "changed") => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const active = useRef(true);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<RejectionAttempt>();
  const [latest, setLatest] = useState<Pick<LocalRejection, "revision" | "quoted">>();
  const [message, setMessage] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { revision, quoted } = latest ?? rejection;
  const rejectLabel = t("رفض الطلب", "Reject request");

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; onOpen(false); };
  }, [onOpen]);

  function open() {
    onOpen(true);
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  function closed() {
    onOpen(false);
    const needsRead = attempt || latest;
    if (field.current) field.current.value = "";
    setAttempt(undefined);
    setLatest(undefined);
    setInvalid(false);
    setMessage("");
    trigger.current?.focus();
    if (needsRead) onResult("changed");
  }

  function invalidReason() {
    setInvalid(true);
    field.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const reason = field.current?.value.trim() ?? "";
    if (!attempt && (!reason || Array.from(reason).length > 500)) return invalidReason();
    const sent = attempt ?? { key: crypto.randomUUID(), revision, reason };
    sending.current = true;
    setBusy(true);
    setMessage("");
    let result: RejectionReply;
    try {
      result = await rejection.submit(sent);
    } catch {
      result = { outcome: "unconfirmed" };
    } finally {
      sending.current = false;
    }
    if (!active.current) return;
    setBusy(false);
    switch (result.outcome) {
      case "unconfirmed":
        setAttempt(sent);
        setMessage(t("تعذّر تأكيد رفض الطلب.", "We couldn’t confirm whether the request was rejected."));
        break;
      case "unavailable":
        setMessage(t("تعذّر حفظ الرفض. حاول مرة أخرى.", "Couldn’t save the rejection. Try again."));
        break;
      case "review":
        setAttempt(undefined);
        setLatest(result);
        setMessage(t("تغيّر الطلب. راجع التفاصيل وأكّد الرفض من جديد.", "This request changed. Review the consequence and confirm again."));
        cancel.current?.focus();
        break;
      case "invalid":
        setAttempt(undefined);
        invalidReason();
        break;
      default:
        onResult(result.outcome);
    }
  }

  return <>
    <button type="button" className={drawer.reject} ref={trigger} onClick={open}>
      <X size={20} aria-hidden="true" />{rejectLabel}
    </button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="factory-reject-title"
      aria-describedby="factory-reject-consequence" onClose={closed} onCancel={event => {
        if (sending.current) event.preventDefault();
      }}>
      <form onSubmit={submit} noValidate>
        <h2 id="factory-reject-title">{t("هل تريد رفض الطلب رقم", "Reject request")} <bdi>{lang === "en" && "#"}{rejection.number}</bdi>{t("؟", "?")}</h2>
        <p id="factory-reject-consequence">{quoted
          ? t("سيؤدي رفض هذا الطلب إلى سحب عرض السعر المفتوح.", "Rejecting this request will withdraw your open quote.")
          : t("ستتغير حالة هذا الطلب إلى مرفوض.", "This request will be marked as rejected.")}</p>
        <div className={styles.fields}>
          <label htmlFor="factory-reject-reason">{t("سبب الرفض", "Reason for rejection")}</label>
          <textarea id="factory-reject-reason" ref={field} rows={3} required readOnly={busy || !!attempt}
            aria-invalid={invalid || undefined} aria-describedby={`factory-reject-help${invalid ? " factory-reject-error" : ""}`}
            onChange={() => setInvalid(false)} />
          <p id="factory-reject-help">{t("مطلوب. الحد الأقصى 500 حرف.", "Required. Up to 500 characters.")}</p>
          {invalid && <p id="factory-reject-error" role="alert">{t("أدخل سببًا للرفض لا يتجاوز 500 حرف.", "Enter a reason for rejection of up to 500 characters.")}</p>}
        </div>
        <p className={styles.message} role="status">{message || (busy && t("جارٍ رفض الطلب…", "Rejecting request…"))}</p>
        <div className={styles.actions}>
          <button type="button" ref={cancel} autoFocus aria-disabled={busy} onClick={() => {
            if (!sending.current) dialog.current?.close();
          }}>{t("إلغاء", "Cancel")}</button>
          <button type="submit" aria-disabled={busy} className={styles.confirm}>
            {attempt ? t("إعادة محاولة الرفض", "Retry rejection") : rejectLabel}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
