"use client";
// The vendor's own website builder. Puck (MIT) moves the blocks; the fields, the saving and the words are ours.
import { Puck, createUsePuck, useGetPuck, type Config, type Data } from "@puckeditor/core";
import "@puckeditor/core/no-external.css";
import { ArrowLeft, ArrowRight, Redo2, Undo2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import { blocks, limits, root, type Block, type BlockName, type SitePage } from "../../lib/site-blocks";
import type { SiteProducts } from "../../lib/server/site-screen";
import { findProducts, pageOf, productsOn, samePage, saveDraft, savedWords, type Draft, type Refusal, type Saved } from "../../lib/site-editor";
import { dropUnsaved, holdTab, keepUnsaved, openTabs, unsavedKey, unsavedOf, whenForgotten, type Unsaved } from "../../lib/site-unsaved";
import { blockGroups, blockWords, mistakeWords } from "../../lib/site-words";
import { BlockView, ShopContext, ShopFrame, type ShopProduct } from "../site/views";
import { openQuestion } from "../store/question";
import { GoodsContext, SectionsContext, lookField, puckFields } from "./fields";
import { ZoomBox } from "./pick";
import { Publishing, type Note } from "./publish";
import { AddItem, AddList, FieldsPlace, PageKeys, SectionList, WorkBench, titleOf } from "./sections";
import { EditorLang, useWords } from "./words";
import "./drag.css";
import css from "./editor.module.css";

export type EditorProps = {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  name: Text;
  products: SiteProducts;
  /** A draft that exists. */
  draft: Draft & { data: SitePage };
  /** Without it the page can be looked at, and nothing can be changed. */
  mayEdit: boolean; mayPublish: boolean;
};

const usePuck = createUsePuck();
const both = (ar: string, en: string): Text => ({ ar, en });

const write = both("اكتب عنوانك", "Write your title"), here = both("اكتب هنا", "Write here"), newest = { title: both("أحدث المنتجات", "Newest products"), pick: "newest", count: 4 };
const home = { title: both("الرئيسية", "Home"), to: { kind: "home" } }, header = { search: true, basket: true, links: [home] };
const named = (many: number, ar: string, en: string, more = {}) => Array.from({ length: many }, (_, at) => ({ title: both(`${ar} ${at + 1}`, `${en} ${at + 1}`), ...more }));

/** What a new block starts with. Everything else starts empty. It promises nothing, because a store could publish it as it is. */
const first: Partial<Record<BlockName, Record<string, unknown>>> = {
  SqHeader: header, Header: header,
  SqBanner: { title: write, tone: "dark" },
  SqTwo: { rows: [{ title: write, tone: "purple" }, { title: write, tone: "soft" }] },
  SqTiles: { rows: [{ title: write, tone: "dark" }, { title: write, tone: "soft" }, { title: write, tone: "sand" }, { title: write, tone: "purple" }] },
  SqCats: { title: both("تصفح الأقسام", "Browse the categories"), rows: named(4, "قسم", "Category") },
  Categories: { title: both("التصنيفات", "Categories"), rows: named(4, "تصنيف", "Category") },
  SqDeals: newest,
  Products: { ...newest, row: 4, price: true },
  MgMarquee: { pick: "newest", count: 8, speed: 30 },
  SqFooter: { cols: [{ title: both("المتجر", "Store"), links: [home] }] },
  Footer: { text: here, links: [home] },
  Bar: { text: both("اكتب إعلانك هنا", "Write your notice here") },
  Marquee: { text: both("اكتب نصًا يتحرك", "Write a text that moves") },
  MgHero: { title: write, text: here },
  Hero: { title: write, words: here },
  MgBento: { rows: [{ title: write, wide: true }, { title: write }, { title: write }, { title: write, wide: true }] },
  Slides: { rows: named(3, "شريحة", "Slide") },
  Offer: { title: write, text: here },
  MgNumbers: { rows: named(3, "معنى الرقم", "Meaning of number", { value: 0 }) },
  Numbers: { rows: [1, 2, 3].map(() => ({ title: both("رقم", "Number"), text: both("معناه", "Its meaning") })) },
  Trust: { rows: named(3, "ميزة", "Advantage") },
  Questions: { rows: [{ title: both("اكتب سؤالًا", "Write a question"), text: both("اكتب الجواب", "Write the answer") }] },
  List: { rows: named(3, "سطر", "Line") },
  Free: { pieces: [{ kind: "text", text: write, x: 8, y: 14, w: 50, size: 44 }, { kind: "text", text: here, x: 48, y: 60, w: 40, size: 22 }] },
  Columns: { ratio: "equal" },
  Picture: { fit: "cover", ratio: "wide" },
  Heading: { value: both("اكتب عنوانًا", "Write a heading"), level: "h2" },
  Words: { value: here },
  Button: { value: both("اكتب كلمة الزر", "Write the button's words"), kind: "full" },
  Space: { size: 40 },
};

function configFor(lang: Locale): Config {
  return {
    root: { fields: puckFields(root, "root", lang), render: ({ children, ...props }: Parameters<typeof ShopFrame>[0]) => <ShopFrame {...props}>{children}</ShopFrame> },
    categories: Object.fromEntries(blockGroups.map(({ id, words, blocks }) => [id, { title: words[lang], components: blocks }])),
    components: Object.fromEntries((Object.keys(blocks) as BlockName[]).map(type => [type, {
      label: blockWords[type][lang],
      fields: { ...puckFields(blocks[type], type, lang), look: lookField },
      defaultProps: { ...Object.fromEntries(Object.entries(blocks[type]).flatMap(([name, field]) => (field as { kind: string }).kind === "slot" ? [[name, []]] : [])), ...first[type] },
      render: (props: Record<string, unknown>) => <BlockView {...props} type={type} />,
    }])),
  };
}

const arabic = {
  "header-publish": "نشر", "header-undo": "تراجع", "header-redo": "إعادة", "action-duplicate": "نسخ", "action-delete": "حذف", "action-drag": "اسحب للترتيب",
  "action-selectparent": "اختيار ما حوله", "label-page": "الصفحة", "label-component": "القسم", "outline-header-title": "أقسام الصفحة", "outline-empty": "لا توجد أقسام",
  "outline-header-collapseall": "طي الكل", "outline-item-collapse": "طي", "outline-item-expand": "فتح", "outline-item-delete": "حذف", "outline-item-duplicate": "نسخ",
  "plugin-blocks": "إضافة", "plugin-components": "إضافة", "plugin-outline": "الأقسام", "plugin-fields": "تعديل", "field-arrayitem-delete": "حذف", "field-arrayitem-duplicate": "نسخ",
  "field-readonly": "للقراءة فقط", "drawer-category-collapse": "طي {title}", "drawer-category-expand": "فتح {title}", "drawer-category-other": "أخرى",
  "viewport-switch": "عرض {label}", "viewport-switch-default": "تغيير العرض", "viewport-toggle-menu": "أحجام العرض", "viewport-zoom-auto": "{zoom}% (تلقائي)",
  "viewport-zoom-in": "تكبير العرض", "viewport-zoom-out": "تصغير العرض", "layout-maximize": "تكبير", "layout-minimize": "تصغير",
};
const english = { "header-undo": "Undo", "header-redo": "Redo", "plugin-blocks": "Add", "plugin-outline": "Sections", "plugin-fields": "Edit", "outline-header-title": "Sections of the page" };

const refusals: Record<Refusal, Text> = {
  denied: both("ليست لديك صلاحية لتعديل هذا الموقع. عملك ما زال هنا ولم يُحفظ.", "You do not have the right to change this website. Your work is still here and is not saved."),
  signed_out: both("انتهت جلستك. سجّل الدخول في تبويب آخر ثم اضغط حفظ. عملك ما زال هنا.", "Your session has ended. Sign in in another tab, then press Save. Your work is still here."),
  other_account: both("سُجّل الدخول بحساب آخر في هذا المتصفح. عد إلى حسابك ثم اضغط حفظ. عملك ما زال هنا.", "Another account is signed in in this browser. Go back to yours, then press Save. Your work is still here."),
  unsure: both("انقطع الاتصال. عملك ما زال هنا. اضغط حفظ مرة أخرى.", "The connection broke. Your work is still here. Press Save again."),
  failed: both("تعذّر الحفظ الآن. عملك ما زال هنا. حاول مرة أخرى.", "Saving did not work just now. Your work is still here. Try again."),
};

type Shared = Omit<EditorProps, "products" | "draft"> & { start: Draft & { data: SitePage }; view: Locale; setView: (view: Locale) => void };
const Editing = createContext<Shared | null>(null);
/** A version that is not on the screen. `mine`: this person's own work. */
type Kept = { page: SitePage; mine: boolean; at: string | null; /** Its copy in this browser. */ key?: string };

function Header() {
  const { owner, store, name, mayEdit, mayPublish, start, view, setView } = useContext(Editing)!;
  const { lang, t } = useWords();
  const data = usePuck(state => state.appState.data), history = usePuck(state => state.history), dispatch = usePuck(state => state.dispatch);
  const now = useGetPuck();
  const revision = useRef(start.revision), question = useRef<HTMLDialogElement>(null), running = useRef(false);
  const unclear = useRef<SitePage[]>([]);
  // What the server holds, as far as this page knows.
  const [stored, setStored] = useState<SitePage>(() => pageOf(data));
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState(start.savedAt);
  const [trouble, setTrouble] = useState<string[]>([]), [note, setNote] = useState<Note>(null);
  const [theirs, setTheirs] = useState<(Draft & { data: SitePage }) | null>(null);
  // After choosing between two versions the other one stays at hand, because the server keeps only one draft.
  // There can be a second such choice, so this is a list: no version leaves it by itself.
  const [aside, setAside] = useState<Kept[]>([]), mineNow = useRef(true);
  const changed = useMemo(() => !samePage(pageOf(data), stored), [data, stored]);

  useEffect(() => {
    if (!changed && !aside.length) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [changed, aside]);
  useEffect(() => { if (theirs) openQuestion(question.current!); }, [theirs]);

  // A copy of what is not saved yet stays in this browser. lib/site-unsaved.ts.
  const [copy] = useState(() => ({ tab: crypto.randomUUID(), key: unsavedKey(owner, store) }));
  const [noCopy, setNoCopy] = useState(false), [found, setFound] = useState<Unsaved | null>(null), foundBox = useRef<HTMLDialogElement>(null);
  const signedOut = useRef(false), mayKeep = useRef(mayEdit);
  const write = useCallback((key: string, page: SitePage, base: string) => {
    const kept = mayKeep.current && !signedOut.current && keepUnsaved(key, { tab: copy.tab, at: Date.now(), base, page });
    setNoCopy(!kept);
    return kept;
  }, [copy]);
  useEffect(() => whenForgotten(() => { signedOut.current = true; setNoCopy(true); }), []);
  useEffect(() => {
    if (!changed) { dropUnsaved(copy.key); return; }
    const now = () => { clearTimeout(wait); write(copy.key, pageOf(data), revision.current); }, hidden = () => { if (document.visibilityState === "hidden") now(); };
    const wait = setTimeout(now, 400);
    addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => { clearTimeout(wait); removeEventListener("pagehide", now); document.removeEventListener("visibilitychange", hidden); };
  }, [data, changed, savedAt, copy, write]);
  // A version that leaves the list takes its copy along.
  const asideKeys = useRef<string[]>([]);
  useEffect(() => {
    const now = aside.flatMap(({ key }) => key ?? []);
    for (const key of asideKeys.current) if (!now.includes(key)) dropUnsaved(key);
    asideKeys.current = now;
  }, [aside]);
  useEffect(() => {
    if (!mayEdit) return;
    let over = false, wait: ReturnType<typeof setTimeout> | undefined;
    const release = holdTab(copy.tab);
    const look = async (again: boolean) => {
      const isOpen = await openTabs();
      if (over) return;
      const all = unsavedOf(owner, store, blocks, () => false), left = all.filter(({ tab }) => tab !== copy.tab && !isOpen(tab));
      // Saved after all: only the answer was lost.
      const [same, work] = [left.filter(one => samePage(one.page, start.data)), left.filter(one => !samePage(one.page, start.data))];
      same.forEach(({ key }) => dropUnsaved(key));
      if (work.length) {
        setFound(work[0]!);
        // Older ones wait in the list of versions.
        setAside(list => [...list, ...work.slice(1).filter(one => !list.some(old => old.key === one.key)).map(({ key, page, at }): Kept => ({ key, page, mine: true, at: new Date(at).toISOString() }))]);
      } else if (again && all.some(({ tab }) => tab !== copy.tab)) wait = setTimeout(() => void look(false), 1500); // The page before a reload may not have ended yet.
    };
    void look(true);
    return () => { over = true; clearTimeout(wait); release(); };
  }, [mayEdit, owner, store, copy, start]);
  useEffect(() => { if (found) openQuestion(foundBox.current!); }, [found]);

  /** Null: nothing was sent, because another save is on its way. */
  async function save(from = revision.current): Promise<Saved["kind"] | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setTrouble([]);
    const page = pageOf(now().appState.data);
    const answer = await saveDraft(owner, store, from, page, undefined, unclear.current, from !== revision.current);
    running.current = false;
    setBusy(false);
    if (answer.kind === "saved") {
      revision.current = answer.revision;
      setStored(page);
      setSavedAt(new Date().toISOString());
      signedOut.current = false;
      setNoCopy(false);
      return "saved";
    }
    if (answer.kind === "stale" && answer.theirs.data) setTheirs(answer.theirs as Draft & { data: SitePage });
    else if (answer.kind === "invalid") setTrouble(Object.entries(answer.errors).slice(0, 5).map(([path, code]) => mistakeWords(path, code, page, lang)));
    else setTrouble([refusals[answer.kind === "refused" ? answer.why : "failed"][lang]]);
    return answer.kind;
  }
  const show = (page: SitePage) => dispatch({ type: "setData", data: structuredClone(page) as Data, recordHistory: true });

  const keep = (one: Kept, instead?: Kept) => {
    if (one.mine && !one.key) {
      const key = unsavedKey(owner, store);
      if (write(key, one.page, revision.current)) one.key = key;
    }
    setAside(list => [...list.filter(old => old !== instead && !samePage(old.page, one.page)), one]);
  };

  async function keepMine() {
    const other = theirs!;
    question.current!.close();
    // Aside first: when the answer gets lost, the save may still have replaced their version on the server.
    const theirOne: Kept = { page: other.data, mine: false, at: other.savedAt }, known = aside.some(old => samePage(old.page, other.data));
    keep(theirOne);
    const how = await save(other.revision);
    // Only a clear refusal leaves their version on the server. "stale" does not: this save may have arrived, and a third person saved after it.
    if ((!how || how === "invalid" || how === "refused" && !unclear.current.length) && !known) setAside(list => list.filter(old => old !== theirOne));
  }
  function takeTheirs() {
    const other = theirs!, mine = pageOf(now().appState.data);
    question.current!.close();
    keep({ page: mine, mine: true, at: new Date().toISOString() });
    revision.current = other.revision;
    show(other.data);
    setStored(other.data);
    setSavedAt(other.savedAt);
    mineNow.current = false;
  }
  function bringBack(one: Kept) {
    const current = pageOf(now().appState.data);
    show(one.page);
    keep({ page: current, mine: mineNow.current, at: changed ? new Date().toISOString() : savedAt }, one);
    mineNow.current = one.mine;
  }
  /** An earlier version is the draft now. */
  function bring(page: SitePage, to: string) {
    if (changed) keep({ page: pageOf(now().appState.data), mine: true, at: new Date().toISOString() });
    revision.current = to;
    show(page);
    setStored(page);
    setSavedAt(new Date().toISOString());
    mineNow.current = true;
  }

  function continueWork() {
    const one = found!;
    foundBox.current!.close();
    if (changed) keep({ page: pageOf(now().appState.data), mine: true, at: new Date().toISOString() });
    if (one.base !== revision.current) {
      // Somebody saved since. Their page stays at hand, and saving asks first, because this work started before it.
      keep({ page: stored, mine: false, at: savedAt });
      revision.current = one.base;
    }
    show(one.page);
    mineNow.current = true;
    // Its new copy first. Without one the old copy stays.
    if (write(copy.key, one.page, revision.current)) dropUnsaved(one.key);
  }
  function workLater() {
    const { key, page, at } = found!;
    foundBox.current!.close();
    setAside(list => list.some(old => old.key === key) ? list : [...list, { key, page, mine: true, at: new Date(at).toISOString() }]);
  }

  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <header className={css.top}>
      <div className={css.bar}>
        <a className={css.back} href={"/vendor/site?store=" + store} aria-label={t("العودة إلى موقعي", "Back to My website")}><Back size={20} aria-hidden="true" /></a>
        <div className={css.name}><h1>{t("موقعي", "My website")}</h1><p><bdi>{name[lang]}</bdi></p></div>
        <div className={css.view} role="group" aria-label={t("لغة الموقع التي تكتبها", "The language of the website that you write")}>
          {([["ar", "عربي"], ["en", "English"]] as const).map(([one, words]) => <button key={one} type="button" lang={one} aria-pressed={view === one} onClick={() => setView(one)}>{words}</button>)}
        </div>
        {mayEdit ? <>
          <div className={css.steps}>
            <button type="button" aria-label={t("تراجع", "Undo")} disabled={!history.hasPast} onClick={() => history.back()}>{lang === "ar" ? <Redo2 size={20} aria-hidden="true" /> : <Undo2 size={20} aria-hidden="true" />}</button>
            <button type="button" aria-label={t("إعادة", "Redo")} disabled={!history.hasFuture} onClick={() => history.forward()}>{lang === "ar" ? <Undo2 size={20} aria-hidden="true" /> : <Redo2 size={20} aria-hidden="true" />}</button>
          </div>
          <p className={css.state} role="status">{busy ? t("جارٍ الحفظ", "Saving") : changed ? t("تغييرات لم تُحفظ", "Changes not saved") : savedAt ? <>{t("حُفظ", "Saved")} <bdi>{savedWords(savedAt, lang)}</bdi></> : t("محفوظ", "Saved")}</p>
          <button type="button" className={css.second} aria-disabled={busy || !changed || undefined} onClick={() => { if (!busy && changed) void save(); }}>{busy ? t("جارٍ الحفظ", "Saving") : t("حفظ", "Save")}</button>
        </> : <p className={css.state}>{t("للمشاهدة فقط. اطلب صلاحية التعديل من مالك المتجر.", "Only for looking. Ask the store's owner for the right to change it.")}</p>}
        <Publishing owner={owner} store={store} mayEdit={mayEdit} mayPublish={mayPublish} unsaved={changed} revision={revision} save={async () => await save() === "saved"} say={setNote}
          clash={other => { if (other.data) setTheirs(other as Draft & { data: SitePage }); }} bring={bring} />
      </div>
      {note && <div className={note.bad ? css.trouble : css.note} role={note.bad ? "alert" : "status"}><p>{note.text}</p><button type="button" onClick={() => setNote(null)}>{t("إخفاء", "Hide")}</button></div>}
      {trouble.length > 0 && <div className={css.trouble} role="alert">{trouble.length > 1 || !Object.values(refusals).some(words => words[lang] === trouble[0]) ? <p>{t("لم يُحفظ. أصلح هذا أولًا:", "Not saved. Repair this first:")}</p> : null}<ul>{trouble.map(line => <li key={line}>{line}</li>)}</ul></div>}
      {aside.length > 0 && <div className={css.aside} role="status"><p>{t("نسخ محفوظة جانبًا:", "Versions kept aside:")}</p>
        <ul>{aside.map((one, at) => <li key={at}><span>{one.mine ? t("نسختك", "Yours") : t("نسخة الشخص الآخر", "The other person's")}{one.at && <>{t("، ", ", ")}<bdi>{savedWords(one.at, lang)}</bdi></>}</span>
          <button type="button" onClick={() => bringBack(one)}>{one.mine ? t("أظهر نسختي", "Show mine") : t("أظهر النسخة الأخرى", "Show the other one")}</button>
          <button type="button" onClick={() => setAside(list => list.filter(old => old !== one))}>{t("لا أحتاجها", "I do not need it")}</button></li>)}</ul></div>}
      {noCopy && changed && <p className={css.aside} role="status">{t("لا يحتفظ هذا المتصفح بنسخة من عملك. احفظ قبل أن تغلق الصفحة.", "This browser keeps no copy of your work. Save before you close the page.")}</p>}
      <dialog ref={foundBox} className={css.question} aria-labelledby="unsaved-work" onClose={() => setFound(null)}>
        <h2 id="unsaved-work">{t("هل تكمل عملك الذي لم يُحفظ؟", "Continue your unsaved work?")}</h2>
        {found && <p>{t("بقي في هذا المتصفح من:", "It was kept in this browser at:")} <bdi>{savedWords(new Date(found.at).toISOString(), lang)}</bdi>. {found.base !== start.revision
          && t("حُفظت نسخة أحدث بعد ذلك. ستبقى النسختان أمامك، ولن تحل إحداهما محل الأخرى قبل أن تختار.", "A newer version was saved since. Both stay at hand, and neither replaces the other before you choose.")}</p>}
        <button type="button" className={css.save} onClick={continueWork}>{t("أكمل عملي", "Continue my work")}</button>
        <button type="button" data-safe onClick={workLater}>{t("ليس الآن، أبقه جانبًا", "Not now, keep it aside")}</button>
        <button type="button" onClick={() => { dropUnsaved(found!.key); foundBox.current!.close(); }}>{t("تخلّص منه", "Throw it away")}</button>
      </dialog>
      <dialog ref={question} className={css.question} aria-labelledby="two-versions" onClose={() => setTheirs(null)}>
        <h2 id="two-versions">{t("حفظ شخص آخر هذه الصفحة قبلك", "Somebody else saved this page before you")}</h2>
        <p>{t("لم يضع شيء من عملك، ولم يُحفظ بعد.", "Nothing of your work is lost, and it is not saved yet.")} {theirs?.savedAt && <>{t("حُفظت النسخة الأخرى:", "The other version was saved:")} <bdi>{savedWords(theirs.savedAt, lang)}</bdi>.</>} {t("أيهما تريد؟", "Which one do you want?")}</p>
        <button type="button" className={css.save} onClick={() => void keepMine()}>{t("احفظ نسختي مكانها", "Save mine in its place")}</button>
        <button type="button" onClick={takeTheirs}>{t("أظهر النسخة الأخرى", "Show the other version")}</button>
        <button type="button" data-safe onClick={() => question.current!.close()}>{t("ارجع إلى عملي دون حفظ", "Back to my work without saving")}</button>
      </dialog>
    </header>
  );
}

/** Gives the link boxes the sections of the page as it is now, and looks up products on it that the editor does not know. */
function Sections({ children }: { children: React.ReactNode }) {
  const lang = useContext(EditorLang), { view, products } = useContext(ShopContext), { state, account, store, gone, learn, miss } = useContext(GoodsContext);
  const content = usePuck(state => state.appState.data.content);
  const list = useMemo(() => content.map(({ type, props }): [string, string] => {
    return [String(props.id), titleOf({ type, props } as Block, lang, view).filter(Boolean).join(": ")];
  }), [content, lang, view]);
  const unknown = useMemo(() => state === "ok" ? productsOn(content as Block[]).filter(id => !gone.includes(id) && !products.some(one => one.id === id)).slice(0, limits.products).join(" ") : "", [content, products, gone, state]);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!unknown) return;
    let over = false, wait: ReturnType<typeof setTimeout> | undefined;
    void findProducts(account, store, { ids: unknown.split(" ") }).then(answer => {
      if (over || answer === "denied") return;
      if (typeof answer === "string") { wait = setTimeout(() => setTries(tries + 1), 10_000); return; }
      learn(answer.list);
      miss(unknown.split(" ").filter(id => !answer.list.some(one => one.id === id)));
    });
    return () => { over = true; clearTimeout(wait); };
  }, [unknown, account, store, learn, miss, tries]);
  return <SectionsContext.Provider value={list}>{children}</SectionsContext.Provider>;
}

const overrides = {
  header: Header, outline: SectionList, drawer: AddList, drawerItem: AddItem, iframe: PageKeys, fields: FieldsPlace,
  puck: function Whole({ children }: { children: React.ReactNode }) { return <Sections><WorkBench mayEdit={useContext(Editing)!.mayEdit}>{children}<ZoomBox /></WorkBench></Sections>; },
};
const looking = { drag: false, duplicate: false, delete: false, edit: false, insert: false };

export default function SiteEditor({ products, draft, ...props }: EditorProps) {
  const { lang, name, mayEdit } = props;
  const [view, setView] = useState<Locale>("ar");
  const config = useMemo(() => configFor(lang), [lang]);
  const [known, setKnown] = useState<ShopProduct[]>(products.list), [gone, setGone] = useState<string[]>([]);
  // Kept in the order they came in: the newest hundred first, then what was looked up.
  const learn = useCallback((list: ShopProduct[]) => setKnown(old => { const fresh = list.filter(one => !old.some(({ id }) => id === one.id)); return fresh.length ? [...old, ...fresh] : old; }), []);
  const miss = useCallback((ids: string[]) => { if (ids.length) setGone(old => [...old, ...ids]); }, []);
  const shop = useMemo(() => ({ name, products: known, view, editing: true }), [name, known, view]);
  const { owner, store } = props, { state, total, categories } = products;
  const goods = useMemo(() => ({ state, total, categories, account: owner, store, gone, learn, miss }), [state, total, categories, owner, store, gone, learn, miss]);
  const viewports = useMemo(() => [
    { width: 1280, height: "auto" as const, icon: "Monitor" as const, label: lang === "ar" ? "الكمبيوتر" : "Computer" },
    { width: 390, height: "auto" as const, icon: "Smartphone" as const, label: lang === "ar" ? "الجوال" : "Phone" },
  ], [lang]);
  const ui = useMemo(() => {
    const { width, height } = viewports[innerWidth < 760 ? 1 : 0]!;
    return { viewports: { current: { width, height }, controlsVisible: true, options: viewports } };
  }, [viewports]);
  return (
    <EditorLang.Provider value={lang}><ShopContext.Provider value={shop}><GoodsContext.Provider value={goods}><Editing.Provider value={{ ...props, start: draft, view, setView }}>
      <div className={css.editor}>
        <Puck config={config} data={draft.data as Data} ui={ui} viewports={viewports} overrides={overrides} dictionary={lang === "ar" ? arabic : english}
          permissions={mayEdit ? undefined : looking} height="100dvh" />
      </div>
    </Editing.Provider></GoodsContext.Provider></ShopContext.Provider></EditorLang.Provider>
  );
}
