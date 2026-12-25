"use client";
// The marketing companies, models and influencers that the stores may find, for Souqak's team. One right writes them and the
// free times of a model, another one checks them: the stores see only who is listed, and every change takes that away again.
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { dayName, momentName, monthName, nextMonth, timeName, today } from "../../lib/bookings";
import type { Locale, Text } from "../../lib/catalog";
import type { ProviderList, StaffProvider as Provider, StaffTime } from "../../lib/server/providers";
import {
  addProvider, addTime, addWords, changeProvider, checkProvider, draftErrors, draftOf, inWords, kinds, kindWords, lastPage, providerFieldWords, providerForm, providerStates,
  providerWords, removeTime, socialLinks, staffProviderPage, staffProvidersPage, timeAfter, yearsWords, type Check, type Kind, type ProviderDraft, type ProvidersAsked, type ProviderState,
} from "../../lib/services";
import type { Answer } from "../../lib/vendor-documents";
import { changed, moved } from "./question";
import { Pages, Said } from "./services";
import { Choice, Denied, Facts, Failed, Field, Nothing, Tabs, useFirstWrong } from "./staff-parts";
import parts from "./staff-parts.module.css";
import css from "./staff-providers.module.css";
import frame from "./staff-applications.module.css";

export const staffProvidersTitle: Text = { ar: "مقدمو الخدمات", en: "Service providers" };
const stateWords: Record<ProviderState, { one: Text; none: Text; badge?: string }> = {
  waiting: { one: { ar: "بانتظار المراجعة", en: "Waiting for a check" }, none: { ar: "لا أحد بانتظار المراجعة.", en: "Nobody is waiting for a check." } },
  listed: { one: { ar: "ظاهر للمتاجر", en: "Shown to stores" }, none: { ar: "لا أحد ظاهر للمتاجر.", en: "Nobody is shown to the stores." }, badge: "approved" },
  off: { one: { ar: "مخفي", en: "Taken off" }, none: { ar: "لم يُخفَ أحد.", en: "Nobody was taken off." }, badge: "refused" },
};
const genders: Record<"female" | "male", Text> = { female: { ar: "أنثى", en: "Woman" }, male: { ar: "ذكر", en: "Man" } };
const longestReason = 500, mostWords = 40;

function Head({ lang, children }: { lang: Locale; children?: React.ReactNode }) {
  return (
    <div className={frame.head + " " + css.head}>
      <div><h1>{staffProvidersTitle[lang]}</h1><p>{lang === "ar" ? "شركات التسويق والموديلات والمؤثرون. لا يرى المتجر إلا من تمت مراجعته وإظهاره." : "Marketing companies, models and influencers. A store sees only those who were checked and are shown."}</p></div>
      {children}
    </div>
  );
}
const Badge = ({ lang, state }: { lang: Locale; state: ProviderState }) => <span className={frame.badge} data-status={stateWords[state].badge}>{stateWords[state].one[lang]}</span>;

export function StaffProviders({ lang, asked, found, write }: { lang: Locale; asked: ProvidersAsked; found: ProviderList; write: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, searched = !!(asked.search || asked.kind);
  return (
    <div className={frame.page}>
      <Head lang={lang}>{write && <a className={frame.main} href={staffProviderPage("new")}><Plus size={20} strokeWidth={1.5} aria-hidden="true" />{t("إضافة", "Add")}</a>}</Head>
      <section className={frame.list} aria-label={staffProvidersTitle[lang]}>
        <Tabs label={t("حالة الظهور", "Whether stores see them")} tabs={providerStates.map(state => ({ href: staffProvidersPage({ ...asked, state, page: 1 }), words: `${stateWords[state].one[lang]} (${found.counts[state]})`, now: state === asked.state }))} />
        <form className={css.search} action="/staff/providers" role="search">
          {asked.state !== "waiting" && <input type="hidden" name="state" value={asked.state} />}
          <Field label={t("الاسم", "Name")}>{field => <input {...field} type="search" name="search" dir="auto" maxLength={100} defaultValue={asked.search} />}</Field>
          <Field label={t("النوع", "Kind")}>{field => <Choice {...field} name="kind" defaultValue={asked.kind}><option value="">{t("الكل", "All")}</option>{kinds.map(kind => <option key={kind} value={kind}>{kindWords[kind].many[lang]}</option>)}</Choice>}</Field>
          <button className={frame.second}>{t("بحث", "Search")}</button>
        </form>
        {found.items.length ? <ul className={css.rows}>{found.items.map(one => (
          <li key={one.id}>
            <div><h2><Said text={one.name} lang={lang} /></h2><p>{kindWords[one.kind].one[lang]}{one.city && <>{" · "}<Said text={one.city} lang={lang} /></>}{" · "}{t("أُضيف ", "Added ")}{momentName(one.enteredAt, lang)}</p></div>
            <a className={frame.open} href={staffProviderPage(one.id)} aria-label={t("فتح: ", "Open: ") + (inWords(one.name, lang)?.text ?? one.id)}>{t("فتح", "Open")}</a>
          </li>
        ))}</ul> : (
          <Nothing title={searched ? t("لا توجد نتيجة لهذا البحث.", "Nothing fits this search.") : stateWords[asked.state].none[lang]}>
            {(searched || found.page > 1) && <a className={frame.second} href={staffProvidersPage({ state: asked.state })}>{t("عرض الكل", "Show all")}</a>}</Nothing>
        )}
        <Pages lang={lang} page={found.page} last={lastPage(found.total, found.size)} href={page => staffProvidersPage({ ...asked, page })} />
      </section>
    </div>
  );
}

/** One of them, or with `given` null the empty form of a new one. */
export function StaffProvider({ lang, given, account, write, check, times }: {
  lang: Locale; given: Provider | null; account: string; write: boolean; check: boolean; times: { month: string; list: StaffTime[] | null } | null;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter(), working = useRef(false), notes = useRef<HTMLDivElement>(null), key = useRef("");
  const [saved, setSaved] = useState<Provider | null>(null), [draft, setDraft] = useState<ProviderDraft | null>(given ? null : draftOf(null));
  const [busy, setBusy] = useState(""), [said, setSaid] = useState(""), [trouble, setTrouble] = useState<{ at: string; code: string } | null>(null);
  const [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [wrong, setWrong] = useState(false);
  // What was just saved is newer than what the page was drawn with, until the page is read again.
  const one = saved && Number(saved.revision) >= Number(given?.revision ?? 0) ? saved : given;

  /** One thing at a time: a second press while the first one is on its way does nothing. */
  async function run<T>(at: string, send: () => Promise<Answer<T>>, done: (value: T) => string): Promise<Answer<T> | null> {
    if (working.current) return null;
    working.current = true;
    setBusy(at); setTrouble(null); setSaid("");
    const answer = await send();
    working.current = false;
    setBusy("");
    if (!answer.ok) { setTrouble({ at, code: answer.code }); return answer; }
    // The buttons mean something else now, so a double click must not press the next one.
    changed();
    setSaid(done(answer.value));
    setTimeout(() => notes.current?.focus());
    return answer;
  }
  async function decide(action: Check) {
    if (!one) return;
    const words = reason.trim();
    if (action === "take_off" && !words) { setWrong(true); return document.getElementById("take-off-reason")?.focus(); }
    const answer = await run(action, () => checkProvider(account, one, action, action === "take_off" ? words : undefined),
      () => action === "list" ? t("يظهر الآن للمتاجر.", "The stores see it now.") : t("لم يعد يظهر للمتاجر.", "The stores no longer see it."));
    if (!answer?.ok) return;
    setSaved(answer.value); setAsking(false); setReason("");
    router.refresh();
  }
  async function save(kind: Kind, form: ReturnType<typeof providerForm>) {
    key.current ||= crypto.randomUUID();
    const answer = await run("save", () => one ? changeProvider(account, one, form) : addProvider(account, key.current, kind, form),
      value => value.state === "listed" ? t("لم يتغيّر شيء، وما زال ظاهرًا للمتاجر.", "Nothing changed, and the stores still see it.") : t("حُفظ. يظهر للمتاجر بعد مراجعته.", "Saved. The stores see it after a check."));
    if (!answer?.ok) return answer;
    setSaved(answer.value); setDraft(null);
    if (!one) window.history.replaceState(null, "", staffProviderPage(answer.value.id));
    router.refresh();
    return answer;
  }

  const here = one ? staffProviderPage(one.id) : staffProviderPage("new");
  const problem = (at: string) => trouble?.at === at && (
    <p className={css.trouble} role="alert">{providerWords(trouble.code, lang)}{" "}{trouble.code === "signed_out" && <a href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a>}</p>);
  const person = one && one.kind !== "company", ready = !person || !!(one.agreedOn && one.agreement), links = one ? socialLinks(one.links) : [];
  const who = (id: string | null, at: string | null) => id && at && <>{momentName(at, lang)}{" · "}{id === account ? t("أنت", "You") : t("شخص آخر من الفريق", "Somebody else of the team")}</>;
  const both = (text: Text | null) => text && <>{text.ar && <bdi lang="ar" className={css.line}>{text.ar}</bdi>}{text.en && <bdi lang="en" className={css.line}>{text.en}</bdi>}</>;
  const all = (list: Text[]) => list.length > 0 && <bdi>{list.map(word => [word.ar, word.en].filter(Boolean).join(" / ")).join(lang === "ar" ? "، " : ", ")}</bdi>;
  const facts: [string, React.ReactNode, boolean?][] = !one ? [] : [
    [t("النوع", "Kind"), kindWords[one.kind].one[lang]], [t("المدينة", "City"), both(one.city)], [t("يظهر أولًا", "Shown first"), one.featured ? t("نعم", "Yes") : t("لا", "No")],
    [t("النبذة القصيرة", "Short text"), both(one.summary), true], [t("التعريف", "About"), both(one.about), true], [t("كلمات تصفه", "Words that describe it"), all(one.tags), true], [t("اللغات", "Languages"), all(one.languages)],
    ...(person ? [[t("الجنس", "Gender"), one.gender && genders[one.gender][lang]], [t("سنوات الخبرة", "Experience"), one.experienceYears !== null && yearsWords(one.experienceYears, lang)],
      [t("يوم الموافقة", "Agreed on"), one.agreedOn && dayName(one.agreedOn, lang)], [t("مكان حفظ الموافقة", "Where the agreement is kept"), one.agreement && <bdi>{one.agreement}</bdi>]] as [string, React.ReactNode][] : []),
    [t("الحسابات", "Accounts"), links.length > 0 && links.map(({ key: network, name, href }) => <a key={network} className={css.link} href={href} target="_blank" rel="noopener noreferrer">{name}</a>), true],
    [t("أضافه", "Added"), who(one.enteredBy, one.enteredAt)], [t("آخر تعديل", "Last change"), who(one.changedBy, one.changedAt)], [t("آخر مراجعة", "Last check"), who(one.checkedBy, one.checkedAt)],
  ];
  return (
    <div className={frame.page}>
      <a className={frame.crumb} href={staffProvidersPage({ state: one?.state })}>{t("كل مقدمي الخدمات", "All service providers")}</a>
      <div className={frame.title}><h1>{one ? <Said text={one.name} lang={lang} /> : t("إضافة مقدم خدمة", "Add a service provider")}</h1>{one && <Badge lang={lang} state={one.state} />}</div>
      <div ref={notes} tabIndex={-1} className={frame.notes} role="status">{said && <div className={frame.note} data-kind="good"><p>{said}</p></div>}</div>
      {draft ? <Form lang={lang} draft={draft} change={setDraft} isNew={!one} listed={one?.state === "listed"} busy={busy === "save"} save={save} problem={problem("save")}
        cancel={() => { if (working.current) return; changed(); setTrouble(null); if (one) setDraft(null); else location.assign(staffProvidersPage()); }} /> : one && (
        <div className={frame.columns}>
          <div className={frame.stack}>
            <section className={frame.card} aria-label={t("البيانات", "Details")}>
              <header><h2>{t("البيانات", "Details")}</h2>{write && <button type="button" className={frame.open + " " + css.end} aria-disabled={!!busy || undefined} onClick={() => { if (working.current) return; changed(); setTrouble(null); setSaid(""); setDraft(draftOf(one)); }}>{t("تعديل", "Edit")}</button>}</header>
              <Facts list={facts.map(([name, value, wide]) => [name, value || t("غير مسجل", "Not recorded"), wide])} />
            </section>
            {one.kind === "model" && times && <Times lang={lang} id={one.id} account={account} write={write} {...times} />}
          </div>
          <section className={frame.card + " " + frame.decide} aria-label={t("الظهور للمتاجر", "Shown to the stores")}>
            <h2>{t("الظهور للمتاجر", "Shown to the stores")}</h2>
            {!check ? <p>{one.state === "listed" ? t("يراه كل متجر مفتوح.", "Every open store sees it.") : t("يُظهره شخص من الفريق لديه صلاحية المراجعة.", "Somebody of the team with the right to check shows it.")}</p>
              : one.state !== "listed" ? <>
                <p>{ready ? t("راجع البيانات أولًا. بعدها يراه كل متجر مفتوح.", "Check the details first. Then every open store sees it.") : providerWords("not_ready", lang)}</p>
                <button type="button" className={frame.main} disabled={!ready} aria-disabled={!!busy || undefined} onClick={() => void decide("list")}>{busy === "list" ? t("جارٍ الإظهار…", "Showing…") : t("إظهاره للمتاجر", "Show it to the stores")}</button>
              </> : asking ? (
                <div className={frame.field}>
                  <label htmlFor="take-off-reason">{t("السبب. يقرؤه فريق سوقك فقط.", "The reason. Only Souqak's team reads it.")}</label>
                  <textarea id="take-off-reason" dir="auto" maxLength={longestReason} value={reason} aria-invalid={wrong || undefined} aria-describedby={wrong ? "take-off-wrong" : undefined} onChange={event => { setReason(event.target.value); setWrong(false); }} />
                  {wrong && <p className={frame.error} id="take-off-wrong">{t("اكتب السبب.", "Write the reason.")}</p>}
                  <button type="button" className={frame.main + " " + frame.delete} aria-disabled={!!busy || undefined} onClick={() => void decide("take_off")}>{busy === "take_off" ? t("جارٍ الإخفاء…", "Taking off…") : t("نعم، أخفِه عن المتاجر", "Yes, take it off")}</button>
                  <button type="button" className={frame.second + " " + frame.quiet} aria-disabled={!!busy || undefined} onClick={() => { if (working.current) return; changed(); setAsking(false); setWrong(false); setTrouble(null); }}>{t("لا، أبقِه ظاهرًا", "No, keep it")}</button>
                </div>
              ) : <>
                <p>{t("يراه كل متجر مفتوح.", "Every open store sees it.")}</p>
                <button type="button" className={frame.second} onClick={() => { changed(); setAsking(true); setSaid(""); setTimeout(() => document.getElementById("take-off-reason")?.focus()); }}>{t("إخفاؤه عن المتاجر", "Take it off")}</button>
              </>}
            {problem("list")}{problem("take_off")}
          </section>
        </div>
      )}
    </div>
  );
}

function Form({ lang, draft, change, isNew, listed, busy, save, cancel, problem }: {
  lang: Locale; draft: ProviderDraft; change: (draft: ProviderDraft) => void; isNew: boolean; listed: boolean; busy: boolean;
  save: (kind: Kind, form: ReturnType<typeof providerForm>) => Promise<Answer<Provider> | null | undefined>; cancel: () => void; problem: React.ReactNode;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, [errors, setErrors] = useState<Record<string, string> | null>(null), form = useFirstWrong<HTMLFormElement>(errors);
  const set = (more: Partial<ProviderDraft>) => change({ ...draft, ...more }), person = draft.kind !== "company";
  /** The server names "name" when both languages are empty, and "name.ar" when one of them is wrong. */
  const bad = (field: string) => errors && Object.keys(errors).some(path => path === field || path.startsWith(field + ".")) ? providerFieldWords(field, lang) : null;
  const box = (name: { [K in keyof ProviderDraft]: ProviderDraft[K] extends string ? K : never }[keyof ProviderDraft], label: string, field: string, most: number, more: { help?: string; lines?: boolean; dir?: "ltr" | "auto"; type?: string; half?: boolean } = {}) => (
    <Field label={label} help={more.help} error={bad(field)} half={more.half ?? true}>{props => more.lines
      ? <textarea {...props} dir="auto" maxLength={most} value={draft[name]} readOnly={busy} onChange={event => set({ [name]: event.target.value })} />
      : <input {...props} type={more.type ?? "text"} dir={more.dir ?? "auto"} max={more.type === "date" ? today() : undefined} maxLength={most} autoComplete="off" value={draft[name]} readOnly={busy} onChange={event => set({ [name]: event.target.value })} />}</Field>
  );
  async function send() {
    const found = draftErrors(draft);
    if (Object.keys(found).length) return setErrors(found);
    setErrors(null);
    const answer = await save(draft.kind, providerForm(draft));
    if (answer && !answer.ok && Object.keys(answer.fields).length) setErrors(answer.fields);
  }
  return (
    <form ref={form} noValidate className={frame.card + " " + parts.form + " " + css.form} onSubmit={event => { event.preventDefault(); if (!busy) void send(); }}>
      {listed && <p className={css.hint}>{t("هذا ظاهر للمتاجر الآن. أي تعديل تحفظه يخفيه حتى يُراجع من جديد.", "The stores see this now. Any change you save takes it off until it is checked again.")}</p>}
      {isNew && <Field label={t("النوع", "Kind")} help={t("لا يمكن تغييره بعد الحفظ.", "It cannot be changed after saving.")}>{field => <Choice {...field} value={draft.kind} onChange={event => set({ kind: event.target.value as Kind })}>{kinds.map(kind => <option key={kind} value={kind}>{kindWords[kind].one[lang]}</option>)}</Choice>}</Field>}
      {box("nameAr", t("الاسم بالعربية", "Name in Arabic"), "name", 100)}{box("nameEn", t("الاسم بالإنجليزية", "Name in English"), "name", 100, { help: t("لغة واحدة تكفي في كل خانات هذا النموذج.", "One language is enough everywhere in this form.") })}
      {box("summaryAr", t("نبذة قصيرة بالعربية", "Short text in Arabic"), "summary", 200)}{box("summaryEn", t("نبذة قصيرة بالإنجليزية", "Short text in English"), "summary", 200)}
      {box("aboutAr", t("التعريف بالعربية (اختياري)", "About, in Arabic (optional)"), "about", 2000, { lines: true })}{box("aboutEn", t("التعريف بالإنجليزية (اختياري)", "About, in English (optional)"), "about", 2000, { lines: true })}
      {box("cityAr", t("المدينة بالعربية (اختياري)", "City in Arabic (optional)"), "city", 100)}{box("cityEn", t("المدينة بالإنجليزية (اختياري)", "City in English (optional)"), "city", 100)}
      <Words lang={lang} label={t("كلمات تصفه (اختياري)", "Words that describe it (optional)")} help={t("مثل: أزياء، عطور.", "Such as fashion, perfume.")} error={bad("tags")} list={draft.tags} typed={draft.tag} busy={busy} change={(tags, tag) => set({ tags, tag })} />
      <Words lang={lang} label={t("اللغات (اختياري)", "Languages (optional)")} help={t("اللغات التي يعمل بها.", "The languages used at work.")} error={bad("languages")} list={draft.languages} typed={draft.language} busy={busy} change={(languages, language) => set({ languages, language })} />
      {box("instagram", t("إنستغرام (اختياري)", "Instagram (optional)"), "links.instagram", 200, { dir: "ltr" })}{box("tiktok", t("تيك توك (اختياري)", "TikTok (optional)"), "links.tiktok", 200, { dir: "ltr" })}
      {box("youtube", t("يوتيوب (اختياري)", "YouTube (optional)"), "links.youtube", 200, { dir: "ltr" })}
      {person && <>
        <Field half label={t("الجنس (اختياري)", "Gender (optional)")}>{field => <Choice {...field} value={draft.gender} onChange={event => set({ gender: event.target.value as ProviderDraft["gender"] })}><option value="">{t("غير محدد", "Not given")}</option><option value="female">{genders.female[lang]}</option><option value="male">{genders.male[lang]}</option></Choice>}</Field>
        {box("years", t("سنوات الخبرة (اختياري)", "Years of experience (optional)"), "experienceYears", 3, { dir: "ltr" })}
        {box("agreedOn", t("يوم موافقة الشخص على الظهور", "Day the person agreed to be shown"), "agreedOn", 10, { type: "date", dir: "ltr", help: t("يمكن الحفظ بدونها، لكن لا يظهر الشخص للمتاجر قبل تسجيلها.", "You can save without it, but the stores do not see a person before it is recorded.") })}
        {box("agreement", t("مكان حفظ الموافقة", "Where the agreement is kept"), "agreement", 200, { help: t("مثل رقم الملف.", "Such as the number of a file.") })}
      </>}
      <label className={css.tick}><input type="checkbox" checked={draft.featured} disabled={busy} onChange={event => set({ featured: event.target.checked })} /><span>{t("يظهر أولًا في صفحة الخدمات", "Shown first on the services page")}</span></label>
      {problem}
      <div className={css.press}>
        <button type="submit" className={frame.main} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ", "Save")}</button>
        <button type="button" className={frame.second + " " + frame.quiet} aria-disabled={busy || undefined} onClick={cancel}>{t("إلغاء", "Cancel")}</button>
      </div>
    </form>
  );
}

/** Short texts that are added one by one. What still stands in the box is saved as well. */
function Words({ lang, label, help, error, list, typed, busy, change }: {
  lang: Locale; label: string; help: string; error: string | null; list: Text[]; typed: string; busy: boolean; change: (list: Text[], typed: string) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, chips = useRef<HTMLUListElement>(null), box = useRef<HTMLInputElement>(null);
  const add = (words = typed) => { if (words.trim()) change(addWords(list, words), ""); };
  function remove(at: number) {
    change(list.filter((_, n) => n !== at), typed);
    // The next one moves under the finger, so a double click must not remove it too.
    moved(chips.current);
    setTimeout(() => (chips.current?.querySelectorAll("button")[Math.min(at, list.length - 2)] ?? box.current)?.focus());
  }
  return (
    <div className={css.words}>
      <Field label={label} help={help} error={error}>{field => (
        <span className={css.add}><input {...field} ref={box} dir="auto" autoComplete="off" maxLength={mostWords} value={typed} readOnly={busy} onChange={event => /[،,]/.test(event.target.value) ? add(event.target.value) : change(list, event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && typed.trim() && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
          <button type="button" className={frame.second} disabled={!typed.trim()} onClick={() => { add(); box.current?.focus(); }}>{t("إضافة", "Add")}</button></span>)}</Field>
      {list.length > 0 && <ul ref={chips} className={css.chips} aria-label={t("أُضيف إلى: ", "Added to: ") + label}>{list.map((word, at) => (
        <li key={word.ar + "|" + word.en}><Said text={word} lang={lang} /><button type="button" aria-disabled={busy || undefined} aria-label={t("إزالة ", "Remove ") + (inWords(word, lang)?.text ?? "")} onClick={() => { if (!busy) remove(at); }}><X size={14} strokeWidth={1.5} aria-hidden="true" /></button></li>
      ))}</ul>}
    </div>
  );
}

/** The free times of a model in one month. A time that a store asked for stays until the request is answered. */
function Times({ lang, id, account, write, month, list }: { lang: Locale; id: string; account: string; write: boolean; month: string; list: StaffTime[] | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter(), working = useRef(false), rows = useRef<HTMLUListElement>(null);
  const [wanted, setWanted] = useState({ date: "", time: "", minutes: "60" }), [busy, setBusy] = useState(""), [said, setSaid] = useState(""), [trouble, setTrouble] = useState(""), [wrong, setWrong] = useState(false);
  const minutes = Number(wanted.minutes), right = /^\d{4}-\d\d-\d\d$/.test(wanted.date) && wanted.date >= today() && /^\d\d:\d\d$/.test(wanted.time) && Number.isInteger(minutes) && minutes >= 15 && minutes <= 720;
  async function run(at: string, send: () => Promise<Answer<unknown>>, done: string) {
    if (working.current) return false;
    working.current = true;
    setBusy(at); setSaid(""); setTrouble("");
    const answer = await send();
    working.current = false;
    setBusy("");
    if (!answer.ok) { setTrouble(answer.code); return false; }
    setSaid(done);
    return true;
  }
  async function add() {
    if (!right) return setWrong(true);
    const time = { date: wanted.date, time: wanted.time, minutes };
    if (!await run("add", () => addTime(account, id, time), t("أُضيف الموعد.", "The time is added."))) return;
    setWanted({ ...wanted, time: timeAfter(time) });
    if (wanted.date.slice(0, 7) === month) router.refresh(); else router.replace(staffProviderPage(id, wanted.date.slice(0, 7)));
  }
  async function remove(one: StaffTime) {
    if (!await run(one.id, () => removeTime(account, id, one), t("أُزيل الموعد.", "The time is taken off."))) return;
    moved(rows.current);
    router.refresh();
  }
  return (
    <section className={frame.card + " " + css.times} aria-label={t("المواعيد", "Times")}>
      <header><h2>{t("المواعيد", "Times")}</h2><nav className={css.months} aria-label={t("الشهر", "Month")}>
        {month > today().slice(0, 7) && <a className={frame.open} href={staffProviderPage(id, nextMonth(month, -1))}>{t("الشهر السابق", "Previous month")}</a>}
        <b>{monthName(month, lang)}</b><a className={frame.open} href={staffProviderPage(id, nextMonth(month, 1))}>{t("الشهر التالي", "Next month")}</a></nav></header>
      {!list ? <p className={css.trouble} role="alert">{t("تعذّر تحميل المواعيد. حدّث الصفحة.", "The times did not load. Reload the page.")}</p>
        : list.length ? <ul ref={rows} className={css.rows}>{list.map(one => (
          <li key={one.id}><div><b>{dayName(one.date, lang)}</b><p>{timeName(one.time, lang)}{" · "}{t(`${one.minutes} دقيقة`, `${one.minutes} minutes`)}</p></div>
            {one.held ? <span className={frame.badge} data-status={one.held === "confirmed" ? "approved" : undefined}>{one.held === "confirmed" ? t("محجوز", "Booked") : t("طلبه متجر", "A store asked for it")}</span>
              : write && <button type="button" className={frame.open} aria-disabled={!!busy || undefined} aria-label={t("إزالة موعد ", "Take off ") + dayName(one.date, lang) + " " + timeName(one.time, lang)} onClick={() => void remove(one)}>{busy === one.id ? t("جارٍ الإزالة…", "Taking off…") : t("إزالة", "Take off")}</button>}</li>
        ))}</ul> : <p>{t("لا توجد مواعيد قادمة في هذا الشهر.", "No times are to come in this month.")}</p>}
      <p className={css.said} role="status">{said}</p>
      {trouble && <p className={css.trouble} role="alert">{providerWords(trouble, lang)}</p>}
      {write && <form noValidate className={css.search} onSubmit={event => { event.preventDefault(); void add(); }}>
        <Field label={t("اليوم", "Day")}>{field => <input {...field} type="date" min={today()} value={wanted.date} aria-invalid={wrong && !(wanted.date >= today()) || undefined} onChange={event => { setWanted({ ...wanted, date: event.target.value }); setWrong(false); }} />}</Field>
        <Field label={t("يبدأ في", "Starts at")}>{field => <input {...field} type="time" value={wanted.time} aria-invalid={wrong && !wanted.time || undefined} onChange={event => { setWanted({ ...wanted, time: event.target.value }); setWrong(false); }} />}</Field>
        <Field label={t("المدة بالدقائق", "Length in minutes")}>{field => <input {...field} type="number" dir="ltr" min={15} max={720} step={5} value={wanted.minutes} aria-invalid={wrong && !(minutes >= 15 && minutes <= 720) || undefined} onChange={event => { setWanted({ ...wanted, minutes: event.target.value }); setWrong(false); }} />}</Field>
        <button className={frame.second} aria-disabled={!!busy || undefined}>{busy === "add" ? t("جارٍ الإضافة…", "Adding…") : t("إضافة الموعد", "Add the time")}</button>
        {wrong && <p className={frame.error + " " + css.all} role="alert">{t("اختر يومًا قادمًا ووقتًا، ومدة من 15 إلى 720 دقيقة.", "Choose a day that is still to come, a time, and a length from 15 to 720 minutes.")}</p>}
      </form>}
      <p className={css.zone}>{t("كل الأوقات بتوقيت الرياض.", "All times are in Riyadh.")}</p>
    </section>
  );
}

export function StaffProvidersNotice({ lang, kind }: { lang: Locale; kind: "denied" | "failed" | "missing" }) {
  return (
    <div className={frame.page}>
      <Head lang={lang} />
      <section className={frame.list} aria-label={staffProvidersTitle[lang]}>
        {kind === "denied" ? <Denied lang={lang} /> : kind === "failed" ? <Failed lang={lang} />
          : <Nothing icon="warning" title={lang === "ar" ? "لا يوجد مقدم خدمة بهذا العنوان." : "There is no service provider at this address."}><a className={frame.second} href={staffProvidersPage()}>{lang === "ar" ? "كل مقدمي الخدمات" : "All service providers"}</a></Nothing>}
      </section>
    </div>
  );
}
