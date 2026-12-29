"use client";

import { useRef, type FormEvent } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import { changesOf, timeProblem, type Draft, type SettingKind } from "../../../../lib/notification-draft";
import type { Channel, Settings } from "../../../../lib/server/notifications";
import form from "./vendor-notification-settings-form.module.css";

export type SaveState = "idle" | "saving" | "saved" | "stale" | "failed" | "unconfirmed";

const topics: readonly [topic: string, ar: string, en: string][] = [
  ["orders", "الطلبات", "Orders"],
  ["payments", "المدفوعات والأرباح", "Payments and earnings"],
  ["customers", "العملاء", "Customers"],
  ["messages", "الرسائل", "Messages"],
  ["quotes", "عروض الأسعار", "Quotes"],
  ["stock", "المخزون", "Stock"],
  ["stores", "المتجر", "Store"],
  ["team", "الفريق", "Team"],
  ["security", "الأمان", "Security"],
];
const ways: readonly [channel: Exclude<Channel, "on">, ar: string, en: string][] = [
  ["email", "البريد الإلكتروني", "Email"],
  ["sms", "رسائل SMS", "SMS"],
  ["push", "الإشعارات الفورية", "Push"],
];

export function VendorNotificationSettingsForm({ lang, saved, draft, state, onDraftChange, onSave, onReload }: {
  lang: "ar" | "en";
  saved: Settings;
  draft: Draft;
  state: SaveState;
  onDraftChange: (draft: Draft) => void;
  onSave: () => void;
  onReload: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const from = useRef<HTMLInputElement>(null);
  const to = useRef<HTMLInputElement>(null);
  const problem = timeProblem(draft);
  const changed = Object.keys(changesOf(saved, draft)).length > 0;
  // What is stored is newer than this page or not known, so the only way on is to load it.
  const outdated = state === "stale" || state === "unconfirmed";
  const blocked = !changed || outdated || state === "saving";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem) return (draft.quietFrom ? to : from).current?.focus();
    if (!blocked) onSave();
  }
  const choose = (kind: string, channel: Channel, value: boolean) => onDraftChange({ ...draft,
    kinds: { ...draft.kinds, [kind]: { ...draft.kinds[kind]!, [channel]: value } } });

  const always = <span className={form.always}>{t("ثابت", "Always on")}</span>;
  function row(item: SettingKind) {
    const chosen = draft.kinds[item.kind]!;
    const title = `kind-${item.kind}`;
    return <li key={item.kind} role="group" aria-labelledby={title}>
      <label className={form.event}>
        <span className={form.name}>
          <span id={title}>{lang === "ar" ? item.titleAr : item.titleEn}</span>
          {item.important && <span className={styles.badge}>{t("مهم", "Important")}</span>}
          {item.fixed.includes("on") && always}
        </span>
        <input type="checkbox" role="switch" className={form.switch} checked={chosen.on} disabled={item.fixed.includes("on")}
          onChange={event => choose(item.kind, "on", event.target.checked)} />
      </label>
      <div className={form.ways}>{ways.map(([channel, ar, en]) => <label key={channel}>
        <input type="checkbox" checked={chosen[channel]} disabled={item.fixed.includes(channel) || !chosen.on}
          onChange={event => choose(item.kind, channel, event.target.checked)} />
        <span>{t(ar, en)}{item.fixed.includes(channel) && always}</span>
      </label>)}</div>
    </li>;
  }

  const time = (field: "quietFrom" | "quietTo", label: string) => <label>
    <span>{label}</span>
    <input ref={field === "quietFrom" ? from : to} type="time" value={draft[field]} aria-invalid={Boolean(problem)}
      aria-describedby={problem ? "quiet-problem quiet-note" : "quiet-note"}
      onChange={event => onDraftChange({ ...draft, [field]: event.target.value })} />
  </label>;

  return <form className={form.form} onSubmit={submit} noValidate>
    <section className={styles.panel} aria-labelledby="quiet-title">
      <h2 id="quiet-title">{t("وضع عدم الإزعاج", "Quiet hours")}</h2>
      <label className={form.event}>
        <span className={form.name}>{t("تفعيل وضع عدم الإزعاج", "Turn on quiet hours")}</span>
        <input type="checkbox" role="switch" className={form.switch} checked={draft.quiet}
          onChange={event => onDraftChange({ ...draft, quiet: event.target.checked })} />
      </label>
      <div className={form.times}>
        {time("quietFrom", t("من", "From"))}
        {time("quietTo", t("إلى", "To"))}
      </div>
      {problem && <p id="quiet-problem" role="alert" className={form.problem}>{problem === "equal"
        ? t("اختر وقتين مختلفين للبداية والنهاية.", "Choose different start and end times.")
        : t("أدخل وقت البداية ووقت النهاية.", "Enter a start and an end time.")}</p>}
      <div id="quiet-note" className={form.note}>
        <p>{t("الأوقات بتوقيت الرياض. إشعارات الأمان تصلك فورًا حتى في هذه الفترة.",
          "Times are in Riyadh time. Security notices ignore quiet hours and arrive at once.")}</p>
        <p>{t("تنتظر رسائل الإشعارات الأخرى حتى انتهاء الفترة.", "Messages about other notices wait until quiet hours end.")}</p>
      </div>
    </section>
    {topics.map(([topic, ar, en]) => {
      const kinds = saved.kinds.filter(item => item.topic === topic);
      return kinds.length > 0 && <section key={topic} className={styles.panel} aria-labelledby={`topic-${topic}`}>
        <h2 id={`topic-${topic}`}>{t(ar, en)}</h2>
        <ul className={form.kinds}>{kinds.map(row)}</ul>
      </section>;
    })}
    <div className={form.save}>
      {/* With wrong times it stays in use: pressing it leads to the time to correct. */}
      <button type="submit" className={styles.primary} aria-disabled={blocked}>
        {state === "saving" ? t("جارٍ الحفظ…", "Saving…") : t("حفظ", "Save")}
      </button>
      <p role="status">{state === "saved" && !changed && t("تم حفظ التفضيلات.", "Preferences saved.")}</p>
      {(outdated || state === "failed") && <p role="alert" className={form.problem}>{
        state === "stale" ? t("تغيّرت تفضيلاتك في مكان آخر، ولم يُحفظ هذا التغيير.",
          "Your preferences changed somewhere else, so this change was not saved.")
        : state === "failed" ? t("تعذّر حفظ التفضيلات. حاول مرة أخرى.", "Couldn’t save your preferences. Try again.")
        : t("لم نتأكد من الحفظ. حمّل أحدث التفضيلات للتحقق.",
          "We couldn’t confirm the save. Load the latest preferences to check.")}</p>}
      {outdated && <button type="button" className={styles.secondary} onClick={onReload}>
        {t("تحميل أحدث التفضيلات", "Load latest preferences")}
      </button>}
    </div>
  </form>;
}
