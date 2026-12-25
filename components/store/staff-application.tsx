"use client";
import { ArrowRight, Check, CircleCheck, Clock, FileText, MapPin, SquarePen, Store, UserRound, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Locale } from "../../lib/catalog";
import {
  activitiesText, buildingWords, countryWords, decide, documentCount, filesReadable, kindWords, mostWords, openDocument, phoneText,
  say, size, statusWords, word, type Action, type HistoryLine, type OpenTrouble, type SentDocument, type StaffApplication, type Trouble,
} from "../../lib/staff-applications";
import { changed, openQuestion } from "./question";
import { signInAddress, When } from "./staff-applications";
import css from "./staff-applications.module.css";

const icon = { size: 22, strokeWidth: 1.5, "aria-hidden": true } as const;
const shownAtFirst = 8;

/** One application: what was sent, its documents, the decision and the history. */
export function ApplicationReview({ lang, application, history, account, mayDecide }: {
  lang: Locale; application: StaffApplication; history: HistoryLine[]; account: string; mayDecide: boolean;
}) {
  const t = say(lang), router = useRouter();
  // What this page did itself, until the server's own answer arrives. Loading the page again would leave one more line.
  const [made, setMade] = useState<{ from: StaffApplication; status: StaffApplication["status"]; revision: string; reason: string | null } | null>(null);
  const [lines, setLines] = useState<{ from: StaffApplication; list: HistoryLine[] }>({ from: application, list: [] });
  const now = made?.from === application ? { ...application, ...made } : application;
  const past = [...(lines.from === application ? lines.list : []), ...history];
  const addLine = (line: HistoryLine) => setLines(before => ({ from: application, list: [line, ...(before.from === application ? before.list : [])] }));

  const [step, setStep] = useState<"choose" | "ask" | "refuse">("choose");
  const [words, setWords] = useState(""), [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null), [trouble, setTrouble] = useState<Trouble | null>(null);
  const [refreshing, refresh] = useTransition();
  const running = useRef(false), question = useRef<HTMLDialogElement>(null), note = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null), choices = useRef<HTMLDivElement>(null);
  const { person, store, address, activities, documents } = now.steps;
  const stale = trouble === "changed";
  // Notices are saved, but no page shows them yet. Only a vendor has a page that shows the decision.
  const told = now.kind === "vendor" ? t("يظهر القرار لصاحب الطلب في الصفحة الرئيسية للوحته.", "The applicant sees the decision on the Home page of their dashboard.")
    : t("لا توجد بعد صفحة تعرض القرار لصاحب الطلب.", "There is no page yet that shows the applicant the decision.");

  // A newer version of the application is here. What was typed stays.
  useEffect(() => setTrouble(null), [application]);
  useEffect(() => { if (step !== "choose") field.current?.focus(); }, [step]);

  function go(to: typeof step) {
    const back = step;
    // The buttons mean something else now.
    changed();
    setStep(to);
    setTrouble(null);
    setEmpty(false);
    if (to === "choose") requestAnimationFrame(() => choices.current?.querySelector<HTMLElement>(`[data-step="${back}"]`)?.focus());
  }

  async function send(action: Action) {
    if (running.current) return;
    const reason = action === "approve" ? "" : words.trim();
    if (action !== "approve" && !reason) {
      setEmpty(true);
      return field.current?.focus();
    }
    running.current = true;
    setBusy(action);
    setTrouble(null);
    const answer = await decide(now.id, now.revision, action, reason, account);
    running.current = false;
    setBusy(null);
    if (!answer.ok) return setTrouble(answer.trouble);
    changed();
    setMade({ from: application, status: answer.status, revision: answer.revision, reason: reason || null });
    addLine({ actor: account, action, note: reason || null, at: answer.at });
    setStep("choose");
    setWords("");
    requestAnimationFrame(() => { note.current?.focus(); note.current?.scrollIntoView({ block: "nearest" }); });
  }

  const choice = (action: "ask" | "refuse", words: string) =>
    <button type="button" data-step={action} className={css.second + (action === "refuse" ? " " + css.bad : "")} disabled={!mayDecide || trouble === "own"} aria-disabled={!!busy || undefined} onClick={() => { if (!busy) go(action); }}>{words}</button>;
  const again = <button type="button" className={css.second} aria-disabled={refreshing || undefined} onClick={() => { if (!refreshing) refresh(() => router.refresh()); }}>
    {refreshing ? t("جارٍ التحديث…", "Refreshing…") : t("تحديث الطلب", "Refresh the application")}</button>;

  return (
    <div className={css.page}>
      <a className={css.crumb} href="/staff/applications"><ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />{t("طلبات المتاجر", "Store applications")}</a>
      <div className={css.head}>
        <div className={css.title}><h1><bdi>{store.name}</bdi></h1><span className={css.badge} data-status={now.status}>{word(statusWords[now.status], lang)}</span></div>
        <p>{t("أُرسل في ", "Sent on ")}<When at={now.sentAt} lang={lang} /></p>
      </div>

      <div ref={note} tabIndex={-1} className={css.notes} role="status">
        {stale ? <Note icon={<Clock {...icon} />} title={t("تغيّر هذا الطلب قبل أن ترسل قرارك", "This application changed before you sent your decision")}>{t("لم يُحفظ قرارك. حدّث الطلب لترى آخر حالة.", "Your decision was not saved. Refresh the application to see how it stands.")}</Note>
          : now.status === "approved" ? <Note kind="good" icon={<Check {...icon} />} title={t("قُبل الطلب وأُنشئ المتجر", "The application was accepted and the store was created")}>{told}</Note>
          : now.status === "more" ? <Note icon={<SquarePen {...icon} />} title={t("التصحيح المطلوب", "The correction that was asked for")}><bdi>{now.reason}</bdi></Note>
          : now.status === "refused" && <Note kind="bad" icon={<X {...icon} />} title={t("رُفض الطلب", "The application was refused")}>{t("السبب: ", "Reason: ")}<bdi>{now.reason}</bdi></Note>}
      </div>

      <div className={css.columns}>
        <div className={css.stack}>
          <Card icon={<Store {...icon} />} title={t("المتجر", "Store")}>
            <Facts list={[
              [t("اسم المتجر", "Store name"), <bdi key="v">{store.name}</bdi>], [t("نوع الحساب", "Account type"), word(kindWords[now.kind], lang)],
              [t("رابط المتجر", "Store link"), <bdi dir="ltr" key="v">{store.link}</bdi>], [t("النشاط", "Activity"), activitiesText(activities, lang)],
              [t("الشعار", "Logo"), store.logoId ? t("مرفوع", "Uploaded") : t("لم يُرفع", "Not uploaded")], [t("صورة الغلاف", "Cover picture"), store.coverId ? t("مرفوعة", "Uploaded") : t("لم تُرفع", "Not uploaded")],
              [t("الوصف", "Description"), <bdi key="v">{store.description}</bdi>, true],
            ]} />
          </Card>
          <Documents lang={lang} id={now.id} documents={documents} account={account} readable={filesReadable(now.status)} approved={now.status === "approved"} mayDecide={mayDecide}
            seen={(file, at) => addLine({ actor: account, action: "look", note: file, at })} />
          <Card icon={<UserRound {...icon} />} title={t("صاحب الطلب", "Applicant")}>
            <Facts list={[[t("الاسم الكامل", "Full name"), <bdi key="v">{person.fullName}</bdi>], [t("رقم الجوال", "Mobile number"), <bdi dir="ltr" key="v">{phoneText(person.phone)}</bdi>],
              [t("لغة التواصل", "Language"), person.language === "ar" ? t("العربية", "Arabic") : t("الإنجليزية", "English")]]} />
          </Card>
          <Card icon={<MapPin {...icon} />} title={t("العنوان", "Address")}>
            <Facts list={[[t("الدولة", "Country"), word(countryWords[address.country], lang, address.country)], [t("المدينة", "City"), <bdi key="v">{address.city}</bdi>],
              ...(address.postalCode ? [[t("الرمز البريدي", "Postal code"), <bdi key="v">{address.postalCode}</bdi>] as Fact] : []),
              [t("نوع المبنى", "Building type"), word(buildingWords[address.buildingType], lang, address.buildingType)],
              ...(address.buildingNumber ? [[t("رقم المبنى", "Building number"), <bdi key="v">{address.buildingNumber}</bdi>] as Fact] : []),
              [t("العنوان الكامل", "Full address"), <bdi key="v">{address.fullAddress}</bdi>, true]]} />
          </Card>
        </div>

        <div className={css.stack}>
          {(now.status === "submitted" || now.status === "more") && (
            <Card icon={<CircleCheck {...icon} />} title={t("القرار", "Decision")}>
              <div className={css.decide} ref={choices}>
                {step === "choose" ? <>
                  {now.status === "submitted" && <>
                    <button type="button" className={css.main} disabled={!mayDecide || trouble === "own" || stale} aria-disabled={!!busy || undefined} onClick={() => { if (!busy) openQuestion(question.current!); }}>
                      {busy === "approve" ? t("جارٍ إنشاء المتجر…", "Creating the store…") : t("قبول وإنشاء المتجر", "Accept and create the store")}</button>
                    {!stale && choice("ask", t("طلب تصحيح", "Ask for a correction"))}
                  </>}
                  {!stale && choice("refuse", t("رفض الطلب", "Refuse the application"))}
                  {stale ? <><p>{t("حدّث الطلب أولًا.", "Refresh the application first.")}</p>{again}</>
                    : trouble ? <Problem lang={lang} trouble={trouble} id={now.id} />
                    : !mayDecide ? <p>{t("يمكنك قراءة الطلب فقط. القرار يحتاج صلاحية المراجعة.", "You can only read this application. Deciding needs the right to review.")}</p>
                    : now.status === "more" ? <p>{t("ننتظر رد صاحب الطلب. يمكنك رفض الطلب إن لم يرد. القبول متاح بعد أن يرسله من جديد.", "We are waiting for the applicant. You can refuse if no answer comes. Accepting is possible after it is sent again.")}</p>
                    : <p>{t("القبول ينشئ المتجر فورًا. ", "Accepting creates the store at once. ")}{told}</p>}
                </> : <>
                  <div className={css.field}>
                    <label htmlFor="reason">{step === "ask" ? t("ما الذي يجب تصحيحه؟", "What has to be corrected?") : t("سبب الرفض", "Reason for the refusal")}</label>
                    <textarea id="reason" ref={field} dir="auto" value={words} maxLength={mostWords} readOnly={!!busy} aria-invalid={empty || trouble === "reason" || undefined} aria-describedby={empty ? "reason-error reason-help" : "reason-help"}
                      placeholder={step === "ask" ? t("اكتب بوضوح ما الذي يحتاجه الطلب", "Say clearly what the application needs") : t("اكتب سبب الرفض بوضوح", "Say clearly why it is refused")}
                      onChange={event => { setWords(event.target.value); setEmpty(false); if (trouble === "reason") setTrouble(null); }} />
                    {empty && <p id="reason-error" className={css.error} role="alert">{step === "ask" ? t("اكتب ما يجب تصحيحه قبل الإرسال.", "Say what has to be corrected before you send it.") : t("اكتب السبب قبل رفض الطلب.", "Write the reason before you refuse.")}</p>}
                    <p id="reason-help">{stale ? t("بقي النص المكتوب كما هو.", "What you wrote is still here.") : <>{now.kind === "vendor" ? t("يقرأ صاحب الطلب هذا النص كما هو. حتى ", "The applicant reads exactly this text. Up to ") : told + t(" حتى ", " Up to ")}<bdi>{mostWords}</bdi>{t(" حرف.", " characters.")}</>}</p>
                  </div>
                  <button type="button" className={css.main + (step === "refuse" ? " " + css.delete : "")} disabled={stale || trouble === "own"} aria-disabled={!!busy || undefined} onClick={() => send(step)}>
                    {busy ? t("جارٍ الإرسال…", "Sending…") : step === "ask" ? t("إرسال طلب التصحيح", "Send the request") : t("رفض الطلب", "Refuse the application")}</button>
                  {stale ? <><p>{t("حدّث الطلب أولًا.", "Refresh the application first.")}</p>{again}</> : <>
                    {trouble && <Problem lang={lang} trouble={trouble} id={now.id} />}
                    <button type="button" className={css.second + " " + css.quiet} disabled={!!busy} onClick={() => go("choose")}>{t("رجوع", "Back")}</button>
                  </>}
                </>}
              </div>
            </Card>
          )}
          <History lang={lang} lines={past} account={account} documents={documents} />
        </div>
      </div>

      <dialog ref={question} className={css.question} aria-labelledby="question-title" aria-describedby="question-text">
        <h2 id="question-title">{t(`إنشاء «${store.name}» الآن؟`, `Create “${store.name}” now?`)}</h2>
        <p id="question-text">{t("يصبح صاحب الطلب مالك المتجر، ولا يمكن التراجع عن القبول من هنا.", "The applicant becomes the owner of the store. Accepting cannot be undone here.")}</p>
        <button type="button" className={css.main} onClick={() => { question.current!.close(); void send("approve"); }}>{t("نعم، أنشئ المتجر", "Yes, create the store")}</button>
        <button type="button" className={css.second + " " + css.quiet} data-safe onClick={() => question.current!.close()}>{t("رجوع", "Back")}</button>
      </dialog>
    </div>
  );
}

function Note({ kind = "", icon, title, children }: { kind?: "" | "good" | "bad"; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return <div className={css.note} data-kind={kind || undefined}>{icon}<div><b>{title}</b><p>{children}</p></div></div>;
}
function Card({ icon, title, text, children }: { icon: React.ReactNode; title: string; text?: string; children: React.ReactNode }) {
  return <section className={css.card}><header><span className={css.round}>{icon}</span><div><h2>{title}</h2>{text && <p>{text}</p>}</div></header>{children}</section>;
}
type Fact = [name: string, value: React.ReactNode, wide?: boolean];
const Facts = ({ list }: { list: Fact[] }) => <dl className={css.facts}>{list.map(([name, value, wide]) => <div key={name} data-wide={wide || undefined}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

/** Why a decision was not saved, and what helps. */
function Problem({ lang, trouble, id }: { lang: Locale; trouble: Trouble; id: string }) {
  const t = say(lang);
  const text: Record<Trouble, string> = {
    changed: "",
    own: t("هذا طلبك أنت. يقرّر فيه عضو آخر من الفريق.", "This is your own application. Another member of the team has to decide."),
    taken: t("أخذ متجر آخر هذا الرابط بعد إرسال الطلب. اطلب من صاحب الطلب رابطًا آخر.", "Another store took this link after the application was sent. Ask the applicant for another link."),
    files: t("مستند مطلوب ناقص أو لم يعد صالحًا. اطلب تصحيحًا.", "A required document is missing or no longer usable. Ask for a correction."),
    reason: t("لا يمكن حفظ هذا النص. احذف الرموز غير المعتادة وتأكد من طوله.", "This text cannot be saved. Take out unusual signs and check its length."),
    denied: t("لم يُحفظ القرار. لم تعد لديك صلاحية المراجعة.", "The decision was not saved. You no longer have the right to review."),
    signed_out: t("لم يُحفظ القرار. انتهت جلستك.", "The decision was not saved. Your session has ended."),
    other_account: t("لم يُحفظ القرار. سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "The decision was not saved. Another account is signed in on this browser now."),
    missing: t("لم يعد هذا الطلب موجودًا.", "This application is no longer there."),
    unconfirmed: t("لا نعرف إن حُفظ القرار. أرسله مرة أخرى، ولن يُحفظ مرتين.", "We do not know whether the decision was saved. Send it again: it is never saved twice."),
    unavailable: t("لم يُحفظ القرار. حاول مرة أخرى بعد قليل.", "The decision was not saved. Try again in a moment."),
  };
  return <div className={css.problem} role="alert"><p className={css.error}>{text[trouble]}</p>
    {trouble === "signed_out" && <a href={signInAddress("/staff/applications/" + id)}>{t("تسجيل الدخول", "Sign in")}</a>}
    {trouble === "other_account" && <a href="">{t("حمّل الصفحة من جديد", "Load the page again")}</a>}</div>;
}

function Documents({ lang, id, documents, account, readable, approved, mayDecide, seen }: {
  lang: Locale; id: string; documents: SentDocument[] | number | undefined; account: string; readable: boolean; approved: boolean; mayDecide: boolean;
  seen: (file: string, at: string) => void;
}) {
  const t = say(lang), running = useRef(false);
  const [busy, setBusy] = useState(""), [answer, setAnswer] = useState<{ file: string; trouble: OpenTrouble | null } | null>(null);
  const title = t("المستندات", "Documents"), sheet = <FileText {...icon} />;
  if (!Array.isArray(documents)) return (
    <Card icon={sheet} title={title}><p>{documentCount(documents ?? 0, lang)}{!!documents && !mayDecide && " " + t("يفتحها فقط من يملك صلاحية القرار.", "Only somebody who may decide can open them.")}</p></Card>
  );
  if (!documents.length) return <Card icon={sheet} title={title}><p>{documentCount(0, lang)}</p></Card>;

  async function open({ id: file, name }: SentDocument) {
    if (running.current) return;
    running.current = true;
    setBusy(file);
    setAnswer(null);
    const found = await openDocument(id, file, account);
    running.current = false;
    setBusy("");
    if (found.recordedAt) seen(file, found.recordedAt);
    if ("trouble" in found) return setAnswer({ file, trouble: found.trouble });
    // A PDF can hold programs, so it is saved and never runs inside our own address.
    const address = URL.createObjectURL(found.content), link = document.createElement("a");
    link.href = address;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
    setAnswer({ file, trouble: null });
  }
  const words: Record<OpenTrouble, string> = {
    waiting: t("لم ينتهِ فحص الفيروسات لهذا الملف بعد. حاول بعد قليل.", "This file is still being checked for viruses. Try again in a moment."),
    refused: t("رفض فحص الفيروسات هذا الملف، ولا يمكن فتحه. اطلب نسخة أخرى.", "The virus check refused this file, so it cannot be opened. Ask for another copy."),
    closed: t("فتح الملفات غير متاح هنا بعد.", "Opening files is not available here yet."),
    gone: t("لم يعد هذا الملف متاحًا. حدّث الصفحة.", "This file is no longer available. Load the page again."),
    denied: t("لم تعد لديك هذه الصلاحية.", "You no longer have this right."),
    signed_out: t("انتهت جلستك. سجّل الدخول من جديد.", "Your session has ended. Sign in again."),
    other_account: t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح.", "Another account is signed in on this browser now."),
    failed: t("تعذّر فتح الملف. حاول مرة أخرى.", "The file did not open. Try again."),
  };
  return (
    <Card icon={sheet} title={title} text={readable ? t("كل فتح لمستند يُسجَّل في سجل الطلب", "Each time a document is opened, the history says so")
      : approved ? t("انتقلت إلى المتجر عند القبول، فلا تُفتح من هنا", "They moved to the store when it was accepted and do not open here") : t("تُفتح بعد أن يرسل صاحب الطلب التصحيح", "They open after the applicant sends the correction")}>
      <ul className={css.documents}>
        {documents.map(one => (
          <li key={one.id}>
            <span className={css.sheet}><FileText size={20} strokeWidth={1.5} aria-hidden="true" /></span>
            <b><bdi>{one.name}</bdi><small><bdi>{size(one.bytes)}</bdi></small>
              {answer?.file === one.id && <span role={answer.trouble ? "alert" : "status"} className={answer.trouble ? css.error : css.saved}>{answer.trouble ? words[answer.trouble] : t("حُفظ الملف على جهازك.", "The file was saved on your device.")}</span>}</b>
            {readable && <button type="button" className={css.open} aria-disabled={!!busy || undefined} aria-label={t("فتح ", "Open ") + one.name} onClick={() => open(one)}>{busy === one.id ? t("لحظة…", "Wait…") : t("فتح", "Open")}</button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function History({ lang, lines, account, documents }: { lang: Locale; lines: HistoryLine[]; account: string; documents: SentDocument[] | number | undefined }) {
  const t = say(lang), [all, setAll] = useState(false);
  const names = new Map(Array.isArray(documents) ? documents.map(({ id, name }) => [id, name]) : []);
  const words = ({ action, note }: HistoryLine) => ({
    start: t("بدأ صاحب الطلب التسجيل", "The applicant started registering"), send: t("أُرسل الطلب", "The application was sent"),
    look: note ? t("فُتح مستند", "A document was opened") : t("فُتح الطلب", "The application was opened"),
    ask: t("طُلب تصحيح", "A correction was asked for"), approve: t("قُبل الطلب", "The application was accepted"), refuse: t("رُفض الطلب", "The application was refused"),
  } as Record<string, string>)[action];
  // What the applicant saved in between is of no use here.
  const known = lines.filter(line => words(line)), shown = all ? known : known.slice(0, shownAtFirst);
  return (
    <Card icon={<Clock {...icon} />} title={t("سجل الطلب", "History")}>
      <ul className={css.history}>
        {shown.map((line, n) => {
          const team = ["look", "ask", "approve", "refuse"].includes(line.action), more = line.action === "look" ? line.note && names.get(line.note) : line.note;
          return <li key={known.length - n}>{words(line)}{more && line.action !== "start" && <q><bdi>{more}</bdi></q>}
            <small>{team && (line.actor === account ? t("أنت، ", "You, ") : t("عضو آخر من الفريق، ", "Another member of the team, "))}<When at={line.at} lang={lang} /></small></li>;
        })}
      </ul>
      {known.length > shownAtFirst && <button type="button" className={css.open} aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("عرض الأحدث فقط", "Show only the newest") : t("عرض السجل كاملًا", "Show the whole history")}</button>}
    </Card>
  );
}
