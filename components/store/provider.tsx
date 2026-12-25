"use client";
// One marketing company, model or influencer, and for a model the card that asks for a time. A request only waits until the
// Souqak team answers, so nothing here says "booked". Pictures, rating, height, weight and eye colour have nothing behind them.
import { useEffect, useRef, useState } from "react";
import { askFor, dayName, freeDays, longestNote, momentName, monthName, nextMonth, readTimes, sessionNames, sessions, timeName, today, weekDays, weeks, type Asked, type Day, type Session, type Time } from "../../lib/bookings";
import type { Locale } from "../../lib/catalog";
import type { ServiceProvider } from "../../lib/server/services";
import { bookingsPage, failureWords, kindPage, kindWords, servicesPage, servicesTitle, yearsWords } from "../../lib/services";
import { Said, ServicesHead, ServiceSign, SocialLinks } from "./services";
import base from "./services.module.css";
import form from "./affiliate.module.css";
import css from "./provider.module.css";

const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

/** The free times of the first month, or why there are none to show. */
export type Booking = { month: string; days: Day[] } | "off" | "failed";

export function Provider({ lang, account, store, provider, booking, canAsk, canRead }: {
  lang: Locale; account: string; store: string; provider: ServiceProvider;
  /** Only a model can be booked. */
  booking: Booking | null;
  canAsk: boolean; canRead: boolean;
}) {
  const t = say(lang), { kind, facts } = provider, words = kindWords[kind], none = t("غير مذكور", "Not given");
  const known: [string, React.ReactNode][] = [
    ...(kind === "company" ? [] : [[t("الجنس", "Gender"), facts.gender ? facts.gender === "male" ? t("ذكر", "Male") : t("أنثى", "Female") : none] as [string, React.ReactNode]]),
    [t("الخبرة", "Experience"), facts.experienceYears === null ? none : yearsWords(facts.experienceYears, lang)],
    [t("اللغات", "Languages"), facts.languages.length ? <ul className={css.spoken}>{facts.languages.map((language, index) => <li key={index}><Said text={language} lang={lang} /></li>)}</ul> : none],
  ];
  return (
    <div className={base.page}>
      <ServicesHead lang={lang} title={<Said text={provider.name} lang={lang} />} trail={[{ title: servicesTitle, href: servicesPage(store) }, { title: words.many, href: kindPage(store, kind) }]} />
      <div className={booking ? css.two : undefined}>
        <div className={css.stack}>
          <section className={base.card + " " + css.who} aria-label={t("التفاصيل", "Details")}>
            <ServiceSign name={kind} round />
            <div>
              <p className={css.labels}><span className={base.label}>{words.one[lang]}</span>{provider.featured && <span className={base.label}>{t("مميز", "Featured")}</span>}</p>
              <p className={css.summary}><Said text={provider.summary} lang={lang} /></p>
              {provider.city && <p className={css.city}><ServiceSign name="place" /><Said text={provider.city} lang={lang} /></p>}
              {provider.tags.length > 0 && <ul className={css.tags} aria-label={t("الوسوم", "Tags")}>{provider.tags.map((tag, index) => <li key={index}><Said text={tag} lang={lang} /></li>)}</ul>}
              {provider.about && <p className={css.about}><Said text={provider.about} lang={lang} /></p>}
              <div className={css.social}><SocialLinks lang={lang} links={provider.links} /></div>
              <p className={form.hint}>{t("لا توجد صور بعد.", "There are no pictures yet.")}</p>
            </div>
          </section>
          <section className={base.card + " " + form.box} aria-labelledby="facts">
            <h2 id="facts">{t("معلومات", "Facts")}</h2>
            <dl className={css.facts}>{known.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          </section>
        </div>
        {booking && <Ask lang={lang} account={account} store={store} model={provider} booking={booking} canAsk={canAsk} canRead={canRead} />}
      </div>
    </div>
  );
}

function Ask({ lang, account, store, model, booking, canAsk, canRead }: {
  lang: Locale; account: string; store: string; model: ServiceProvider; booking: Booking; canAsk: boolean; canRead: boolean;
}) {
  const t = say(lang), title = <h2 id="ask"><ServiceSign name="date" />{t("طلب موعد", "Ask for a time")}</h2>;
  const first = today().slice(0, 7), given = typeof booking === "object" ? booking : { month: first, days: [] };
  const [shown, setShown] = useState(given), [turning, setTurning] = useState(false), [day, setDay] = useState(""), [time, setTime] = useState<Time | null>(null);
  const [session, setSession] = useState<Session | "">(""), [notes, setNotes] = useState(""), [wrong, setWrong] = useState<"time" | "session" | "">("");
  const [trouble, setTrouble] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState<Asked | null>(null);
  const key = useRef(""), working = useRef(false), done = useRef<HTMLHeadingElement>(null), kinds = useRef<HTMLFieldSetElement>(null), days = useRef<HTMLTableElement>(null);
  useEffect(() => { if (sent) done.current?.focus(); }, [sent]);
  // Another wish is another request, so it gets another key. The same wish keeps its key, also after a lost answer.
  const change = (then: () => void) => { key.current = ""; setWrong(""); then(); };

  if (typeof booking === "string") return (
    <section className={base.card + " " + form.box} aria-labelledby="ask">
      {title}
      <p className={form.hint} role={booking === "failed" ? "alert" : undefined}>{booking === "off" ? t("الحجز غير متاح بعد، فلا يمكن طلب موعد الآن.", "Booking is not open yet, so no time can be asked for now.") : t("تعذّر تحميل المواعيد الآن.", "The times could not be loaded just now.")}</p>
      {booking === "failed" && <a className={base.button + " " + base.edge} href="">{t("حاول مرة أخرى", "Try again")}</a>}
    </section>
  );
  if (sent) return (
    <section className={base.card + " " + form.box} aria-labelledby="ask">
      <h2 id="ask" ref={done} tabIndex={-1}>{t("أُرسل طلبك", "Your request is sent")}</h2>
      <p className={form.now}><strong>{momentName(sent.startsAt, lang)}</strong><br />{sessionNames[sent.session][lang]}</p>
      <p>{t("الطلب بانتظار رد فريق سوقك. ليس حجزاً مؤكداً بعد.", "The request waits for an answer of the Souqak team. It is not a confirmed booking yet.")}</p>
      {canRead && <a className={base.button + " " + base.edge} href={bookingsPage(store)}>{t("حجوزات المتجر", "The store's bookings")}</a>}
    </section>
  );

  /** Reads a month again or another one. What was typed stays. */
  async function open(month: string) {
    if (working.current) return;
    working.current = true; setTurning(true);
    const answer = await readTimes(account, store, model.id, month);
    if (answer.ok) { setShown({ month, days: freeDays(answer.value.days) }); setDay(""); setTime(null); }
    else setTrouble(answer.code === "unconfirmed" ? t("تعذّر تحميل المواعيد. تحقق من اتصالك ثم حاول مرة أخرى.", "The times could not be loaded. Check your connection, then try again.") : failureWords(answer.code, lang));
    working.current = false; setTurning(false);
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (working.current) return;
    setTrouble("");
    if (!time) { setWrong("time"); return days.current?.querySelector("button")?.focus(); }
    if (!session) { setWrong("session"); return kinds.current?.querySelector("input")?.focus(); }
    working.current = true; setBusy(true);
    key.current ||= crypto.randomUUID();
    const answer = await askFor(account, store, model.id, { key: key.current, time: time.id, session, ...(notes.trim() && { notes: notes.trim() }) });
    working.current = false; setBusy(false);
    if (answer.ok) return setSent(answer.value);
    setTrouble(failureWords(answer.code, lang));
    if (answer.code === "taken" || answer.code === "missing") { key.current = ""; void open(shown.month); }
  }
  const now = today(), free = new Map(shown.days.map(({ date, times }) => [date, times])), week = weekDays(lang);
  const turn = (by: 1 | -1, words: string, stop: boolean) => <button type="button" className={css.turnMonth} disabled={turning || stop} aria-label={words} onClick={() => { setTrouble(""); change(() => void open(nextMonth(shown.month, by))); }}><ServiceSign name="next" turn /></button>;
  return (
    <form className={base.card + " " + form.box} onSubmit={send} noValidate aria-labelledby="ask">
      {title}
      <div className={css.month}>
        <span className={css.back}>{turn(-1, t("الشهر السابق", "Previous month"), shown.month <= first)}</span>
        <h3 aria-live="polite">{monthName(shown.month, lang)}</h3>
        {turn(1, t("الشهر التالي", "Next month"), Number(shown.month.slice(0, 4)) * 12 + Number(shown.month.slice(5)) >= Number(first.slice(0, 4)) * 12 + Number(first.slice(5)) + 12)}
      </div>
      <table ref={days} className={css.days} aria-label={monthName(shown.month, lang)} aria-busy={turning}>
        <thead><tr>{week.map(({ short, long }) => <th key={long} scope="col" abbr={long}>{short}</th>)}</tr></thead>
        <tbody>{weeks(shown.month).map((row, index) => <tr key={index}>{row.map((date, place) => <td key={place}>{date && (free.has(date)
          ? <button type="button" aria-pressed={date === day} aria-label={dayName(date, lang)} disabled={turning} onClick={() => change(() => { setDay(date); setTime(null); })}>{Number(date.slice(8))}</button>
          : <span className={date === now ? css.now : undefined}>{Number(date.slice(8))}</span>)}</td>)}</tr>)}</tbody>
      </table>
      {!shown.days.length && <p className={form.hint} role="status">{t("لا يوجد وقت متاح في هذا الشهر.", "There is no free time in this month.")}</p>}
      {shown.days.length > 0 && !day && <p className={wrong === "time" ? form.wrong : form.hint} role={wrong === "time" ? "alert" : undefined}>{t("اختر يوماً من الأيام الملوّنة، ثم وقتاً.", "Choose one of the coloured days, then a time.")}</p>}
      {day && <fieldset className={css.times}>
        <legend>{t("الأوقات المتاحة", "Free times")} <span>{t("(بتوقيت الرياض)", "(Riyadh time)")}</span></legend>
        <div>{free.get(day)?.map(one => <button key={one.id} type="button" aria-pressed={one.id === time?.id} onClick={() => change(() => setTime(one))}>{timeName(one.time, lang)}</button>)}</div>
        {wrong === "time" && <p className={form.wrong} role="alert">{t("اختر وقتاً.", "Choose a time.")}</p>}
      </fieldset>}
      <fieldset ref={kinds} className={form.kinds}>
        <legend>{t("نوع الجلسة", "Kind of session")}</legend>
        {sessions.map(name => <label key={name}><input type="radio" name="session" checked={session === name} onChange={() => change(() => setSession(name))} />{sessionNames[name][lang]}</label>)}
      </fieldset>
      {wrong === "session" && <p className={form.wrong} role="alert">{t("اختر نوع الجلسة.", "Choose the kind of session.")}</p>}
      <label htmlFor="booking-notes">{t("ملاحظات (اختياري)", "Notes (optional)")}</label>
      <textarea id="booking-notes" className={css.notes} rows={3} maxLength={longestNote} value={notes} onChange={event => { const { value } = event.target; change(() => setNotes(value)); }} />
      {trouble && <p className={form.trouble} role="alert">{trouble}</p>}
      {canAsk ? <button className={base.button + " " + base.main} disabled={busy || turning || !shown.days.length}>{busy ? t("جارٍ الإرسال…", "Sending…") : t("إرسال طلب الموعد", "Send the request")}</button>
        : <p className={form.hint}>{t("ليس لحسابك إذن لطلب موعد في هذا المتجر.", "Your account does not have permission to ask for a time in this store.")}</p>}
      <p className={form.hint}>{t("هذا طلب فقط. يؤكده فريق سوقك أو يعتذر عنه، ولا يُدفع شيء هنا.", "This is only a request. The Souqak team confirms or declines it, and nothing is paid here.")}</p>
    </form>
  );
}
