"use client";
import { UserPlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { say } from "../../lib/staff-applications";
import { changePerson, findPerson, inWords, isAccountNumber, knowsNames, readFirst, rightGroups, rightText, rightWords, staffPlaces, whoIs, type PersonLine, type Refused, type TeamPerson } from "../../lib/staff-pages";
import { changed } from "./question";
import { When } from "./staff-applications";
import css from "./staff-applications.module.css";
import { Choice, Facts, Field, Problem, Said, Switch, useFirstWrong, useWork, Window, type Work } from "./staff-parts";
import own from "./staff-parts.module.css";
import look from "./staff-people.module.css";

const here = staffPlaces.people.href, giveRights = "staff.rights.manage";
type Member = TeamPerson & { history: PersonLine[] };
/** A name, an email or an account number, each in its own direction. */
const Who = ({ children }: { children: string }) => <bdi className={look.number}>{children}</bdi>;

/** Everybody who works for Souqak or did, with what they may do. `granted`: the rights of the person who looks. */
export function People({ lang, people, account, granted }: { lang: Locale; people: Member[]; account: string; granted: readonly string[] }) {
  const t = say(lang), work = useWork(), [adding, setAdding] = useState(false), byEmail = knowsNames(people);
  const place = (one: Member) => one.personId === account ? 0 : one.active ? 1 : 2;
  const members = [...people].sort((one, other) => place(one) - place(other));
  return (
    <>
      <Said work={work} />
      <section className={css.card + " " + own.gapAbove} aria-label={t("إضافة عضو", "Add a member")}>
        <div className={own.pair + " " + look.add}>
          <div><b>{t("إضافة عضو", "Add a member")}</b><p className={own.help}>{byEmail ? t("ابحث عن الحساب ببريده الإلكتروني، ثم امنحه الصلاحية الأولى.", "Find the account by its email, then give it the first right.")
            : t("لا تصل الأسماء والبريد الإلكتروني إلى هذه الصفحة بعد، لذلك يُعرف كل عضو برقم حسابه.", "Names and email addresses do not reach this page yet, so each member is known by their account number.")}</p></div>
          <button type="button" className={css.open} aria-disabled={work.blocked || undefined} onClick={() => { if (!work.blocked) { work.forget(); setAdding(true); } }}><UserPlus size={18} strokeWidth={1.5} aria-hidden="true" />{t("إضافة عضو", "Add a member")}</button>
        </div>
      </section>
      <section className={css.list} aria-label={inWords(staffPlaces.people.name, lang)}>
        <ul>{members.map(one => <Person key={one.personId} lang={lang} person={one} people={people} account={account} granted={granted} />)}</ul>
      </section>
      {adding && <AddMember lang={lang} people={people} account={account} granted={granted} work={work} byEmail={byEmail} closed={() => setAdding(false)} />}
    </>
  );
}

function Person({ lang, person, people, account, granted }: { lang: Locale; person: Member; people: Member[]; account: string; granted: readonly string[] }) {
  const t = say(lang), id = useId(), work = useWork(), { personId, active, permissions, history } = person, [first, second] = whoIs(person);
  const [open, setOpen] = useState(false), [asking, setAsking] = useState<string | null>(null);
  const mine = personId === account, holds = (right: string) => active && permissions.includes(right);
  const count = active ? permissions.filter(right => rightWords[right]).length : 0, all = Object.keys(rightWords).length;
  /** What the person who looks could take away, but not give back. */
  const forGood = active && permissions.some(right => !granted.includes(right));

  const change = (right: string) => {
    const name = rightText(right, lang), taking = holds(right);
    void work.work("right " + right, () => changePerson(account, person, taking ? "withdraw" : "give", right),
      () => taking ? t(`سُحبت صلاحية «${name}».`, `The right “${name}” was withdrawn.`) : t(`مُنحت صلاحية «${name}».`, `The right “${name}” was given.`), true);
  };
  /** Only what cannot be undone here, or what gives away the whole team, is asked first. */
  const press = (right: string) => {
    if (work.blocked) return;
    work.forget();
    if (holds(right) ? !granted.includes(right) : right === giveRights) setAsking(right);
    else change(right);
  };

  return (
    <li className={look.person}>
      <div className={look.head}>
        <div><b><Who>{first}</Who></b>{second && <p className={own.help}><Who>{second}</Who></p>}<p className={own.help}>{active ? t(`${count} من ${all} صلاحية`, `${count} of ${all} rights`) : t("كان عضوًا في الفريق", "Was a member of the team")}</p></div>
        <span className={look.badges}>
          {mine && <span className={css.badge + " " + own.small + " " + look.you}>{t("أنت", "You")}</span>}
          {active ? count ? <span className={css.badge + " " + own.small} data-status="approved">{t("نشط", "Active")}</span> : <span className={css.badge + " " + own.small} data-status="more">{t("بلا صلاحيات", "No rights")}</span>
            : <span className={css.badge + " " + own.small} data-status="refused">{t("أُنهيت صلاحياته", "Rights ended")}</span>}
        </span>
        <button type="button" className={css.open} aria-expanded={open} aria-controls={id} aria-label={t("الصلاحيات والسجل: ", "Rights and history: ") + first + (second ? t("، ", ", ") + second : "")} onClick={() => { changed(); setOpen(!open); }}>{open ? t("إغلاق", "Close") : t("الصلاحيات", "Rights")}</button>
      </div>
      <div id={id} hidden={!open} className={look.body}>
        {mine ? <p className={look.note}>{t("لا يمكنك تغيير صلاحياتك. يغيّرها عضو آخر يملك صلاحية إدارة الفريق.", "You cannot change your own rights. Another member who may manage the team has to.")}</p>
          : !active && <p className={look.note}>{t("إذا منحت هذا العضو صلاحية عاد إلى الفريق بها وحدها.", "If you give this person a right, they are back in the team with that right only.")}</p>}
        <Said work={work} />
        <Problem lang={lang} work={work} at="" here={here} />
        <div className={look.groups}>
          {rightGroups.map(({ name, rights }, group) => (
            <div role="group" aria-labelledby={id + "group" + group} key={name[1]}>
              <h2 id={id + "group" + group}>{inWords(name, lang)}</h2>
              <ul>
                {rights.map(right => {
                  const on = holds(right), first = readFirst(right), closed = !mine && !on && !granted.includes(right);
                  const hint = closed ? t("ليست لديك هذه الصلاحية، فلا يمكنك منحها.", "You do not have this right, so you cannot give it.")
                    : on && first && !holds(first) ? t(`لا تُفتح قائمتها دون «${rightText(first, lang)}».`, `Its list stays closed without “${rightText(first, lang)}”.`) : null;
                  const saving = work.busy === "right " + right;
                  return (
                    <li key={right}>
                      <span><span>{rightText(right, lang)}</span>{(saving || hint) && <span className={own.sub} id={id + right}>{saving ? t("جارٍ الحفظ…", "Saving…") : hint}</span>}</span>
                      <Switch on={on} label={rightText(right, lang)} describedBy={saving || hint ? id + right : undefined} disabled={mine || closed} busy={work.blocked} change={() => press(right)} />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {!mine && active && <button type="button" className={css.second + " " + css.bad + " " + look.end} aria-disabled={work.blocked || undefined} onClick={() => { if (!work.blocked) { work.forget(); setAsking("end"); } }}>{t("إنهاء كل الصلاحيات", "End all rights")}</button>}
        <h2>{t("السجل", "History")}</h2>
        {history.length ? <History lang={lang} lines={history} people={people} account={account} /> : <p className={own.help}>{t("لم يُسجَّل أي تغيير بعد.", "No change has been recorded yet.")}</p>}
      </div>

      {asking === "end" ? (
        <Window lang={lang} closed={() => setAsking(null)} title={t("إنهاء كل صلاحيات هذا العضو؟", "End all rights of this member?")}
          text={<><Who>{first}</Who>{t(": لن تُفتح صفحات الفريق لهذا الحساب بعد ذلك.", " can no longer open the team's pages after this.")}{forGood && " " + t("بعض صلاحياته ليست لديك، فلا يمكنك إعادتها بنفسك.", "You do not have some of these rights, so you cannot give those back yourself.")}</>}>
          {close => <>
            <button type="button" className={css.main + " " + css.delete} onClick={() => { close(); void work.work("end", () => changePerson(account, person, "end"), () => t("أُنهيت كل صلاحيات هذا العضو.", "All rights of this member have ended.")); }}>{t("نعم، أنهها", "Yes, end them")}</button>
            <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
          </>}
        </Window>
      ) : asking && (
        <Window lang={lang} closed={() => setAsking(null)} title={holds(asking) ? t(`سحب «${rightText(asking, lang)}»؟`, `Withdraw “${rightText(asking, lang)}”?`) : t("السماح بإدارة الفريق؟", "Allow managing the team?")}
          text={holds(asking) ? t("ليست لديك هذه الصلاحية، فلا يمكنك إعادتها بنفسك بعد سحبها.", "You do not have this right yourself, so you cannot give it back afterwards.")
            : t("يستطيع هذا العضو بعدها منح الصلاحيات وسحبها، ومنها صلاحياتك.", "This member can then give and withdraw rights, yours too.")}>
          {close => <>
            <button type="button" className={css.main + (holds(asking) ? " " + css.delete : "")} onClick={() => { close(); change(asking); }}>{holds(asking) ? t("نعم، اسحبها", "Yes, withdraw it") : t("نعم، اسمح", "Yes, allow it")}</button>
            <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
          </>}
        </Window>
      )}
    </li>
  );
}

function History({ lang, lines, people, account }: { lang: Locale; lines: PersonLine[]; people: Member[]; account: string }) {
  const t = say(lang), atFirst = 5, [all, setAll] = useState(false), shown = all ? lines : lines.slice(0, atFirst);
  const words: Record<string, string> = { give: t("مُنح صلاحية", "A right was given"), withdraw: t("سُحبت صلاحية", "A right was withdrawn"), end: t("أُنهيت كل الصلاحيات", "All rights ended"),
    look: t("عُثر على هذا الحساب ببريده الإلكتروني", "This account was found by its email") };
  const name = (personId: string) => whoIs(people.find(one => one.personId === personId) ?? { personId })[0];
  return (
    <>
      <ul className={css.history}>
        {shown.map((line, n) => <li key={lines.length - n}>{words[line.action] ?? line.action}
          {line.note && <q>{line.note.split(" ").map(right => rightText(right, lang)).join(lang === "ar" ? "، " : ", ")}</q>}
          <small>{line.actor === account ? t("أنت", "You") : <Who>{name(line.actor)}</Who>}{lang === "ar" ? "، " : ", "}<When at={line.at} lang={lang} /></small></li>)}
      </ul>
      {lines.length > atFirst && !all && <button type="button" className={css.open + " " + look.all} onClick={() => { changed(); setAll(true); }}>{t(`عرض السجل كاملًا (${lines.length})`, `Show the whole history (${lines.length})`)}</button>}
    </>
  );
}

type Wrong = { person?: string; right?: string };
/** Who it is, and the first right. `byEmail`: the account is found by its whole email, and whose it is stands here before a right can be given. Otherwise
 * its number is written, and the server says whether somebody has it. */
export function AddMember({ lang, people, account, granted, work, byEmail, closed }: {
  lang: Locale; people: Member[]; account: string; granted: readonly string[]; work: Work; byEmail: boolean; closed: () => void;
}) {
  const t = say(lang), [typed, setTyped] = useState(""), [right, setRight] = useState(""), [wrong, setWrong] = useState<Wrong | null>(null), form = useFirstWrong<HTMLFormElement>(wrong);
  const [found, setFound] = useState<TeamPerson | null>(null), [failed, setFailed] = useState<Refused | null>(null), [searching, setSearching] = useState(false), running = useRef(false);
  const nobody = byEmail ? t("لا يوجد حساب مؤكد بهذا البريد الإلكتروني.", "No confirmed account has this email.") : t("لا يوجد حساب بهذا الرقم.", "No account has this number.");
  const notNew = (personId: string) => personId === account ? t("هذا حسابك. لا يمكنك تغيير صلاحياتك.", "This is your own account. You cannot change your own rights.")
    : people.some(one => one.personId === personId) ? t("هذا الحساب في القائمة. افتح بطاقته لتغيير صلاحياته.", "This account is in the list already. Open its card to change its rights.") : null;
  // The next thing to do is above the button that was pressed.
  useEffect(() => { if (found) form.current?.querySelector("select")?.focus(); }, [found, form]);
  // A new list is here, so what was wrong with the old one is over.
  useEffect(() => setFailed(null), [people]);

  async function search() {
    const email = typed.trim();
    setFailed(null);
    if (!email) return setWrong({ person: t("اكتب البريد الإلكتروني.", "Write the email.") });
    setWrong(null);
    running.current = true;
    setSearching(true);
    const answer = await findPerson(account, email, people);
    running.current = false;
    setSearching(false);
    if (!answer.ok) return answer.trouble === "missing" ? setWrong({ person: nobody })
      : answer.fields.email ? setWrong({ person: t("اكتب البريد الإلكتروني كاملًا، مثل name@example.com.", "Write the whole email, like name@example.com.") }) : setFailed(answer);
    const problem = notNew(answer.value.personId);
    if (problem) return setWrong({ person: problem });
    // The same button gives the right now.
    changed();
    setFound(answer.value);
  }

  async function send(close: () => void) {
    if (work.blocked || running.current) return;
    if (byEmail && !found) return search();
    const { personId, version } = found ?? { personId: typed.trim(), version: "0" };
    const problem = !personId ? t("اكتب رقم الحساب.", "Write the account number.")
      : !isAccountNumber(personId) ? t("رقم الحساب حروف إنجليزية صغيرة وأرقام وشرطات فقط.", "An account number has only small English letters, digits and hyphens.") : notNew(personId);
    const mistakes: Wrong = { ...(problem && { person: problem }), ...(!right && { right: t("اختر الصلاحية الأولى.", "Choose the first right.") }) };
    if (Object.keys(mistakes).length) { work.forget(); return setWrong(mistakes); }
    setWrong(null);
    const saved = await work.work("add", async () => {
      const answer = await changePerson(account, { personId, version }, "give", right);
      if (!answer.ok && answer.trouble === "missing") setWrong({ person: nobody });
      return answer;
    }, () => t("أُضيف العضو، وهو الآن في القائمة.", "The member was added and is in the list now."));
    if (saved) close();
  }

  return (
    <Window lang={lang} form closed={closed} title={t("إضافة عضو", "Add a member")} text={t("يستطيع العضو فتح صفحات الفريق فور إضافته، ويمكنك منحه صلاحيات أخرى بعدها.", "The member can open the team's pages at once. You can give more rights afterwards.")}>
      {close => (
        <form ref={form} noValidate className={own.form} onSubmit={event => { event.preventDefault(); void send(close); }}>
          <Field label={byEmail ? t("البريد الإلكتروني", "Email") : t("رقم الحساب", "Account number")} error={wrong?.person} help={byEmail ? t("اكتبه كاملًا. يُسجَّل كل بحث.", "Write all of it. Every search is recorded.")
            : t("لا تعرض أي صفحة هذا الرقم بعد. يستطيع الفريق التقني قراءته.", "No page shows this number yet. The technical team can read it.")}>
            {field => <input {...field} type={byEmail ? "email" : "text"} dir="ltr" className={look.typed} value={typed} maxLength={byEmail ? 254 : 128} autoComplete="off" autoCapitalize="none" spellCheck={false} readOnly={searching || !!work.busy}
              onChange={event => { setTyped(event.target.value); setWrong(null); setFailed(null); work.forget(); if (found) { setFound(null); setRight(""); } }} />}
          </Field>
          {byEmail && <div role="status" className={found ? undefined : "spoken"}>{found && <Facts list={[[t("الاسم", "Name"), <Who key="v">{found.name || t("لم يُكتب", "Not written")}</Who>], [t("رقم الحساب", "Account number"), <Who key="v">{found.personId}</Who>]]} />}</div>}
          {(found || !byEmail) && <Field label={t("الصلاحية الأولى", "First right")} error={wrong?.right} help={t("تظهر هنا الصلاحيات التي لديك فقط، لأنك لا تستطيع منح غيرها.", "Only the rights you have yourself are listed, because you cannot give others.")}>
            {field => <Choice {...field} value={right} onChange={event => { setRight(event.target.value); setWrong(null); }}>
              <option value="">{t("اختر", "Choose")}</option>
              {rightGroups.map(({ name, rights }) => [name, rights.filter(one => granted.includes(one))] as const).filter(([, rights]) => rights.length).map(([name, rights]) =>
                <optgroup key={name[1]} label={inWords(name, lang)}>{rights.map(one => <option key={one} value={one}>{rightText(one, lang)}</option>)}</optgroup>)}
            </Choice>}
          </Field>}
          {right === giveRights && <p className={look.note}>{t("يستطيع هذا العضو منح الصلاحيات وسحبها، ومنها صلاحياتك.", "This member can give and withdraw rights, yours too.")}</p>}
          {!wrong && <Problem lang={lang} work={failed ? { ...work, refused: { at: "add", answer: failed } } : work} at="add" here={here} />}
          <button type="submit" className={css.main} aria-disabled={work.blocked || searching || undefined}>{work.busy ? t("جارٍ الإضافة…", "Adding…") : searching ? t("جارٍ البحث…", "Searching…")
            : byEmail && !found ? t("البحث عن الحساب", "Find the account") : t("إضافة العضو", "Add the member")}</button>
        </form>
      )}
    </Window>
  );
}
