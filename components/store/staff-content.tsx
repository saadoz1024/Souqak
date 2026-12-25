"use client";
import { CreditCard, ImageIcon, Info, MessageCircle, Package, Plus, ShieldCheck, Store, Tag, Truck, Undo, User, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { categories } from "../../lib/labels";
import { say } from "../../lib/staff-applications";
import { addContent, contactWrong, contentAddress, contentParts, contentPartWords, editContent, fieldTrouble, formOf, isContact, pictureAddress, pictureMisfit, readPictureBox, sameForm, slotsOf, slotWords, stepContent,
  targetWords, topicIcons, uploadPicture, visible, visibleWords, type ContentForm, type ContentLine, type ContentPart, type ContentRow, type ContentStep, type FormKey, type PictureBox } from "../../lib/staff-content";
import { inWords, nameIn, otherName, troubleText, type Answer, type Pair, type Trouble } from "../../lib/staff-pages";
import { categoryName } from "../../lib/vendor-products";
import { changed } from "./question";
import { When } from "./staff-applications";
import css from "./staff-applications.module.css";
import { Choice, Field, Nothing, Problem, Said, Tabs, useFirstWrong, useWork, Window, type Work } from "./staff-parts";
import own from "./staff-parts.module.css";
import look from "./staff-content.module.css";

const pictures: Record<string, LucideIcon> = { package: Package, truck: Truck, "credit-card": CreditCard, undo: Undo, user: User, store: Store, tag: Tag, "shield-check": ShieldCheck, "message-circle": MessageCircle, info: Info };
/** `base`: the version the words began with. `key`: this one form, however often it is sent. */
type Draft = { form: ContentForm; key: string; base: string };
/** In place of the number of a row that does not exist yet. */
const fresh = "";
const adding: Record<ContentPart, Pair> = {
  home: ["إضافة إلى الصفحة الرئيسية", "Add to the home page"], topics: ["إضافة موضوع", "Add a topic"], articles: ["إضافة مقال", "Add an article"], contacts: ["إضافة طريقة تواصل", "Add a way to reach us"],
};
const looks = { hidden: "more", later: undefined, over: "refused", shown: "approved" } as const;

export const ContentTabs = ({ lang, part }: { lang: Locale; part: ContentPart }) =>
  <Tabs label={say(lang)("أقسام المحتوى", "Parts of the content")} tabs={contentParts.map(one => ({ href: contentAddress(one), words: inWords(contentPartWords[one], lang), now: one === part }))} />;

/** `rows` and `history` are those of the whole kind: the home page and the contact lines are one kind on the server. */
export function ContentList({ lang, part, rows: all, topics, history, account, now }: { lang: Locale; part: ContentPart; rows: ContentRow[]; topics: ContentRow[]; history: ContentLine[]; account: string; now: string }) {
  const t = say(lang), work = useWork(), here = contentAddress(part);
  const belongs = ({ slot }: ContentRow) => part === "topics" || part === "articles" || isContact(slot) === (part === "contacts"), rows = all.filter(belongs);
  /** What was typed stays while its window is closed, for each row on its own. */
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}), [opened, setOpened] = useState<string | null>(null), [deleting, setDeleting] = useState<ContentRow | null>(null);
  const rowOf = (id: string) => rows.find(one => one.id === id) ?? null, row = opened ? rowOf(opened) : null;
  const unsaved = (id: string) => !!drafts[id] && !sameForm(drafts[id].form, formOf(part, rowOf(id)));
  const begin = (id: string): Draft => ({ form: formOf(part, rowOf(id)), key: crypto.randomUUID(), base: rowOf(id)?.revision ?? "0" });
  const forget = (id: string) => setDrafts(({ [id]: _, ...rest }) => rest);

  function open(id: string) {
    if (work.blocked) return;
    work.forget();
    if (!unsaved(id)) setDrafts(before => ({ ...before, [id]: begin(id) }));
    setOpened(id);
  }
  function step(row: ContentRow, action: ContentStep) {
    if (work.blocked) return;
    const name = nameIn({ nameAr: row.titleAr, nameEn: row.titleEn }, lang);
    void work.work("step " + row.id, () => stepContent(account, part, row, action), () => action === "publish" ? t(`نُشر «${name}».`, `“${name}” is published.`) : action === "delete" ? t(`حُذف «${name}».`, `“${name}” was deleted.`)
      : part === "topics" ? t(`أُخفي «${name}» ومقالاته.`, `“${name}” and its articles are hidden now.`) : t(`أُخفي «${name}».`, `“${name}” is hidden now.`), action !== "delete");
  }

  const groups: { name: string | null; rows: ContentRow[] }[] = part === "topics" ? [] : part === "articles" ? topics.map(topic => ({ name: nameIn({ nameAr: topic.titleAr, nameEn: topic.titleEn }, lang), rows: rows.filter(({ topicId }) => topicId === topic.id) }))
    : slotsOf(part).map(slot => ({ name: inWords(slotWords[slot]!, lang), rows: rows.filter(one => one.slot === slot) }));
  const rest = rows.filter(one => !groups.some(group => group.rows.includes(one)));
  const nothing: Record<ContentPart, [string, string]> = {
    home: [t("لا يوجد محتوى للصفحة الرئيسية بعد", "There is no content for the home page yet"), t("أضف صورة أو عرضًا أو قائمة منتجات. يبقى مخفيًا حتى تنشره.", "Add a picture, an offer or a list of products. It stays hidden until you publish it.")],
    topics: [t("لا توجد مواضيع مساعدة بعد", "There are no help topics yet"), t("كل موضوع يجمع مقالات، مثل التوصيل أو الإرجاع.", "A topic holds articles, for example delivery or returns.")],
    articles: [t("لا توجد مقالات بعد", "There are no articles yet"), topics.length ? t("كل مقال يجيب عن سؤال واحد.", "Each article answers one question.") : t("ينتمي كل مقال إلى موضوع، فأضف موضوعًا أولًا.", "Each article belongs to a topic, so add a topic first.")],
    contacts: [t("لا توجد طريقة تواصل بعد", "There is no way to reach Souqak yet"), t("أضف بريدًا أو رقم هاتف مع ساعات العمل.", "Add an email address or a phone number with its hours.")],
  };
  const may = part !== "articles" || topics.length > 0;
  const add = may ? <button type="button" className={css.open + " " + look.add} aria-disabled={work.blocked || undefined} onClick={() => open(fresh)}><Plus size={18} strokeWidth={1.5} aria-hidden="true" />{inWords(adding[part], lang)}</button>
    : <a className={css.open} href={contentAddress("topics")}>{inWords(contentPartWords.topics, lang)}</a>;
  const entries = (some: ContentRow[]) => <ul>{some.map(one => <Entry key={one.id} lang={lang} part={part} row={one} topic={topics.find(({ id }) => id === one.topicId)} now={now} blocked={work.blocked} busy={work.busy === "step " + one.id} unsaved={unsaved(one.id)}
    edit={() => open(one.id)} step={action => action === "delete" ? !work.blocked && (work.forget(), setDeleting(one)) : step(one, action)}><Problem lang={lang} work={work} at={"step " + one.id} here={here} /></Entry>)}</ul>;

  return (
    <>
      <div className={look.said}><Said work={work} /></div>
      {rows.length > 0 && <div className={own.pair + " " + look.bar}><p className={own.help}>{unsaved(fresh) ? t("بدأت إضافة ولم تحفظها بعد.", "You began to add something and have not saved it yet.") : t("ما تضيفه يبقى مخفيًا حتى تنشره. ما تعدّله وهو منشور يراه الزوار فورًا.", "What you add stays hidden until you publish it. What you change while it is published is seen at once.")}</p>{add}</div>}
      {!rows.length && <Nothing title={nothing[part][0]} text={nothing[part][1]}>{add}</Nothing>}
      {groups.filter(group => group.rows.length).map(group => <section key={group.name} className={look.group} aria-label={group.name!}><h2><bdi>{group.name}</bdi></h2>{entries(group.rows)}</section>)}
      {rest.length > 0 && <div className={look.group}>{entries(rest)}</div>}
      <History lang={lang} lines={history.filter(({ id }) => { const found = all.find(one => one.id === id); return !found || belongs(found); })} rows={all} account={account} />

      {opened !== null && drafts[opened] && (opened === fresh || row) && <ContentWindow key={opened} lang={lang} part={part} row={row} topics={topics} draft={drafts[opened]} account={account} work={work} here={here}
        keep={draft => setDrafts(before => ({ ...before, [opened]: draft }))} anew={() => setDrafts(before => ({ ...before, [opened]: begin(opened) }))} saved={() => forget(opened)} closed={() => { if (!unsaved(opened)) forget(opened); setOpened(null); }} />}
      {deleting && <Window lang={lang} closed={() => setDeleting(null)} title={t("حذف نهائي؟", "Delete it for good?")} text={<><bdi>{nameIn({ nameAr: deleting.titleAr, nameEn: deleting.titleEn }, lang)}</bdi>{t("، ولا يمكن استعادته بعد الحذف.", " cannot be brought back afterwards.")}</>}>
        {close => <>
          <button type="button" className={css.main + " " + css.delete} onClick={() => { close(); step(deleting, "delete"); }}>{t("نعم، احذف", "Yes, delete it")}</button>
          <button type="button" data-safe className={css.second + " " + css.quiet} onClick={close}>{t("رجوع", "Back")}</button>
        </>}
      </Window>}
    </>
  );
}

function Entry({ lang, part, row, topic, now, blocked, busy, unsaved, edit, step, children }: {
  lang: Locale; part: ContentPart; row: ContentRow; topic?: ContentRow; now: string; blocked: boolean; busy: boolean; unsaved: boolean; edit: () => void; step: (action: ContentStep) => void; children: React.ReactNode;
}) {
  const t = say(lang), named = { nameAr: row.titleAr, nameEn: row.titleEn }, name = nameIn(named, lang), other = otherName(named, lang), state = visible(row, now);
  const { targetKind, targetId, products, contact, pictureFileId, startsAt, endsAt } = row, Icon = typeof row.icon === "string" ? pictures[row.icon] : undefined;
  return (
    <li className={own.entry}>
      <div className={own.entryHead}>
        <div><b className={own.names}><bdi>{name}</bdi></b>{other && <span className={own.sub}><bdi>{other}</bdi></span>}</div>
        <span className={css.badge + " " + own.small} data-status={looks[state]}>{inWords(visibleWords[state], lang)}</span>
      </div>
      <p className={own.entryLine}>
        {part === "topics" && <span className={look.icon}>{Icon && <Icon size={18} strokeWidth={1.5} aria-hidden="true" />}{topicIcons[String(row.icon)] ? inWords(topicIcons[String(row.icon)]!, lang) : String(row.icon)}</span>}
        {typeof contact === "string" && <bdi dir="ltr">{contact}</bdi>}
        <span>{t("الترتيب: ", "Place: ")}{row.position}</span>
        {typeof targetKind === "string" && <span>{t("يقود إلى ", "Leads to ")}{targetKind === "category" ? categoryName(String(targetId), lang) : <>{targetWords[targetKind] ? inWords(targetWords[targetKind]!, lang) : targetKind} <bdi dir="ltr">{String(targetId)}</bdi></>}</span>}
        {Array.isArray(products) && products.length > 0 && <span>{t("المنتجات: ", "Products: ")}{products.length}</span>}
        {typeof pictureFileId === "string" && <span>{t("مع صورة", "With a picture")}</span>}
        {startsAt && <span>{t("من ", "From ")}<When at={startsAt} lang={lang} /></span>}
        {endsAt && <span>{t("حتى ", "Until ")}<When at={endsAt} lang={lang} /></span>}
        <span>{t("آخر تعديل: ", "Changed: ")}<When at={row.updatedAt} lang={lang} /></span>
      </p>
      {topic && !topic.published && row.published && <p className={own.help}>{t("موضوعه مخفي، فلا يراه الزوار.", "Its topic is hidden, so visitors do not see it.")}</p>}
      {unsaved && <p className={own.help}>{t("لديك تعديلات لم تُحفظ. افتح التعديل لتكملها.", "You have changes that are not saved. Open “Edit” to finish them.")}</p>}
      <div className={own.acts}>
        <button type="button" className={css.open} aria-disabled={blocked || undefined} aria-label={t("تعديل: ", "Edit: ") + name} onClick={edit}>{t("تعديل", "Edit")}</button>
        <button type="button" className={css.open} aria-disabled={blocked || undefined} aria-label={(row.published ? t("إخفاء: ", "Hide: ") : t("نشر: ", "Publish: ")) + name} onClick={() => step(row.published ? "unpublish" : "publish")}>{busy ? t("جارٍ الحفظ…", "Saving…") : row.published ? t("إخفاء", "Hide") : t("نشر", "Publish")}</button>
        {!row.published && <button type="button" className={css.open + " " + look.remove} aria-disabled={blocked || undefined} aria-label={t("حذف: ", "Delete: ") + name} onClick={() => step("delete")}>{t("حذف", "Delete")}</button>}
      </div>
      {children}
    </li>
  );
}

/** The whole form of one row. It stays open until it is saved. */
function ContentWindow({ lang, part, row, topics, draft, account, work, here, keep, anew, saved, closed }: {
  lang: Locale; part: ContentPart; row: ContentRow | null; topics: ContentRow[]; draft: Draft; account: string; work: Work; here: string; keep: (draft: Draft) => void; anew: () => void; saved: () => void; closed: () => void;
}) {
  const t = say(lang), { form } = draft, optional = t(" (اختياري)", " (optional)");
  /** What the last answer said is wrong, and what was changed since. */
  const [refusal, setRefusal] = useState<Record<string, string> | null>(null), [mended, setMended] = useState<FormKey[]>([]), box = useFirstWrong<HTMLFormElement>(refusal);
  /** Somebody saved this row after the words began. Without a choice nothing is written over. */
  const older = row !== null && draft.base !== row.revision;
  const wrong = (key: FormKey) => refusal && !mended.includes(key) ? fieldTrouble(refusal, key, lang) : null;
  const set = (change: Partial<ContentForm>) => { keep({ ...draft, form: { ...form, ...change } }); setMended(before => [...before, ...Object.keys(change) as FormKey[]]); };

  async function save(close: () => void) {
    if (work.blocked || older) return;
    const half = [...box.current!.querySelectorAll<HTMLInputElement>("[type=datetime-local]")].filter(field => field.validity.badInput).map(({ name }) => [name, "half"]);
    const early = { ...Object.fromEntries(half), ...(contactWrong(part, form) && { contact: "invalid" }) } as Record<string, string>;
    setMended([]);
    setRefusal(null);
    work.forget();
    if (Object.keys(early).length) return setRefusal(early);
    let answer: Answer<ContentRow> | null = null;
    const done = await work.work("content", async () => answer = await (row ? editContent(account, part, row, form) : addContent(account, part, draft.key, form)),
      ({ published }) => published ? t("حُفظ، ويراه الزوار الآن.", "Saved. Visitors see it now.") : t("حُفظ، وهو مخفي حتى تنشره.", "Saved. It is hidden until you publish it."));
    if (done) { saved(); return close(); }
    const { ok, fields } = answer as unknown as { ok: boolean; fields?: Record<string, string> };
    if (!ok && fields && Object.keys(fields).length) setRefusal(fields);
  }

  type More = { half?: boolean; help?: string; most?: number; tall?: boolean; dir?: "ltr" | "rtl"; type?: string; mode?: "numeric" | "email" | "tel" };
  const entry = (key: FormKey, label: string, { half, help, most, tall, dir, type = "text", mode }: More = {}) => (
    <Field key={key} label={label} help={help} error={wrong(key)} half={half}>
      {field => tall ? <textarea {...field} name={key} dir={dir ?? "auto"} value={form[key]} maxLength={most} readOnly={!!work.busy} className={part === "articles" ? look.long : undefined} onChange={event => set({ [key]: event.target.value })} />
        : <input {...field} name={key} type={type} inputMode={mode} dir={dir} value={form[key]} maxLength={most} readOnly={!!work.busy} autoComplete="off" onChange={event => set({ [key]: event.target.value })} />}
    </Field>
  );
  const both = (name: "title" | "text" | "eyebrow" | "button" | "body", ar: string, en: string, most: number, more: More = {}, end = "") => [
    entry(`${name}Ar`, t(`${ar} بالعربية`, `${en} in Arabic`) + end, { half: true, dir: "rtl", most, ...more }), entry(`${name}En`, t(`${ar} بالإنجليزية`, `${en} in English`) + end, { half: true, dir: "ltr", most, ...more })];
  const choice = (key: FormKey, label: string, options: [value: string, words: string][], first: string | null, more: { half?: boolean; help?: string; also?: Partial<ContentForm> } = {}) => (
    <Field key={key} label={label} help={more.help} error={wrong(key)} half={more.half}>
      {field => <Choice {...field} name={key} value={form[key]} disabled={!!work.busy} onChange={event => set({ ...more.also, [key]: event.target.value })}>
        {first !== null && <option value="">{first}</option>}
        {options.map(([value, words]) => <option key={value} value={value}>{words}</option>)}
        {form[key] && !options.some(([value]) => value === form[key]) && <option value={form[key]}>{form[key]}</option>}
      </Choice>}
    </Field>
  );
  const place = entry("position", t("الترتيب", "Place in the list"), { help: t("الرقم الأصغر يظهر أولًا، من 0 إلى 1000.", "The smaller number comes first, from 0 to 1000."), mode: "numeric", dir: "ltr", half: part !== "topics" });
  const slot = (part: "home" | "contacts", label: string) => choice("slot", label, slotsOf(part).map(one => [one, inWords(slotWords[one]!, lang)]), part === "home" ? t("اختر", "Choose") : null);
  const zone = t("بتوقيت الرياض.", "In Riyadh time.");
  const times = [entry("startsAt", t("يبدأ", "Starts") + optional, { type: "datetime-local", half: true, help: zone }), entry("endsAt", t("ينتهي", "Ends") + optional, { type: "datetime-local", half: true, help: zone })];
  const Icon = pictures[form.icon];

  return (
    <Window lang={lang} form closed={closed} title={row ? <>{t("تعديل ", "Edit ")}<bdi>{nameIn({ nameAr: row.titleAr, nameEn: row.titleEn }, lang)}</bdi></> : inWords(adding[part], lang)}>
      {close => (
        <form ref={box} noValidate className={look.whole} onSubmit={event => { event.preventDefault(); void save(close); }}>
          {row?.published && <p className={look.note}>{t("هذا منشور: ما تحفظه يراه الزوار فورًا.", "This is published: what you save is seen by visitors at once.")}</p>}
          {older && <div className={look.note} role="alert"><p>{t("تغيّر هذا بعد أن بدأت الكتابة. لم يُحفظ ما كتبته، ولم يضع.", "This changed after you began to write. What you wrote is not saved, and not lost.")}</p>
            <div className={own.acts}><button type="button" className={css.open} onClick={() => { changed(); setRefusal(null); anew(); }}>{t("اعرض النص المحفوظ", "Show the saved words")}</button>
              <button type="button" className={css.open} onClick={() => { changed(); keep({ ...draft, base: row!.revision }); }}>{t("أبقِ ما كتبته", "Keep what I wrote")}</button></div></div>}

          {part === "home" && <>
            <fieldset><legend>{t("المكان والنص", "Place and words")}</legend><div className={own.form}>
              {slot("home", t("المكان في الصفحة الرئيسية", "Place on the home page"))}
              {both("title", "العنوان", "Title", 120)}
              {both("text", "النص", "Text", 500, { tall: true }, optional)}
              {both("eyebrow", "سطر صغير فوق العنوان", "Small line above the title", 80, {}, optional)}
              {both("button", "كلمات الزر", "Words on the button", 40, {}, optional)}
            </div></fieldset>
            <fieldset><legend>{t("الصورة", "Picture")}</legend><PictureField lang={lang} account={account} id={form.pictureFileId} busy={!!work.busy} error={wrong("pictureFileId")} change={id => set({ pictureFileId: id })} /></fieldset>
            <fieldset><legend>{t("إلى أين يقود", "Where it leads")}</legend><div className={own.form}>
              {choice("targetKind", t("يقود إلى", "Leads to"), Object.entries(targetWords).map(([kind, words]) => [kind, inWords(words, lang)]), t("لا يقود إلى شيء", "Leads nowhere"), { half: true, also: { targetId: "" } })}
              {form.targetKind === "category" ? choice("targetId", t("الفئة", "Category"), categories.map(one => [one.slug, one[lang]]), t("اختر", "Choose"), { half: true })
                : form.targetKind && entry("targetId", form.targetKind === "store" ? t("اسم المتجر في عنوان صفحته", "The store's name in its address") : t("اسم المنتج في عنوان صفحته", "The product's name in its address"), { half: true, dir: "ltr", most: 80, help: t("الجزء الأخير من عنوان الصفحة. إذا لم تكن الصفحة منشورة فلن يظهر هذا.", "The last part of the page's address. If that page is not published, this is not shown.") })}
              {entry("products", t("المنتجات", "Products") + optional, { tall: true, dir: "ltr", most: 2200, help: t("اسم كل منتج كما في عنوان صفحته، واحد في كل سطر، حتى 24. المنتجات غير المنشورة لا تظهر.", "Each product's name as in its address, one in each line, up to 24. Products that are not published are not shown.") })}
            </div></fieldset>
            <fieldset><legend>{t("الوقت والترتيب", "Time and place in the list")}</legend><div className={own.form}>{times}{place}</div></fieldset>
          </>}
          {part === "contacts" && <div className={own.form}>
            {slot("contacts", t("طريقة التواصل", "How to reach us"))}
            {entry("contact", form.slot === "help-email" ? t("عنوان البريد", "Email address") : t("رقم الهاتف", "Phone number"), { dir: "ltr", most: 254, type: form.slot === "help-email" ? "email" : "tel", mode: form.slot === "help-email" ? "email" : "tel" })}
            {both("title", "الاسم", "Name", 120)}
            {both("text", "ساعات العمل", "Hours", 500, { tall: true }, optional)}
            {times}{place}
          </div>}
          {part === "topics" && <div className={own.form}>
            {both("title", "العنوان", "Title", 120)}
            {both("text", "وصف قصير", "Short text", 500, {}, optional)}
            <div className={look.icons}>{choice("icon", t("الرمز", "Icon"), Object.entries(topicIcons).map(([name, words]) => [name, inWords(words, lang)]), t("اختر", "Choose"))}{Icon && <Icon size={24} strokeWidth={1.5} aria-hidden="true" />}</div>
            {place}
          </div>}
          {part === "articles" && <div className={own.form}>
            {choice("topicId", t("الموضوع", "Topic"), topics.map(one => [one.id, nameIn({ nameAr: one.titleAr, nameEn: one.titleEn }, lang)]), t("اختر", "Choose"))}
            {both("title", "السؤال أو العنوان", "Question or title", 160)}
            {both("body", "النص", "Text", 8000, { tall: true })}
            {place}
          </div>}

          <Problem lang={lang} work={work} at="content" here={here} />
          {refusal && !work.refused && <p className={css.error} role="alert">{troubleText("invalid", lang)}</p>}
          <button type="submit" className={css.main} aria-disabled={work.blocked || older || undefined}>{work.busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ", "Save")}</button>
        </form>
      )}
    </Window>
  );
}

/** One picture. While no place to keep files is chosen the server takes none, and then this says so. */
function PictureField({ lang, account, id, busy, error, change }: { lang: Locale; account: string; id: string; busy: boolean; error: string | null; change: (id: string) => void }) {
  const t = say(lang), [box, setBox] = useState<PictureBox | null>(null), [sending, setSending] = useState(false), [problem, setProblem] = useState<string | null>(null), [turn, setTurn] = useState(0), [unseen, setUnseen] = useState("");
  /** The same file again goes with the same key, so that it is not saved twice. */
  const last = useRef<{ file: File; key: string } | null>(null), told = (trouble: Trouble) => troubleText(trouble, lang);
  useEffect(() => {
    let here = true;
    void readPictureBox(account).then(found => { if (!here) return; if (found.ok) setBox(found.value); else setProblem(troubleText(found.trouble, lang)); });
    return () => { here = false; };
  }, [account, lang, turn]);

  async function send(file: File) {
    if (!box || sending) return;
    const misfit = pictureMisfit(file, box.limits, lang);
    setProblem(misfit);
    if (misfit) return;
    if (last.current?.file.name !== file.name || last.current.file.size !== file.size || last.current.file.lastModified !== file.lastModified) last.current = { file, key: crypto.randomUUID() };
    setSending(true);
    const saved = await uploadPicture(account, file, last.current.key);
    setSending(false);
    if (saved.ok) return change(saved.value.id);
    setProblem(saved.trouble === "invalid" ? t("لا يمكن استخدام هذا الملف. اختر صورة سليمة من نوع JPEG أو PNG أو GIF.", "This file cannot be used. Choose an intact JPEG, PNG or GIF picture.") : told(saved.trouble));
  }

  return (
    <div className={look.picture}>
      <span className={look.frame}>{id && unseen !== id ? <img src={pictureAddress(id)} alt={t("الصورة المختارة", "The chosen picture")} onError={() => setUnseen(id)} /> : <ImageIcon size={28} strokeWidth={1.25} aria-hidden="true" />}</span>
      <div>
        <p className={own.help}>{!box ? problem ? t("تعذّر فتح رفع الصور.", "Uploading pictures did not open.") : t("جارٍ التحميل…", "Loading…") : box.open ? t("صورة واحدة من نوع JPEG أو PNG أو GIF.", "One JPEG, PNG or GIF picture.") : t("لا يمكن رفع الصور بعد، لأن مكان حفظ الملفات لم يُختر.", "Pictures cannot be uploaded yet, because no place to keep files has been chosen.")}
          {id && unseen === id && " " + t("الصورة محفوظة، لكن لا يمكن عرضها الآن.", "The picture is saved, but it cannot be shown right now.")}</p>
        <div className={own.acts}>
          {box?.open && <label className={css.open + " " + look.choose} aria-disabled={sending || busy || undefined}>{sending ? t("جارٍ الرفع…", "Uploading…") : id ? t("تغيير الصورة", "Change the picture") : t("اختيار صورة", "Choose a picture")}
            <input type="file" accept={box.limits.mediaTypes.join(",")} disabled={sending || busy} aria-invalid={error ? true : undefined} onChange={event => { const [file] = event.target.files ?? []; event.target.value = ""; if (file) void send(file); }} /></label>}
          {id && <button type="button" className={css.open} aria-disabled={sending || busy || undefined} onClick={() => { if (!sending && !busy) change(""); }}>{t("إزالة الصورة", "Remove the picture")}</button>}
          {!box && problem && <button type="button" className={css.open} onClick={() => { setProblem(null); setTurn(turn + 1); }}>{t("إعادة المحاولة", "Try again")}</button>}
        </div>
        {(problem || error) && <p className={css.error} role="alert">{problem ?? error}</p>}
      </div>
    </div>
  );
}

function History({ lang, lines, rows, account }: { lang: Locale; lines: ContentLine[]; rows: ContentRow[]; account: string }) {
  const t = say(lang), [open, setOpen] = useState(false);
  if (!lines.length) return null;
  const words: Record<string, string> = { create: t("أُضيف", "Added"), edit: t("عُدّل", "Changed"), publish: t("نُشر", "Published"), unpublish: t("أُخفي", "Hidden"), delete: t("حُذف", "Deleted") };
  return (
    <section className={look.past} aria-label={t("آخر التغييرات", "Latest changes")}>
      <button type="button" className={css.open} aria-expanded={open} onClick={() => { changed(); setOpen(!open); }}>{t("آخر التغييرات", "Latest changes")}</button>
      {open && <ul className={css.history + " " + look.lines}>{lines.map((line, n) => {
        const row = rows.find(({ id }) => id === line.id);
        return <li key={lines.length - n}>{words[line.action] ?? line.action}{lang === "ar" ? "، " : ", "}{row ? <bdi>{nameIn({ nameAr: row.titleAr, nameEn: row.titleEn }, lang)}</bdi> : t("شيء حُذف بعدها", "something deleted since")}
          <small>{line.actor === account ? t("أنت، ", "You, ") : t("عضو آخر من الفريق، ", "Another member of the team, ")}<When at={line.at} lang={lang} /></small></li>;
      })}</ul>}
    </section>
  );
}
