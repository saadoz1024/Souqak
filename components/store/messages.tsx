"use client";
// The chats of a business (V036, S008, I006). The address says which chat is open beside the list, so Back and a reload keep it.
import { MessageCircle, Search } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import {
  chatAddress, lastWords, listChats, nameOf, problemWords, readAddress, readFileRules, renew, shows, subjectWords, touch, unreadWords,
  type ChatAddress, type Desk, type Limits, type Problem, type Show,
} from "../../lib/messages";
import type { Conversation, List, Opening, Page } from "../../lib/server/messages";
import { Avatar, blank, Chat, ReadOnlyChats, stops, useRepeat, type Draft, type Order, type Stop } from "./message-chat";
import { moved } from "./question";
import shared from "./products.module.css";
import css from "./messages.module.css";

const showWords: Record<Show, readonly [ar: string, en: string]> = { all: ["الكل", "All"], unread: ["غير مقروء", "Unread"], favorite: ["المفضلة", "Favourites"] };
/** The list alone, then the chat alone: the same width as in messages.module.css. */
const narrow = "(max-width: 760px)";
const nothing: List = { conversations: [], next: null, counts: { all: 0, unread: 0, favorite: 0, messages: 0 } };
/** With a modifier the browser opens a tab or a window of its own. */
const plain = (event: React.MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export type MessagesProps = {
  lang: Locale; desk: Desk;
  /** This page without a store, and the name of the business that writes. */
  path: string; own: Text;
  address: ChatAddress; list: List; page: Page | null; opening: Opening | null;
  /** When the server read all this, so that both draw the same times. */
  now: number;
  /** Where "Create a quote" leads. Without it there is no such button. */
  quote?: string;
};

export function Messages({ lang, desk, path, own, address: first, list: given, page, opening: begun, now: drawn, quote }: MessagesProps) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const readOnly = useContext(ReadOnlyChats);
  const [address, setAddress] = useState(first), [words, setWords] = useState(first.find);
  const [list, setList] = useState(given), [now, setNow] = useState(drawn);
  const [waiting, setWaiting] = useState(false), [problem, setProblem] = useState<Problem | null>(null), [stopped, setStopped] = useState<Stop | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}), [rules, setRules] = useState<{ open: boolean; limits: Limits } | null>(null);
  const [opening, setOpening] = useState(begun), [pages, setPages] = useState(() => new Map<string, Page>(page ? [[first.chat, page]] : []));
  // What an answer that comes later has to go by, not what was drawn when it was asked for.
  const here = useRef(first), turn = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef(0), kept = useRef(0);
  /** The turn whose own list is drawn. Until one of its answers is there, the rows still belong to the list before. */
  const listed = useRef(0), orders = useRef(new Map<string, Order>());
  const land = useRef<"title" | "field" | null>(null), rows = useRef<HTMLUListElement>(null), focus = useRef("");
  /** Set at once, while the drawing follows. `room`: the pages that count. A chat drawn before the stop writes into the old ones. */
  const ended = useRef(false), room = useRef(pages);

  /** The server lets nobody read here now. What was read goes away, and an answer that is still on its way changes nothing. */
  function stop(why: Stop) {
    ended.current = true;
    turn.current++;
    clearTimeout(timer.current);
    room.current = new Map();
    orders.current = new Map();
    setPages(room.current);
    setList(nothing);
    setOpening(null);
    setWaiting(false);
    setProblem(null);
    // After signing in again somebody goes on writing. Nothing else comes back here.
    if (why !== "signed_out") setDrafts({});
    setStopped(why);
  }
  const live = <T extends unknown[]>(work: (...given: T) => void) => (...given: T) => { if (pages === room.current) work(...given); };
  /** Even an older refusal can stop the inbox. Otherwise the newest answer counts, also when it says that something did not work. */
  function fail(why: Problem, answer: number, mine: number) {
    const end = stops.find(one => one === why);
    if (end) return stop(end);
    if (mine !== turn.current || answer < kept.current) return;
    kept.current = answer;
    setProblem(why);
  }
  /** `anew`: another list was chosen. Otherwise the same one once more. `again`: somebody wants to go on after a stop. */
  async function read(anew = false, again = false) {
    if (ended.current && !again) return;
    const mine = anew ? ++turn.current : turn.current, inbox = room.current, { show, find } = here.current;
    const answer = ++asked.current;
    if (anew) setWaiting(true);
    const got = await listChats(desk, { show, find });
    if (inbox !== room.current) return;
    const first = listed.current !== mine, stale = answer < kept.current;
    // Once the list is there, "waiting" can only belong to the older chats that somebody asked for.
    if (mine === turn.current && first && (anew || got.value)) setWaiting(false);
    if (!got.value) return fail(got.problem, answer, mine);
    if (mine !== turn.current) return;
    // Older list data cannot replace a newer count. But rows of the list before are worse, so there only the words of a newer failure stay.
    if (stale && !first) return;
    listed.current = mine;
    ended.current = false;
    setStopped(null);
    if (!stale) {
      kept.current = answer;
      setProblem(null);
    }
    setNow(Date.now());
    // Whichever read of this turn answers first replaces the rows. The ones after it renew them.
    setList(old => first ? got.value : renew(old, got.value, here.current.chat));
  }
  useRepeat(read, 15_000, !stopped);

  function arrive(next: ChatAddress) {
    const { show, find, chat } = here.current;
    here.current = next;
    setAddress(next);
    if (show !== next.show || find !== next.find) void read(true);
    // The chat that was open stayed in this list although it was read or lost its star. Now it may go.
    else if (next.show !== "all" && chat && chat !== next.chat) void read();
  }
  function go(change: Partial<ChatAddress>, replace = false) {
    clearTimeout(timer.current);
    const next = { ...here.current, ...change };
    history[replace ? "replaceState" : "pushState"](null, "", chatAddress(path, desk.business, next));
    arrive(next);
  }
  useEffect(() => {
    const back = () => {
      if (location.pathname !== path) return;
      const next = readAddress(new URLSearchParams(location.search));
      clearTimeout(timer.current);
      land.current = null;
      setWords(next.find);
      arrive(next);
    };
    addEventListener("popstate", back);
    return () => { removeEventListener("popstate", back); clearTimeout(timer.current); };
  }, []);
  // Asked once more with the next chat if it did not work.
  useEffect(() => {
    if (readOnly || rules || stopped || !address.chat && !address.about) return;
    void readFileRules(desk).then(({ value }) => { if (value) setRules(value); });
  }, [address, stopped]);

  // A new message moves its chat up: the press that was on its way must not open another one.
  const order = list.conversations.map(({ id }) => id).join();
  const known = useRef(order);
  useLayoutEffect(() => {
    if (known.current !== order) moved(rows.current);
    known.current = order;
    if (!focus.current) return;
    rows.current?.querySelector<HTMLElement>(`[data-chat="${focus.current}"]`)?.focus();
    focus.current = "";
  }, [order, address]);

  function open(chat: string) {
    land.current = matchMedia(narrow).matches ? "title" : null;
    go({ chat, about: null });
  }
  function close() {
    focus.current = address.chat;
    go({ chat: "", about: null });
  }
  /** The first message made a chat out of a subject, or there was one already. */
  function started(chat: string) {
    land.current = pages.has(chat) ? "field" : null;
    go({ chat, about: null }, true);
    void read();
  }
  /** One chat is no longer theirs. The list is read anew, because one on its way may still have it. */
  function gone(chat: string) {
    setList(old => ({ ...old, conversations: old.conversations.filter(({ id }) => id !== chat) }));
    void read(true);
  }
  function type(value: string) {
    setWords(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ find: value.trim() }, true), 400);
  }
  async function more() {
    if (waiting || !list.next) return;
    const mine = turn.current, inbox = room.current, { show, find } = here.current;
    const answer = ++asked.current;
    setWaiting(true);
    const got = await listChats(desk, { show, find, before: list.next });
    if (inbox !== room.current) return;
    if (mine === turn.current) setWaiting(false);
    if (!got.value) return fail(got.problem, answer, mine);
    if (mine !== turn.current) return;
    const { conversations, next } = got.value, there = new Set(list.conversations.map(({ id }) => id));
    focus.current = conversations.find(({ id }) => !there.has(id))?.id ?? "";
    setList(old => ({ ...old, next, conversations: [...old.conversations, ...conversations.filter(({ id }) => !old.conversations.some(chat => chat.id === id))] }));
  }

  const { chat, about, show, find } = address, name = chat || (about ? about.kind + " " + about.id : "");
  const change = (from: (draft: Draft) => Partial<Draft>) => setDrafts(all => {
    const old = all[name] ?? { ...blank, key: crypto.randomUUID() };
    return { ...all, [name]: { ...old, ...from(old) } };
  });
  const names = list.conversations.map(({ counterparty }) => nameOf(counterparty, lang));

  // Another account reads this now, or nobody may.
  if (stopped && stopped !== "signed_out") return <MessagesNotice lang={lang} words={problemWords(stopped, lang)} again={stopped === "other_account"} sudden />;
  if (stopped) return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{t("الدردشات", "Chats")}</h1></div>
      <div className={shared.closed + " " + css.ended} role="alert"><p>{problemWords(problem ?? stopped, lang)}</p>
        <button type="button" aria-disabled={waiting || undefined} onClick={() => { if (!waiting) void read(true, true); }}>{t("حاول مرة أخرى", "Try again")}</button></div>
    </div>
  );
  return (
    <div className={shared.page + " " + css.page} data-open={name ? "" : undefined}>
      <div className={shared.head + " " + css.head}><div><h1>{t("الدردشات", "Chats")}</h1><p role="status">{unreadWords(list.counts.messages, lang)}</p></div></div>
      <div className={css.columns}>
        <section className={css.side} aria-label={t("قائمة المحادثات", "List of chats")}>
          <form role="search" onSubmit={event => { event.preventDefault(); go({ find: words.trim() }, true); }}>
            <label className={shared.find}><Search size={18} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("بحث في المحادثات", "Search conversations")}</span>
              <input type="search" enterKeyHint="search" maxLength={100} placeholder={t("بحث…", "Search…")} value={words} onChange={event => type(event.target.value)} /></label>
          </form>
          <nav className={css.tabs} aria-label={t("أي المحادثات", "Which chats")}>
            {shows.map(one => (
              <a key={one} href={chatAddress(path, desk.business, address, { show: one })} aria-current={one === show ? "page" : undefined}
                onClick={event => { if (plain(event)) { event.preventDefault(); go({ show: one }); } }}>{t(...showWords[one])} <b>({list.counts[one]})</b></a>
            ))}
          </nav>
          <div className={css.scroll} aria-busy={waiting || undefined}>
            {problem && <div className={css.nothing}><p role="alert">{problemWords(problem, lang)}</p><button type="button" onClick={() => void read(true)}>{t("حاول مرة أخرى", "Try again")}</button></div>}
            <ul className={css.chats} ref={rows}>
              {list.conversations.map((one, i) => (
                <li key={one.id}>
                  <a className={css.chat} data-chat={one.id} href={chatAddress(path, desk.business, address, { chat: one.id, about: null })} aria-current={one.id === chat ? "true" : undefined}
                    onClick={event => { if (plain(event)) { event.preventDefault(); if (one.id !== chat) open(one.id); } }}>
                    <Avatar name={names[i]!} id={one.id} />
                    <span className={css.words}><bdi>{names[i]}</bdi>
                      {/* Two chats with the same name are told apart by what they are about. */}
                      {names.indexOf(names[i]!) !== names.lastIndexOf(names[i]!) && <small>{subjectWords(one.subject, lang)}</small>}
                      <span className={css.last}><bdi>{lastWords(one.last, lang)}</bdi></span></span>
                    {one.unread > 0 && <span className={css.badge}><span className="spoken">{t("غير مقروءة:", "Unread:")} </span>{one.unread}</span>}
                  </a>
                </li>
              ))}
            </ul>
            {!list.conversations.length && !problem && <p className={css.none}>{find ? t("لا محادثة بهذه الكلمات.", "No chat has these words.")
              : show === "unread" ? t("قرأت كل رسائلك.", "You have read everything.")
                : show === "favorite" ? t("لا محادثات مفضلة بعد. اضغط النجمة في محادثة لتضيفها.", "No favourite chats yet. Press the star in a chat to add it.")
                  : t("لا محادثات بعد. تظهر الرسائل الجديدة هنا وحدها.", "No chats yet. New messages appear here by themselves.")}</p>}
            {list.next && <button type="button" className={css.earlier} aria-disabled={waiting || undefined} onClick={() => void more()}>{waiting ? t("جارٍ التحميل…", "Loading…") : t("محادثات أقدم", "Earlier chats")}</button>}
          </div>
        </section>
        {name ? <Chat key={name} {...{ lang, desk, own, chat, about, pages, rules, now, change }} orders={orders.current} opening={about && opening} draft={drafts[name] ?? blank} quote={quote} land={land.current}
          onNews={live((one: Conversation) => setList(old => old.conversations.some(({ id }) => id === one.id) ? { ...old, conversations: touch(old.conversations, one) } : old))}
          onRead={live(() => void read())} onOpen={live(started)} onStop={live(stop)} onGone={live(gone)} onBack={close} />
          : <section className={css.panel + " " + css.idle} aria-label={t("محادثة", "Chat")}><MessageCircle size={32} strokeWidth={1.25} aria-hidden="true" />
            <p>{list.counts.all ? t("اختر محادثة لتقرأها.", "Choose a chat to read it.") : t("ستظهر رسائلك هنا.", "Your messages will appear here.")}</p></section>}
      </div>
    </div>
  );
}

/** In place of the chats: they are not open here, may not be read, or could not be read. `sudden`: it takes the place of open chats.
 * `dashboard`: the address of the dashboard that leads back, in the place of the home page. */
export function MessagesNotice({ lang, words, again = false, sudden = again, dashboard }: { lang: Locale; words: string; again?: boolean; sudden?: boolean; dashboard?: string }) {
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{lang === "ar" ? "الدردشات" : "Chats"}</h1></div>
      <div className={shared.notice}>
        <p role={sudden ? "alert" : undefined}>{words}</p>
        {again ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{lang === "ar" ? "حمّل الصفحة من جديد" : "Load the page again"}</a>
          : dashboard ? <a href={dashboard}>{lang === "ar" ? "العودة إلى اللوحة" : "Back to dashboard"}</a>
          : <a href="/">{lang === "ar" ? "العودة إلى الصفحة الرئيسية" : "Back to the home page"}</a>}
      </div>
    </div>
  );
}
