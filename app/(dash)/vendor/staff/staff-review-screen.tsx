"use client";

import { useEffect, useRef, useState } from "react";
import { MenuIcon } from "../../../../components/store/dashboard-icons";
import { type StaffReview, type StaffReviewPermission } from "../../../../lib/vendor-staff-review";
import styles from "./staff-review.module.css";

type Person = StaffReview["people"][number];
type Edit = { action: "change" | "remove"; person: Person; revision: string };

const words = {
  en: {
    title: "Staff and users", shop: "Synthetic store", team: "Team members", owner: "Synthetic owner",
    member: "Synthetic member", change: "Change permissions", remove: "Remove member", cancel: "Cancel",
    save: "Save permissions", current: "Current permissions", refused: "This action is unavailable for your account.",
    stale: "The team has changed. Close this window and reload the team before trying again.",
    failure: "The team is unavailable. Reload the team and try again.", reload: "Reload team",
    denied: "You don’t have access to this team.", empty: "No other team members.", loading: "Loading team…",
    saved: "Permissions saved.", removed: "Member removed.", none: "None",
    loss: "Removing this member ends their access to the store.",
    "vendor.catalog.read": "View catalog", "vendor.order.read": "View orders",
  },
  ar: {
    title: "الموظفون والمستخدمون", shop: "متجر تجريبي", team: "أعضاء الفريق", owner: "مالك تجريبي",
    member: "عضو تجريبي", change: "تغيير الصلاحيات", remove: "إزالة العضو", cancel: "إلغاء",
    save: "حفظ الصلاحيات", current: "الصلاحيات الحالية", refused: "هذا الإجراء غير متاح لحسابك.",
    stale: "تغيّر الفريق. أغلق هذه النافذة وأعد تحميل الفريق قبل المحاولة مرة أخرى.",
    failure: "الفريق غير متاح. أعد تحميله وحاول مرة أخرى.", reload: "إعادة تحميل الفريق",
    denied: "ليس لديك صلاحية الوصول إلى هذا الفريق.", empty: "لا يوجد أعضاء آخرون في الفريق.", loading: "جارٍ تحميل الفريق…",
    saved: "حُفظت الصلاحيات.", removed: "تمت إزالة العضو.", none: "لا توجد صلاحيات",
    loss: "تؤدي إزالة هذا العضو إلى إنهاء وصوله إلى المتجر.",
    "vendor.catalog.read": "عرض الكتالوج", "vendor.order.read": "عرض الطلبات",
  },
};

export function StaffReviewScreen({ language, store, initial }: {
  language: keyof typeof words;
  store: string;
  initial: StaffReview | null | undefined;
}) {
  const t = words[language];
  const [review, setReview] = useState(initial);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [draft, setDraft] = useState<StaffReviewPermission[]>([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const endpoint = "/api/vendor/staff?" + new URLSearchParams({ store });
  const display = (person: Person) => person.owner ? t.owner : `${t.member} ${person.id.slice(0, 6)}`;
  const summary = (person: Person) => person.permissions.map(permission => t[permission]).join(language === "ar" ? "، " : ", ") || t.none;
  const changed = edit && (draft.length !== edit.person.permissions.length ||
    draft.some(permission => !edit.person.permissions.includes(permission)));

  useEffect(() => {
    if (!edit || dialog.current?.open) return;
    dialog.current?.showModal();
    cancel.current?.focus();
  }, [edit]);

  function open(action: Edit["action"], person: Person, button: HTMLButtonElement) {
    if (!review) return;
    opener.current = button;
    setDraft(person.permissions);
    setError("");
    setEdit({ action, person, revision: review.revision });
  }

  function close() {
    setEdit(null);
    const button = opener.current;
    requestAnimationFrame(() => {
      if (button?.isConnected) button.focus();
      else heading.current?.focus();
    });
  }

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      if (response.ok) setReview(await response.json() as StaffReview);
      else setReview(response.status === 403 ? null : undefined);
    } catch {
      setReview(undefined);
    } finally {
      setRefreshing(false);
    }
  }

  async function save() {
    if (!edit || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    const body = { action: edit.action, target: edit.person.id, revision: edit.revision,
      ...(edit.action === "change" ? { permissions: draft } : {}) };
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!response.ok) {
        if ([401, 403].includes(response.status)) {
          setReview(null);
          dialog.current?.close();
          setMessage(t.refused);
        } else {
          setError(response.status === 409 ? t.stale : t.failure);
        }
        return;
      }
      await refresh();
      dialog.current?.close();
      setMessage(edit.action === "remove" ? t.removed : t.saved);
    } catch {
      setError(t.failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page} lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
      <header className={styles.header}>
        <span className={styles.icon}><MenuIcon name="users" /></span>
        <div><h1 ref={heading} tabIndex={-1}>{t.title}</h1>{review && <p>{t.shop}</p>}</div>
      </header>
      {review ? <section className={styles.panel} aria-labelledby="team-title" aria-busy={busy || refreshing}>
        <div className={styles.row}>
          <h2 id="team-title">{t.team}</h2>
          <button className={styles.button} type="button" disabled={refreshing} onClick={() => void refresh()}>{t.reload}</button>
        </div>
        {review.people.every(person => person.owner) && <p>{t.empty}</p>}
        <ul>
          {review.people.map(person => <li key={person.id} className={styles.row}>
            <div><strong>{display(person)}</strong><p>{summary(person)}</p></div>
            {person.editable && <div className={styles.actions}>
              <button className={styles.button} type="button" onClick={event => open("change", person, event.currentTarget)}>{t.change}</button>
              <button className={styles.button} type="button" onClick={event => open("remove", person, event.currentTarget)}>{t.remove}</button>
            </div>}
          </li>)}
        </ul>
      </section> : <section className={styles.panel}>
        <p role="alert">{review === null ? t.denied : t.failure}</p>
        {review === undefined && <button className={styles.button} type="button" disabled={refreshing}
          onClick={() => void refresh()}>{t.reload}</button>}
      </section>}
      <p role="status">{refreshing ? t.loading : message}</p>
      {edit && <dialog className={styles.dialog} ref={dialog} aria-labelledby="review-title" aria-describedby="review-target"
        onClose={close} onCancel={event => { if (busy) event.preventDefault(); }}>
        <h2 id="review-title">{edit.action === "remove" ? t.remove : t.change}</h2>
        <p id="review-target"><strong>{display(edit.person)}</strong></p>
        {edit.action === "change" ? <>
          <p>{t.current} · {summary(edit.person)}</p>
          {review?.permissions.map(permission => <label className={styles.option} key={permission}>
            <input type="checkbox" checked={draft.includes(permission)} disabled={busy} onChange={event => {
              setDraft(event.target.checked ? [...draft, permission] : draft.filter(value => value !== permission));
            }} />{t[permission]}
          </label>)}
        </> : <p>{t.loss}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button className={styles.button} type="button" disabled={busy} ref={cancel}
            onClick={() => dialog.current?.close()}>{t.cancel}</button>
          <button className={edit.action === "remove" ? styles.destructive : styles.primary} type="button"
            disabled={busy || (edit.action === "change" && (!draft.length || !changed))}
            onClick={() => void save()}>{edit.action === "remove" ? t.remove : t.save}</button>
        </div>
      </dialog>}
    </main>
  );
}
