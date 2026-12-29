"use client";
// One chat (V036, S008, I006): what was said, its files, and the field to answer. messages.tsx draws the list beside it.
import { ArrowLeft, ArrowRight, Camera, ChevronDown, FileText, Search, Send, SquarePlus, Star, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import {
  dropFile, fileAddress, filesOf, fileWords, isPicture, isWaiting, lastWords, lookUpChat, markChat, merge, misfit, nameOf, problemWords, readChat, scanWords, sendLetter, sizeWords,
  subjectWords, timeWords, uploadFile, type About, type Attachment, type Desk, type FileProblem, type Limits, type Problem,
} from "../../lib/messages";
import type { Conversation, Message, Opening, Page } from "../../lib/server/messages";
import shared from "./products.module.css";
import css from "./messages.module.css";

/** True for a business that only reads here: there is no field, so no file and no draft either. What may be sent is decided by the server. */
export const ReadOnlyChats = createContext(false);

type Upload = { key: string; source: File; done?: Attachment; problem?: FileProblem };
/** What is being written in one chat. It waits while another chat is open. `lost`: nobody knows whether it arrived, so it cannot be changed. */
export type Draft = { key: string; text: string; files: Upload[]; state: "open" | "sending" | "lost"; problem: string };
export const blank: Draft = { key: "", text: "", files: [], state: "open", problem: "" };
/** The order of the answers about one chat, and whether its star is being saved. It stands beside `pages`, because a chat can be left and
 * opened again while an answer is on its way. `show` draws the chat that is open now, `broken` with the words about the connection. */
export type Order = { asked: number; kept: number; marking: boolean; show: (broken?: boolean) => void };
type Change = (from: (draft: Draft) => Partial<Draft>) => void;

/** After one of these nothing on this page may be read any more. "denied" is one only when something was read or marked:
 * a message that is refused can also lack nothing but the right to send. */
export const stops = ["signed_out", "other_account", "messages_closed", "denied"] as const satisfies readonly Problem[];
export type Stop = typeof stops[number];

/** Does the work again and again, but only while somebody can see the page, and at once when they come back to it. */
export function useRepeat(work: () => Promise<void>, pause: number, on: boolean) {
  const newest = useRef(work);
  useEffect(() => { newest.current = work; });
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false, busy = false;
    const later = () => { clearTimeout(timer); if (!gone && !document.hidden) timer = setTimeout(run, pause); };
    async function run() {
      if (busy || document.hidden) return;
      busy = true;
      try { await newest.current(); } finally { busy = false; later(); }
    }
    const seen = () => { if (document.hidden) clearTimeout(timer); else void run(); };
    document.addEventListener("visibilitychange", seen);
    later();
    return () => { gone = true; clearTimeout(timer); document.removeEventListener("visibilitychange", seen); };
  }, [pause, on]);
}

const tones = 4;
/** The first letter of the name, always in the same colour. Nobody has a picture here. */
export function Avatar({ name, id = "", online = false }: { name: string; id?: string; online?: boolean }) {
  const tone = [...id].reduce((sum, sign) => sum + sign.charCodeAt(0), 0) % tones;
  return <span className={css.avatar} data-tone={id ? tone : undefined} aria-hidden="true">{[...name.trim()][0]?.toUpperCase()}{online && <i />}</span>;
}

export function Chat({ lang, desk, own, chat, about, opening, pages, orders, draft, change, rules, now, quote, land, onNews, onRead, onOpen, onStop, onGone, onBack }: {
  lang: Locale; desk: Desk;
  /** The name of the business that writes. */
  own: Text;
  /** Empty while there is only a subject: the first message starts the chat. */
  chat: string; about: About | null; opening: Opening | null;
  /** What was read of each chat, so that it opens at once the second time. */
  pages: Map<string, Page>; orders: Map<string, Order>;
  draft: Draft; change: Change;
  rules: { open: boolean; limits: Limits } | null;
  now: number; quote?: string;
  /** Where the keyboard goes once the chat is there. */
  land: "title" | "field" | null;
  onNews: (chat: Conversation) => void; onRead: () => void; onOpen: (chat: string) => void; onStop: (stop: Stop) => void; onGone: (chat: string) => void; onBack: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [page, setPage] = useState(pages.get(chat) ?? null);
  const [start, setStart] = useState(opening);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The last look at the server did not work, so something may be missing. */
  const [cut, setCut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [below, setBelow] = useState(false);
  const [news, setNews] = useState("");
  const [finding, setFinding] = useState(false);
  const panel = useRef<HTMLElement>(null), stream = useRef<HTMLDivElement>(null), finder = useRef<HTMLButtonElement>(null), atEnd = useRef(true), marked = useRef(0), typed = useRef(0);
  /** The server gave this chat away: an answer from before that must not bring it back. */
  const gone = useRef(false);
  const [order] = useState(() => {
    const order: Order = orders.get(chat) ?? { asked: 0, kept: 0, marking: false, show: () => {} };
    // A subject without a chat has nothing to share.
    if (chat) orders.set(chat, order);
    return order;
  });
  const [marking, setMarking] = useState(order.marking);
  useEffect(() => {
    order.show = broken => {
      setPage(pages.get(chat) ?? null);
      setMarking(order.marking);
      if (broken) setCut(true);
    };
    order.show();
    return () => { order.show = () => {}; };
  }, []);

  function fail(why: Problem, answer?: number) {
    const stop = stops.find(one => one === why);
    if (stop) return onStop(stop);
    if (why !== "missing" && answer !== undefined) {
      if (answer < order.kept) return;
      // An older answer that is still on its way must not hide that a newer look did not work.
      order.kept = answer;
    }
    if (why === "missing") {
      gone.current = true;
      pages.delete(chat);
      setPage(null);
      setStart(null);
      setNews("");
      if (chat) onGone(chat);
    }
    if (why === "failed" && (pages.has(chat) || start)) order.show(true);
    else setProblem(why);
  }
  function keep(got: Page, more?: boolean, answer?: number, reconcile = false) {
    if (gone.current) return;
    const old = pages.get(chat), stale = answer !== undefined && answer < order.kept;
    // An older answer can still contain messages, but its chat details precede the last read or favourite that counts.
    const details = stale && old ? old : got;
    // While a star is being saved, only its own answer or recovery read can settle it.
    const favorite = reconcile ? got.conversation.favorite
      : order.marking && old ? old.conversation.favorite : details.conversation.favorite;
    const conversation = { ...details.conversation, favorite };
    const known = old?.messages ?? [];
    const messages = stale ? merge(got.messages, known) : merge(known, got.messages);
    const next = { ...details, conversation, messages, more: more ?? (old ?? got).more };
    pages.set(chat, next);
    order.show();
    if (stale) return;
    if (answer !== undefined) order.kept = answer;
    setProblem(null);
    setCut(false);
    // Shown at the end of an open page is read, whatever the server still counts.
    onNews(reading() ? { ...conversation, unread: 0 } : conversation);
  }

  const reading = () => !finding && atEnd.current && !document.hidden;
  function read() {
    const open = pages.get(chat), last = open?.messages.at(-1)?.number ?? 0;
    if (!open?.conversation.unread || marked.current >= last || !reading()) return;
    marked.current = last;
    void markChat(desk, chat, { read: last }).then(({ value }) => {
      // Tried again at the next look.
      if (!value) { marked.current = 0; return; }
      const newest = pages.get(chat);
      if (newest && marked.current === last) pages.set(chat, { ...newest, conversation: { ...newest.conversation, unread: 0 } });
      onRead();
    });
  }

  async function look(reconcile = false) {
    if (!chat) {
      if (start || !about) return;
      const got = await lookUpChat(desk, about);
      if (!got.value) return fail(got.problem);
      setProblem(null);
      return got.value.conversation ? onOpen(got.value.conversation) : setStart(got.value);
    }
    const waiting = pages.get(chat)?.messages.find(isWaiting)?.number;
    // The state of a file changes after its message was read.
    if (waiting) {
      const answer = ++order.asked;
      const got = await readChat(desk, chat, { after: waiting - 1 });
      if (got.value) keep(got.value, undefined, answer);
      else if (got.problem === "missing" || stops.some(stop => stop === got.problem)) return fail(got.problem, answer);
    }
    for (let more = true; more;) {
      const last = pages.get(chat)?.messages.at(-1)?.number;
      const answer = ++order.asked;
      const got = await readChat(desk, chat, last ? { after: last } : {});
      if (!got.value) return fail(got.problem, answer);
      const arrived = last ? got.value.messages.filter(({ number, direction }) => number > last && direction === "incoming") : [];
      keep(got.value, undefined, answer, reconcile);
      if (arrived.length) setNews(arrived.map(({ text, files }) => lastWords({ text, files: files.length, direction: "incoming", at: "" }, lang)).join(" "));
      if (arrived.length && !atEnd.current) setBelow(true);
      // After a number `more` means still newer ones, otherwise older ones.
      more = !!last && got.value.more;
    }
    read();
  }
  useEffect(() => { void look(); }, []);
  useRepeat(look, 4000, !problem || problem === "failed");
  useEffect(() => {
    if (land) document.getElementById(land === "title" ? "chat-title" : "message-text")?.focus();
    // In a low window the chat is higher than the room under the shop's header.
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);

  async function earlier() {
    const first = page?.messages[0]?.number;
    if (busy || !first) return;
    setBusy(true);
    const answer = ++order.asked;
    const got = await readChat(desk, chat, { before: first });
    setBusy(false);
    if (got.value) keep(got.value, got.value.more, answer); else fail(got.problem, answer);
  }
  function scrolled() {
    // The box is drawn from its end, so there it is at 0.
    atEnd.current = Math.abs(stream.current!.scrollTop) < 60;
    if (atEnd.current) { setBelow(false); read(); }
  }
  function toEnd() {
    stream.current!.scrollTop = 0;
    stream.current!.focus({ preventScroll: true });
  }

  async function star() {
    const old = pages.get(chat)!, favorite = !old.conversation.favorite;
    const put = (favorite: boolean) => {
      const page = pages.get(chat);
      if (page) keep({ ...page, conversation: { ...page.conversation, favorite } }, undefined, ++order.asked, true);
    };
    order.marking = true;
    order.show();
    try {
      put(favorite);
      const { problem } = await markChat(desk, chat, { favorite });
      if (!problem) {
        put(favorite);
        return onRead();
      }
      if (problem === "lost") {
        // It may have been saved. Only the server knows, and it may also refuse to say.
        await look(true);
        if (pages.get(chat)?.conversation.favorite === !favorite) order.show(true);
        return onRead();
      }
      put(!favorite);
      fail(problem);
    } finally {
      order.marking = false;
      order.show();
    }
  }

  async function post() {
    const files = draft.files.flatMap(({ done }) => done ? [done.id] : []);
    if (draft.state === "sending" || !draft.text.trim() && !files.length) return;
    if (draft.files.length > files.length) return change(() => ({ problem: draft.files.some(({ problem }) => problem)
      ? t("أزل الملف الذي تعذّر رفعه، أو حاول رفعه مرة أخرى.", "Remove the file that could not be uploaded, or try it again.") : t("انتظر حتى يكتمل رفع الملفات.", "Wait until the files are uploaded.") }));
    change(() => ({ state: "sending", problem: "" }));
    const got = await sendLetter(desk, chat ? { chat } : { about: about! }, { key: draft.key, text: draft.text, files });
    if (!got.value) {
      const stop = stops.find(one => one === got.problem);
      change(() => ({ state: got.problem === "lost" ? "lost" : "open", problem: problemWords(got.problem, lang, got.fields), ...(got.problem === "conflict" && { key: crypto.randomUUID() }) }));
      return stop && stop !== "denied" ? onStop(stop) : undefined;
    }
    const { conversation, message } = got.value, last = { text: message.text, files: message.files.length, direction: message.direction, at: message.at };
    change(() => ({ ...blank, key: crypto.randomUUID() }));
    if (!chat) {
      const { subject, counterparty, canSend } = start!;
      pages.set(conversation, { conversation: { id: conversation, subject, counterparty, unread: 0, favorite: false, last }, messages: [message], more: message.number > 1, canSend, online: false, typing: false });
      return onOpen(conversation);
    }
    atEnd.current = true;
    if (stream.current) stream.current.scrollTop = 0;
    const old = pages.get(chat);
    if (!old) return;
    // Somebody else of this business may have written meanwhile: then the next look brings what is between.
    if (message.number > (old.messages.at(-1)?.number ?? 0) + 1) return void look();
    keep({ ...old, messages: [message], conversation: { ...old.conversation, last } });
  }
  function write(text: string) {
    change(() => ({ text, problem: "" }));
    if (!chat || !text || Date.now() - typed.current < 4000) return;
    typed.current = Date.now();
    void markChat(desk, chat, { typing: true });
  }

  const who = page?.conversation ?? start, name = who ? nameOf(who.counterparty, lang) : "", subject = who ? subjectWords(who.subject, lang) : "";
  const readOnly = useContext(ReadOnlyChats), canSend = !readOnly && (page ?? start)?.canSend, messages = page?.messages ?? [], Back = lang === "ar" ? ArrowRight : ArrowLeft;
  return (
    <section className={css.panel} ref={panel} aria-labelledby="chat-title">
      <header className={css.top}>
        <button type="button" className={css.back} onClick={onBack}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("العودة إلى المحادثات", "Back to the chats")}</span></button>
        {who && <Avatar name={name} id={chat || about?.id} online={page?.online} />}
        <div className={css.who}>
          <h2 id="chat-title" tabIndex={-1}><bdi>{name || t("محادثة", "Chat")}</bdi></h2>
          <p>{[subject && <bdi key="s">{subject.split(/(\S+-\S+)/).map((part, i) => i % 2 ? <span key={i} className={css.whole}>{part}</span> : part)}</bdi>, page?.online && <span key="o">{t("متصل الآن", "Online now")}</span>].filter(Boolean).flatMap((part, i) => i ? [" · ", part] : [part])}</p>
        </div>
        {quote && (page || about) && <a className={css.quote} href={quote}><SquarePlus size={18} strokeWidth={1.5} aria-hidden="true" /><span>{t("إنشاء عرض سعر", "Create a quote")}</span></a>}
        {page && <>
          <button type="button" className={css.tool} ref={finder} aria-expanded={finding} onClick={() => { atEnd.current = true; setFinding(!finding); }}>
            <Search size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("البحث في هذه المحادثة", "Search this chat")}</span></button>
          <button type="button" className={css.tool} aria-pressed={page.conversation.favorite} disabled={marking} onClick={() => void star()}>
            <Star size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("محادثة مفضلة", "Favourite chat")}</span></button>
        </>}
      </header>
      <p className="spoken" role="status">{news && t(`رسالة جديدة: ${news}`, `New message: ${news}`)}</p>

      {problem ? (
        <div className={css.nothing}><p role="alert">{problemWords(problem, lang)}</p>
          {problem === "failed" && <button type="button" onClick={() => void look()}>{t("حاول مرة أخرى", "Try again")}</button>}</div>
      ) : !who ? <div className={css.nothing}><p role="status">{t("جارٍ التحميل…", "Loading…")}</p></div>
        : finding ? <Found {...{ lang, desk, chat, own, name, now }} close={() => { setFinding(false); finder.current?.focus(); }} fail={fail} /> : <>
          {cut && <p className={css.cut} role="alert">{t("انقطع الاتصال. قد تنقصك رسائل جديدة، ونحاول الآن من جديد.", "The connection is broken. New messages may be missing. We keep trying.")}</p>}
          <div className={css.stream} ref={stream} role="region" aria-label={t("الرسائل", "Messages")} tabIndex={0} onScroll={scrolled}>
            <div>
              {page?.more && <button type="button" className={css.earlier} aria-disabled={busy || undefined} onClick={() => void earlier()}>{busy ? t("جارٍ التحميل…", "Loading…") : t("رسائل أقدم", "Earlier messages")}</button>}
              {!messages.length && <p className={css.first}>{t("اكتب رسالتك الأولى.", "Write your first message.")}</p>}
              <Said {...{ lang, desk, messages, own, name, now }} id={chat} />
              {page?.typing && <p className={css.typing}>{t("جارٍ الكتابة…", "Typing…")}</p>}
            </div>
          </div>
          {below && <button type="button" className={css.below} onClick={toEnd}><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />{t("رسالة جديدة", "New message")}</button>}
          {canSend ? <Composer {...{ lang, desk, draft, change, rules, write }} name={name} post={() => void post()} />
            : <p className={css.closed}>{chat ? t("يمكنك قراءة هذه المحادثة فقط.", "You can only read this chat.") : problemWords("denied", lang)}</p>}
        </>}
    </section>
  );
}

function Said({ lang, desk, messages, own, name, id, now }: { lang: Locale; desk: Desk; messages: Message[]; own: Text; name: string; id: string; now: number }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <ol className={css.messages}>
      {messages.map((message, i) => {
        const mine = message.direction === "outgoing", first = messages[i - 1]?.direction !== message.direction;
        return (
          <li key={message.number} className={mine ? css.said + " " + css.mine : css.said}>
            {first ? <Avatar name={mine ? own[lang] : name} id={mine ? "" : id} /> : <span className={css.space} />}
            <div>
              <span className="spoken">{mine ? t("أنت:", "You:") : t("الطرف الآخر:", "Them:")}</span>
              {message.text && <p className={css.bubble} dir="auto">{message.text}</p>}
              {message.files.length > 0 && <ul className={css.files}>{filesOf(message).map(file => <li key={file.id}><Piece {...{ lang, desk, file }} /></li>)}</ul>}
              <time dateTime={message.at}>{timeWords(message.at, now, lang)}</time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** A file in a message. It opens in a tab of its own, once the virus check has let it through. */
function Piece({ lang, desk, file }: { lang: Locale; desk: Desk; file: Attachment }) {
  const wait = scanWords(file, lang), opens = <span className="spoken">{lang === "ar" ? " (تُفتح في علامة تبويب جديدة)" : " (opens in a new tab)"}</span>;
  if (!wait && isPicture(file)) return <a className={css.picture} href={fileAddress(desk, file)} target="_blank" rel="noopener"><img src={fileAddress(desk, file)} alt={file.name} loading="lazy" />{opens}</a>;
  const inside = <><FileText size={20} strokeWidth={1.25} aria-hidden="true" /><span><bdi>{file.name}</bdi><small>{wait ?? <bdi>{sizeWords(file.bytes)}</bdi>}</small></span></>;
  return wait ? <span className={css.file} data-refused={file.scan === "refused" || undefined}>{inside}</span>
    : <a className={css.file} href={fileAddress(desk, file)} target="_blank" rel="noopener">{inside}{opens}</a>;
}

/** The messages that say the words, in place of the whole chat. */
function Found({ lang, desk, chat, own, name, now, close, fail }: {
  lang: Locale; desk: Desk; chat: string; own: Text; name: string; now: number; close: () => void; fail: (problem: Problem) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [words, setWords] = useState(""), [found, setFound] = useState<{ find: string; messages: Message[]; more: boolean } | null>(null);
  const [lost, setLost] = useState(false);
  const turn = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined), field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); return () => { clearTimeout(timer.current); turn.current++; }; }, []);

  async function find(value: string, before?: number) {
    clearTimeout(timer.current);
    const mine = ++turn.current, find = value.trim();
    setLost(false);
    if (!find) return setFound(null);
    const got = await readChat(desk, chat, { find, before });
    if (mine !== turn.current) return;
    if (!got.value) return got.problem === "failed" ? setLost(true) : fail(got.problem);
    const { messages, more } = got.value;
    setFound(old => ({ find, more, messages: before ? merge(old?.messages ?? [], messages) : messages }));
  }
  function type(value: string) {
    setWords(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void find(value), 400);
  }
  return (
    <>
      <form className={css.finder} role="search" onSubmit={event => { event.preventDefault(); void find(words); }} onKeyDown={event => { if (event.key === "Escape") close(); }}>
        <label className={shared.find}><Search size={18} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("كلمات في هذه المحادثة", "Words in this chat")}</span>
          <input ref={field} type="search" enterKeyHint="search" maxLength={100} placeholder={t("ابحث في هذه المحادثة", "Search this chat")} value={words} onChange={event => type(event.target.value)} /></label>
        <button type="button" className={css.tool} onClick={close}><X size={20} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("إغلاق البحث", "Close the search")}</span></button>
      </form>
      <p className={css.count} role="status">{lost ? t("تعذّر البحث الآن. حاول مرة أخرى.", "The search did not work just now. Try again.") : !found ? ""
        : !found.messages.length ? t("لا رسالة تقول ذلك.", "No message says that.") : t(`الرسائل المطابقة: ${found.messages.length}${found.more ? "+" : ""}`, `Messages found: ${found.messages.length}${found.more ? "+" : ""}`)}</p>
      <div className={css.stream} role="region" aria-label={t("نتائج البحث", "Search results")} tabIndex={0}>
        <div>
          {found?.more && <button type="button" className={css.earlier} onClick={() => void find(found.find, found.messages[0]!.number)}>{t("نتائج أقدم", "Earlier results")}</button>}
          {found && <Said {...{ lang, desk, own, name, now }} id={chat} messages={found.messages} />}
        </div>
      </div>
    </>
  );
}

/** The files that were taken out while they were still on their way. */
const dropped = new Set<string>();
/** Trying again changes nothing about these. */
const misfits: readonly FileProblem[] = ["too_large", "wrong_type", "empty"];
/** One file after the other, whatever chat is open. */
let line: Promise<void> = Promise.resolve();

function Composer({ lang, desk, draft, change, rules, name, write, post }: {
  lang: Locale; desk: Desk; draft: Draft; change: Change; rules: { open: boolean; limits: Limits } | null; name: string; write: (text: string) => void; post: () => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const field = useRef<HTMLTextAreaElement>(null), any = useRef<HTMLInputElement>(null), pictures = useRef<HTMLInputElement>(null);
  const locked = draft.state !== "open", empty = !draft.text.trim() && !draft.files.length, limits = rules?.limits;
  const [review, setReview] = useState(false), [cancelled, setCancelled] = useState(false);
  const title = useRef<HTMLHeadingElement>(null), reviewed = useRef(false);
  /** Only a draft that nobody has sent yet can be reviewed or cancelled. */
  const ready = !locked && !empty, reviewing = review && ready;
  useEffect(() => {
    if (reviewing) title.current?.focus();
    // The field is hidden during the review, so it can only take the keyboard back once it is drawn again.
    else if (reviewed.current) field.current?.focus();
    reviewed.current = reviewing;
  }, [reviewing]);

  const put = (key: string, news: Partial<Upload>) => change(({ files }) => ({ files: files.map(file => file.key === key ? { ...file, ...news } : file), problem: "" }));
  function upload({ key, source }: Upload) {
    put(key, { problem: undefined });
    line = line.then(async () => {
      if (dropped.has(key)) return;
      const got = await uploadFile(desk, key, source);
      if (!("file" in got)) put(key, { problem: got.problem });
      else if (dropped.has(key)) await dropFile(desk, got.file);
      else put(key, { done: got.file });
    });
  }
  function add(input: HTMLInputElement) {
    const chosen = [...input.files ?? []], room = Math.max(0, (limits!.maxFiles ?? Infinity) - draft.files.length);
    // The same file can be chosen again after it was taken out.
    input.value = "";
    setCancelled(false);
    const taken = chosen.slice(0, room).map((source): Upload => ({ key: crypto.randomUUID(), source, problem: misfit(source, limits!) ?? undefined }));
    change(({ files }) => ({ files: [...files, ...taken], problem: chosen.length > room ? t(`يمكن إرسال ${limits!.maxFiles} ملفات في الرسالة الواحدة.`, `One message can carry ${limits!.maxFiles} files.`) : "" }));
    for (const file of taken) if (!file.problem) upload(file);
    field.current?.focus();
  }
  function drop({ key, done }: Upload) {
    dropped.add(key);
    if (done) void dropFile(desk, done);
  }
  /** The whole draft goes, with the files that were already uploaded for it. A later message gets a key of its own. */
  function cancel() {
    draft.files.forEach(drop);
    change(() => ({ ...blank, key: crypto.randomUUID() }));
    setReview(false);
    setCancelled(true);
    field.current?.focus();
  }
  function remove(file: Upload) {
    const { key } = file;
    drop(file);
    change(({ files }) => ({ files: files.filter(file => file.key !== key), problem: "" }));
    field.current?.focus();
  }
  const attach = (input: React.RefObject<HTMLInputElement | null>, Icon: typeof FileText, words: string, accept: string[], camera = false) => <>
    <input ref={input} type="file" hidden multiple={!camera} accept={accept.join(",")} {...(camera && { capture: "environment" as const })} onChange={event => add(event.target)} />
    <button type="button" className={css.attach} disabled={!rules?.open || locked} onClick={() => input.current!.click()}><Icon size={24} strokeWidth={1.25} aria-hidden="true" /><span className="spoken">{words}</span></button>
  </>;

  return (
    <form className={css.composer} onSubmit={event => { event.preventDefault(); setReview(false); post(); field.current?.focus(); }}>
      {reviewing && (
        <section className={css.review} aria-labelledby="message-review-title" onKeyDown={event => { if (event.key === "Escape") setReview(false); }}>
          <h3 id="message-review-title" ref={title} tabIndex={-1}>{t("مراجعة قبل الإرسال", "Review before sending")}</h3>
          <p>{t("إلى: ", "To: ")}<bdi>{name}</bdi></p>
          {draft.text.trim() && <div id="message-review-text" role="group" aria-label={t("نص الرسالة", "Message text")} tabIndex={0} dir="auto">{draft.text}</div>}
          <div className={css.choices}>
            <button type="submit" className={css.go}>{t("إرسال", "Send")}</button>
            <button type="button" onClick={() => setReview(false)}>{t("متابعة الكتابة", "Keep writing")}</button>
            <button type="button" onClick={cancel}>{t("إلغاء المسودة", "Cancel draft")}</button>
          </div>
        </section>
      )}
      {draft.files.length > 0 && (
        <ul className={css.uploads}>
          {draft.files.map(file => (
            <li key={file.key} data-refused={!!file.problem || undefined}>
              <FileText size={20} strokeWidth={1.25} aria-hidden="true" />
              <span><bdi>{file.source.name}</bdi><small role={file.problem && "alert"}>{file.problem ? fileWords(file.problem, lang, limits!) : file.done ? <bdi>{sizeWords(file.source.size)}</bdi> : t("جارٍ الرفع…", "Uploading…")}</small></span>
              {file.problem && !misfits.includes(file.problem) && <button type="button" className={css.again} disabled={locked} onClick={() => upload(file)}>{t("حاول مرة أخرى", "Try again")}</button>}
              <button type="button" className={css.out} disabled={locked} onClick={() => remove(file)}><X size={16} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("إزالة ", "Remove ")}<bdi>{file.source.name}</bdi></span></button>
            </li>
          ))}
        </ul>
      )}
      <div className={css.box} hidden={reviewing}>
        {attach(any, FileText, t("إرفاق ملفات", "Attach files"), limits?.mediaTypes ?? [])}
        {attach(pictures, Camera, t("إرفاق صورة", "Attach a picture"), limits?.mediaTypes.filter(type => type.startsWith("image/")) ?? [], true)}
        <textarea ref={field} id="message-text" rows={1} dir="auto" aria-label={t(`رسالتك إلى ${name}`, `Your message to ${name}`)} aria-describedby="message-keys message-problem" placeholder={t("اكتب رسالتك…", "Write your message…")}
          readOnly={locked} value={draft.text} onChange={event => { setCancelled(false); write(event.target.value); }}
          onKeyDown={event => {
            // On a phone the key makes a new line, because Shift is far away there.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || matchMedia("(pointer: coarse)").matches) return;
            event.preventDefault();
            // A key held on "Keep writing" goes on in this field. Only a press of its own sends.
            if (!event.repeat) event.currentTarget.form!.requestSubmit();
          }} />
        <button type="submit" className={css.send} aria-disabled={empty || draft.state === "sending" || undefined}><Send size={22} strokeWidth={1.25} aria-hidden="true" /><span className="spoken">{draft.state === "sending" ? t("جارٍ الإرسال…", "Sending…") : draft.state === "lost" ? t("إرسال مرة أخرى", "Send again") : t("إرسال", "Send")}</span></button>
      </div>
      {ready && !reviewing && (
        <div className={css.choices}>
          <button type="button" onClick={() => setReview(true)}>{t("مراجعة الرسالة", "Review message")}</button>
          <button type="button" onClick={cancel}>{t("إلغاء المسودة", "Cancel draft")}</button>
        </div>
      )}
      <p className={css.cancelled} id="message-draft-status" role="status">{cancelled && empty && t("أُلغيت المسودة. لم يُرسل شيء.", "Draft cancelled. Nothing was sent.")}</p>
      <p className="spoken" id="message-keys">{t("مفتاح الإدخال يرسل، ومع Shift يبدأ سطرًا جديدًا.", "Enter sends. Shift and Enter start a new line.")}</p>
      <div className={css.under} id="message-problem">
        {draft.problem ? <p role="alert">{draft.problem}</p> : rules && !rules.open && <p className={css.hint}>{fileWords("closed", lang, rules.limits)}</p>}
        {draft.state === "lost" && <button type="submit" className={css.again}>{t("حاول مرة أخرى", "Try again")}</button>}
      </div>
    </form>
  );
}
