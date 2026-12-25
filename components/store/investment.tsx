"use client";
// The investment requests of a store: the list (V033) and one request (V034).
import { FileText, Lightbulb, MessageCircle, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { address, canDecline, chatWith, interests, states, stepEnquiry, type Enquiry, type Filter, type Interest, type State } from "../../lib/investment";
import { shownIn } from "../../lib/settings";
import { openQuestion } from "./question";
import { day, goTo, Head, Refused, useSaving } from "./settings";
import list from "./coupons.module.css";
import css from "./investment.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
const stateWords: Record<State, Words> = {
  new: { ar: "جديد", en: "New" }, read: { ar: "قيد المراجعة", en: "In review" }, answered: { ar: "تم الرد", en: "Answered" }, declined: { ar: "مرفوض", en: "Declined" }, withdrawn: { ar: "سحبه المستثمر", en: "Withdrawn" },
};
const interestWords: Record<Interest, Words> = {
  partnership: { ar: "شراكة وتوسع", en: "Expansion partnership" }, growth: { ar: "تمويل نمو", en: "Growth funding" }, operating: { ar: "شراكة تشغيلية", en: "Operating partnership" }, other: { ar: "أخرى", en: "Other" },
};
const own: Record<string, Words> = {
  stale: { ar: "تغيّر هذا الطلب قبل أن ترفضه، فلم يُرفض.", en: "This request changed before you declined it, so it was not declined." },
  // The same, and the page has read the request again.
  changed: { ar: "تغيّر هذا الطلب قبل أن ترفضه، فلم يُرفض. تراه الآن كما هو.", en: "This request changed before you declined it, so it was not declined. You see it now as it is." },
  unconfirmed: { ar: "انقطع الاتصال ولا نعرف هل رُفض الطلب. ارفضه مرة أخرى للتأكد.", en: "The connection was lost and we do not know whether the request was declined. Decline it again to be sure." },
  signed_out: { ar: "انتهت جلستك ولم يُرفض الطلب. سجّل الدخول في تبويب آخر ثم حاول مرة أخرى.", en: "Your session ended and the request was not declined. Sign in in another tab, then try again." },
  failed: { ar: "لم يُرفض الطلب. حاول مرة أخرى بعد قليل.", en: "The request was not declined. Try again in a little while." },
};

const small = `${shared.button} ${shared.small}`;
const nameOf = ({ investor }: Enquiry, lang: Locale) => shownIn(investor?.name, lang) || (lang === "ar" ? "مستثمر" : "Investor");
const interestOf = ({ interest }: Enquiry, lang: Locale) => (interestWords[interest as Interest] ?? interestWords.other)[lang];
const StateLabel = ({ lang, state }: { lang: Locale; state: string }) => <span className={`${list.state} ${css.state}`} data-state={state}>{stateWords[state as State]?.[lang] ?? state}</span>;
const Letter = ({ name }: { name: string }) => <span className={css.letter} aria-hidden="true">{[...name][0]}</span>;

export function Investment({ lang, store, filter, found: { size, total, all, investors, items } }: {
  lang: Locale; store: string; filter: Filter; found: { size: number; total: number; all: number; investors: number; items: Enquiry[] };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, { state, interest, page } = filter, last = Math.max(1, Math.ceil(total / size));
  const names = { investor: t("المستثمر", "Investor"), interest: t("نوع الاستثمار", "Investment type"), amount: t("حجم الاستثمار المتوقع", "Expected investment"), state: t("الحالة", "Status"), date: t("تاريخ الطلب", "Request date"), action: t("الإجراء", "Action") };
  const cell = (name: keyof typeof names, content: React.ReactNode) => <td role="cell"><span className={css.name} aria-hidden="true">{names[name]}</span><span>{content}</span></td>;
  const from = Math.min((page - 1) * size + 1, total), to = Math.min(page * size, total);
  return (
    <div className={shared.page}>
      <Head title={t("الاستثمار في متجرك", "Investment in your store")} sub={t("تابع المستثمرين المهتمين بمتجرك وطلبات الاستثمار", "Track interest in your store and review investment requests")} />
      <section className={css.tip} aria-labelledby="tip-title">
        <i><Lightbulb size={32} strokeWidth={1.5} aria-hidden="true" /></i>
        <div><h2 id="tip-title">{t("نصيحة", "Tip")}</h2><p>{t("أكمل ملف متجرك لمساعدة المستثمرين المناسبين في العثور عليك.", "Complete your store profile to help relevant investors find you.")}</p></div>
        <a className={shared.button} href={"/vendor/settings/investment?" + new URLSearchParams({ store })}>{t("تحسين ملفك الاستثماري", "Improve investment profile")}</a>
      </section>
      <ul className={css.figures}>
        <li><i><FileText size={24} strokeWidth={1.5} aria-hidden="true" /></i><p>{t("طلبات الاستثمار", "Investment requests")}<strong>{all}</strong></p></li>
        <li><i><Users size={24} strokeWidth={1.5} aria-hidden="true" /></i><p>{t("مستثمرون مهتمون", "Interested investors")}<strong>{investors}</strong></p></li>
      </ul>
      <form className={list.filter} method="get" action="/vendor/investment" aria-label={t("الفلاتر", "Filters")}>
        <input type="hidden" name="store" value={store} />
        <div className={shared.box}><select name="interest" defaultValue={interest} aria-label={names.interest}><option value="">{t("كل الأنواع", "Every type")}</option>{interests.map(one => <option key={one} value={one}>{interestWords[one][lang]}</option>)}</select></div>
        <div className={shared.box}><select name="state" defaultValue={state} aria-label={names.state}><option value="">{t("كل الحالات", "Every status")}</option>{states.map(one => <option key={one} value={one}>{stateWords[one][lang]}</option>)}</select></div>
        <button type="submit" className={`${shared.button} ${shared.edge}`}>{t("تطبيق", "Apply")}</button>
      </form>
      <section className={css.results} aria-labelledby="list-title">
        <div className={css.resultsHead}><h2 id="list-title">{t("المستثمرون المهتمون بك", "Investors interested in your store")}</h2>{(state || interest) && <a className={small} href={address(store, {})}>{t("عرض الكل", "View all")}</a>}</div>
        {!items.length ? <p className={css.none}>{all ? t("لا توجد نتائج مطابقة.", "Nothing matches.") : t("لم يصلك أي طلب استثمار بعد.", "You have not received an investment request yet.")}</p> : (
          <table className={css.table} role="table" aria-labelledby="list-title">
            <thead role="rowgroup"><tr role="row">{Object.values(names).map(name => <th key={name} role="columnheader" scope="col">{name}</th>)}</tr></thead>
            <tbody role="rowgroup">{items.map(enquiry => {
              const name = nameOf(enquiry, lang);
              return (
                <tr key={enquiry.id} role="row">
                  <th role="rowheader" scope="row"><span className={css.who}><Letter name={name} />{name}</span></th>
                  {cell("interest", interestOf(enquiry, lang))}{cell("amount", <bdi>{enquiry.amount}</bdi>)}{cell("state", <StateLabel lang={lang} state={enquiry.state} />)}{cell("date", day(lang, enquiry.createdAt))}
                  <td role="cell"><a className={small} href={address(store, filter, enquiry.id)} aria-label={t("عرض طلب ", "View the request of ") + name}>{t("عرض", "View")}</a></td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </section>
      {total > 0 && <nav className={list.pages} aria-label={t("صفحات النتائج", "Result pages")}>
        <p>{t(`عرض ${from} إلى ${to} من ${total} نتيجة`, `Showing ${from} to ${to} of ${total} results`)}</p>
        {page > 1 && <a className={small} href={address(store, { ...filter, page: Math.min(page - 1, last) })}>{t("السابق", "Previous")}</a>}
        {page < last && <a className={small} href={address(store, { ...filter, page: page + 1 })}>{t("التالي", "Next")}</a>}
      </nav>}
    </div>
  );
}

export function InvestmentRequest({ lang, account, store, filter, first, may }: {
  lang: Locale; account: string; store: string; filter: Filter; first: Enquiry; may: { answer: boolean; /** The store's messages are open and this person may write. */ write: boolean };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [enquiry, setEnquiry] = useState(first), saving = useSaving(false), question = useRef<HTMLDialogElement>(null), newest = useRef(Promise.resolve(first)), name = nameOf(enquiry, lang);
  // Whoever has it open has read it. The browser says so, because a page that is only fetched must change nothing. If it fails, the request stays new.
  useEffect(() => {
    if (first.state === "new") newest.current = stepEnquiry(account, store, first, "open").then(answer => {
      if (answer.ok) setEnquiry(answer.value);
      return answer.ok ? answer.value : first;
    });
  }, [account, store, first]);
  function show(now: Enquiry) {
    newest.current = Promise.resolve(now);
    setEnquiry(now);
    // The button goes away with a request that is over, so the keyboard moves on to what happened.
    if (!canDecline(now)) goTo("request-over");
  }
  async function decline() {
    question.current?.close();
    await saving.run(async () => {
      // Marking it as read gave it a new revision, and declining needs the newest one.
      const answer = await stepEnquiry(account, store, await newest.current, "decline");
      if (answer.ok) show(answer.value);
      if (answer.ok || answer.code !== "stale") return answer;
      // The investor withdrew it, or a colleague was faster. Opening it once more changes nothing and answers with the request as it is now.
      const now = await stepEnquiry(account, store, first, "open");
      if (!now.ok) return answer;
      show(now.value);
      return { ...answer, code: "changed" };
    });
  }
  const facts = [
    [t("نوع الاهتمام", "Type of interest"), interestOf(enquiry, lang)], [t("حجم الاستثمار المتوقع", "Expected investment"), <bdi key="amount">{enquiry.amount}</bdi>],
    [t("الهدف من الاستثمار", "Investment goal"), <bdi key="goal">{enquiry.goal}</bdi>], [t("تاريخ الطلب", "Request date"), day(lang, enquiry.createdAt)],
  ];
  return (
    <div className={shared.page}>
      <a className={`${shared.link} ${css.back}`} href={address(store, filter)}>{t("العودة إلى طلبات الاستثمار", "Back to the investment requests")}</a>
      <div className={css.request}>
        <div className={css.requestHead}><h1>{t("تفاصيل طلب الاستثمار", "Investment request details")}</h1><StateLabel lang={lang} state={enquiry.state} /></div>
        <p className={css.who}><Letter name={name} /><b>{name}</b></p>
        <section className={shared.card} aria-labelledby="facts-title"><h2 id="facts-title">{t("تفاصيل الطلب", "Request details")}</h2>
          <dl className={css.facts}>{facts.map(([label, value]) => <div key={label as string}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
        <section className={shared.card} aria-labelledby="message-title"><h2 id="message-title">{t("رسالة المستثمر", "Investor message")}</h2><p className={css.message} dir="auto">{enquiry.message}</p></section>
        <p className={css.over} id="request-over" tabIndex={-1} role="status">{enquiry.state === "declined" ? t("رُفض هذا الطلب.", "This request was declined.") : enquiry.state === "withdrawn" ? t("سحب المستثمر هذا الطلب.", "The investor withdrew this request.") : ""}</p>
        <Refused lang={lang} code={saving.trouble} own={own} />
        <div className={shared.foot}>
          {may.write ? <a className={`${shared.button} ${shared.main}`} href={chatWith(store, enquiry)}><MessageCircle size={20} strokeWidth={1.5} aria-hidden="true" />{t("مراسلة المستثمر", "Message investor")}</a>
            : <button type="button" className={`${shared.button} ${shared.main}`} disabled aria-describedby="message-off"><MessageCircle size={20} strokeWidth={1.5} aria-hidden="true" />{t("مراسلة المستثمر", "Message investor")}</button>}
          {may.answer && canDecline(enquiry) && <button type="button" className={shared.button} aria-disabled={saving.busy || undefined} onClick={() => { if (!saving.busy) openQuestion(question.current!); }}>{saving.busy ? t("جارٍ الرفض…", "Declining…") : t("رفض الطلب", "Decline request")}</button>}
        </div>
        {!may.write && <p className={shared.hint} id="message-off">{t("المراسلة غير متاحة الآن، أو ليست لديك صلاحية لها.", "Messages are not available now, or you do not have the right to send them.")}</p>}
      </div>
      <dialog ref={question} className={shared.ask} aria-labelledby="decline-title" aria-describedby="decline-text">
        <h2 id="decline-title">{t("ترفض طلب الاستثمار؟", "Decline this investment request?")}</h2>
        <p id="decline-text">{t("يرى المستثمر أن طلبه رُفض، ولا يمكن التراجع عن الرفض.", "The investor sees that the request was declined. This cannot be undone.")}</p>
        <button type="button" className={`${shared.button} ${shared.danger}`} onClick={() => void decline()}>{t("نعم، ارفض الطلب", "Yes, decline it")}</button>
        <button type="button" className={shared.button} data-safe onClick={() => question.current?.close()}>{t("ليس الآن", "Not now")}</button>
      </dialog>
    </div>
  );
}

/** A request that this store never received, or an address with a mistake in it. */
export function NoRequest({ lang, store }: { lang: Locale; store: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={shared.page}>
      <Head title={t("تفاصيل طلب الاستثمار", "Investment request details")} sub={t("لا يوجد هذا الطلب في متجرك.", "Your store has no such request.")} />
      <a className={`${shared.button} ${shared.main}`} href={address(store, {})}>{t("العودة إلى طلبات الاستثمار", "Back to the investment requests")}</a>
    </div>
  );
}
