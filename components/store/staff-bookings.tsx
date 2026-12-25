"use client";
// What the stores ask Souqak's models for, and the team's answer. A request that waits is confirmed or declined, and a
// confirmed one can only be cancelled. The store reads the reason in its own list, so declining and cancelling need one.
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { answerBooking, answerWords, longestReason, momentName, sessionNames, staffBookingsPage, states, type State, type Step } from "../../lib/bookings";
import type { Locale, Text } from "../../lib/catalog";
import type { StaffBooking } from "../../lib/server/bookings";
import { inWords, lastPage } from "../../lib/services";
import { moved } from "./question";
import { Pages, Said } from "./services";
import css from "./staff-bookings.module.css";
import frame from "./staff-applications.module.css";

export const staffBookingsTitle: Text = { ar: "حجوزات الموديلات", en: "Model bookings" };
const tabs: Record<State, Text> = {
  waiting: { ar: "بانتظار الرد", en: "Waiting" }, confirmed: { ar: "المؤكدة", en: "Confirmed" },
  declined: { ar: "المعتذر عنها", en: "Declined" }, cancelled: { ar: "الملغاة", en: "Cancelled" },
};
const nothing: Record<State, Text> = {
  waiting: { ar: "لا يوجد طلب بانتظار الرد.", en: "No request is waiting for an answer." }, confirmed: { ar: "لا يوجد حجز مؤكد.", en: "No booking is confirmed." },
  declined: { ar: "لم يُعتذر عن أي طلب.", en: "No request was declined." }, cancelled: { ar: "لم يُلغَ أي حجز.", en: "No booking was cancelled." },
};
const done: Record<Step, Text> = {
  confirm: { ar: "تم تأكيد طلب ", en: "Confirmed: the request of " }, decline: { ar: "تم الاعتذار عن طلب ", en: "Declined: the request of " }, cancel: { ar: "تم إلغاء حجز ", en: "Cancelled: the booking of " },
};
type Found = { items: StaffBooking[]; total: number; page: number; size: number };

function Head({ lang }: { lang: Locale }) {
  return <div className={frame.head}><h1>{staffBookingsTitle[lang]}</h1><p>{lang === "ar" ? "المواعيد التي طلبتها المتاجر، والأطول انتظارًا أولًا. يقرأ المتجر ردك في قائمة حجوزاته." : "The times that stores asked for, the longest waiting first. The store reads your answer in its list of bookings."}</p></div>;
}

export function StaffBookings({ lang, state, found, account }: { lang: Locale; state: State; found: Found; account: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter();
  const box = useRef<HTMLElement>(null), working = useRef(false);
  const [gone, setGone] = useState<string[]>([]), [busy, setBusy] = useState(""), [asking, setAsking] = useState(""), [reason, setReason] = useState(""), [wrong, setWrong] = useState(false);
  const [trouble, setTrouble] = useState<{ id: string; code: string } | null>(null), [said, setSaid] = useState("");
  const same = ({ id, revision }: StaffBooking) => id + " " + revision, items = found.items.filter(one => !gone.includes(same(one)));
  const storeName = (one: StaffBooking) => inWords({ ar: one.storeAr, en: one.storeEn }, lang)?.text ?? one.storeId;
  const ending: Step = state === "confirmed" ? "cancel" : "decline";

  function ask(id: string) {
    setAsking(id); setReason(""); setWrong(false); setTrouble(null);
    if (id) setTimeout(() => document.getElementById("booking-reason")?.focus());
  }
  async function answer(one: StaffBooking, step: Step) {
    // A second click while the first one is on its way.
    if (working.current) return;
    const words = reason.trim();
    if (step !== "confirm" && !words) { setWrong(true); return document.getElementById("booking-reason")?.focus(); }
    working.current = true;
    setBusy(one.id + step); setTrouble(null); setSaid("");
    const got = await answerBooking(account, one.id, step, one.revision, step === "confirm" ? undefined : words);
    working.current = false;
    setBusy("");
    if (!got.ok) {
      setTrouble({ id: one.id, code: got.code });
      if (["stale", "closed", "missing"].includes(got.code)) router.refresh();
      return;
    }
    setAsking(""); setReason(""); setWrong(false);
    setSaid(done[step][lang] + storeName(one) + ".");
    // The next request moves under the finger, so a double click must not answer it too.
    setGone(all => [...all, same(one)]);
    moved(box.current);
    setTimeout(() => box.current?.focus());
    router.refresh();
  }

  const problem = trouble && (
    <p className={css.trouble} role="alert">{answerWords(trouble.code, lang)}{" "}
      {trouble.code === "signed_out" && <a href={"/sign-in?next=" + encodeURIComponent(staffBookingsPage(state, found.page))}>{t("تسجيل الدخول", "Sign in")}</a>}</p>
  );
  return (
    <div className={frame.page}>
      <Head lang={lang} />
      <section ref={box} tabIndex={-1} className={frame.list + " " + css.box} aria-label={staffBookingsTitle[lang]}>
        <nav className={frame.tabs} aria-label={t("حالة الطلب", "State of the request")}>
          {states.map(one => <a key={one} href={staffBookingsPage(one)} aria-current={one === state ? "page" : undefined}>{tabs[one][lang]}</a>)}
        </nav>
        <p className={css.said} role="status">{said}</p>
        {!items.some(({ id }) => id === trouble?.id) && problem}
        {items.length ? <ul className={css.rows}>{items.map(one => {
          const open = asking === one.id, waits = state === "waiting";
          return (
            <li key={same(one)} className={css.row}>
              <div className={css.who}>
                <h2><Said text={{ ar: one.storeAr, en: one.storeEn }} lang={lang} /></h2>
                {one.stopped && <span className={css.mark}>{t("أوقفه سوقك", "Stopped by Souqak")}</span>}
              </div>
              <dl>
                <div><dt>{t("الموديل", "Model")}</dt><dd><Said text={one.provider.name} lang={lang} /></dd></div>
                <div><dt>{t("الموعد", "Time")}</dt><dd><time dateTime={one.startsAt}>{momentName(one.startsAt, lang)}</time></dd></div>
                <div><dt>{t("المدة", "Length")}</dt><dd>{t(`${one.minutes} دقيقة`, `${one.minutes} minutes`)}</dd></div>
                <div><dt>{t("نوع الجلسة", "Kind of session")}</dt><dd>{sessionNames[one.session][lang]}</dd></div>
                <div><dt>{t("وقت الطلب", "Asked on")}</dt><dd><time dateTime={one.requestedAt}>{momentName(one.requestedAt, lang)}</time></dd></div>
                {one.decidedAt && <div><dt>{t("وقت الرد", "Answered on")}</dt><dd><time dateTime={one.decidedAt}>{momentName(one.decidedAt, lang)}</time></dd></div>}
                {one.notes && <div className={css.words}><dt>{t("ملاحظات المتجر", "The store's notes")}</dt><dd><bdi>{one.notes}</bdi></dd></div>}
                {one.reason && <div className={css.words}><dt>{t("السبب الذي يقرؤه المتجر", "The reason that the store reads")}</dt><dd><bdi>{one.reason}</bdi></dd></div>}
              </dl>
              {trouble?.id === one.id && problem}
              {!waits && state !== "confirmed" ? null : one.own ? <p className={css.hint}>{answerWords("own", lang)}</p> : open ? (
                <div className={frame.field}>
                  <label htmlFor="booking-reason">{t("السبب. يقرؤه المتجر.", "The reason. The store reads it.")}</label>
                  <textarea id="booking-reason" dir="auto" maxLength={longestReason} value={reason} aria-invalid={wrong || undefined} aria-describedby={wrong ? "booking-reason-wrong" : undefined}
                    onChange={event => { setReason(event.target.value); setWrong(false); }} />
                  {wrong && <p className={frame.error} id="booking-reason-wrong">{t("اكتب السبب.", "Write the reason.")}</p>}
                  <div className={css.press}>
                    <button type="button" className={frame.main + " " + frame.delete} aria-disabled={!!busy || undefined} onClick={() => void answer(one, ending)}>
                      {busy ? t("جارٍ الإرسال…", "Sending…") : waits ? t("نعم، اعتذر عن الطلب", "Yes, decline the request") : t("نعم، ألغِ الحجز", "Yes, cancel the booking")}</button>
                    <button type="button" className={frame.second + " " + frame.quiet} aria-disabled={!!busy || undefined} onClick={() => { if (!working.current) ask(""); }}>{waits ? t("لا، أبقه منتظرًا", "No, let it wait") : t("لا، أبقِ الحجز", "No, keep the booking")}</button>
                  </div>
                </div>
              ) : (
                <div className={css.press}>
                  {waits && <button type="button" className={frame.main} aria-disabled={!!busy || undefined} onClick={() => void answer(one, "confirm")}>{busy === one.id + "confirm" ? t("جارٍ التأكيد…", "Confirming…") : t("تأكيد الحجز", "Confirm the booking")}</button>}
                  <button type="button" className={frame.second} aria-disabled={!!busy || undefined} onClick={() => { if (!working.current) ask(one.id); }}>{waits ? t("الاعتذار عن الطلب", "Decline the request") : t("إلغاء الحجز", "Cancel the booking")}</button>
                </div>
              )}
            </li>
          );
        })}</ul> : <div className={frame.empty}><h2>{nothing[state][lang]}</h2>{found.page > 1 && <a className={frame.second} href={staffBookingsPage(state)}>{t("الصفحة الأولى", "The first page")}</a>}</div>}
        <Pages lang={lang} page={found.page} last={lastPage(found.total, found.size)} href={to => staffBookingsPage(state, to)} />
      </section>
      <p className={css.zone}>{t("كل الأوقات بتوقيت الرياض.", "All times are in Riyadh.")}</p>
    </div>
  );
}

export function StaffBookingsNotice({ lang, kind }: { lang: Locale; kind: "denied" | "failed" }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter(), [busy, start] = useTransition();
  return (
    <div className={frame.page}>
      <Head lang={lang} />
      <section className={frame.list} aria-label={staffBookingsTitle[lang]}>
        <div className={frame.empty} role={kind === "failed" ? "alert" : undefined}>
          <h2>{kind === "denied" ? answerWords("denied", lang) : t("تعذّر تحميل الحجوزات", "The bookings did not load")}</h2>
          <p>{kind === "denied" ? t("اطلب الصلاحية من مسؤول فريق سوقك.", "Ask the person who manages Souqak's team for it.") : t("لم يتغيّر أي حجز. حاول مرة أخرى بعد قليل.", "Nothing changed. Try again in a moment.")}</p>
          {kind === "failed" && <button type="button" className={frame.second} aria-disabled={busy || undefined} onClick={() => { if (!busy) start(() => router.refresh()); }}>{busy ? t("جارٍ التحميل…", "Loading…") : t("إعادة المحاولة", "Try again")}</button>}
        </div>
      </section>
    </div>
  );
}
