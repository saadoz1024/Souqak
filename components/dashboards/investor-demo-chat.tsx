"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight, Link2, MoreHorizontal, Plus, Search, Send, Smile } from "lucide-react";
import { InvestorDemoChatAvatar, investorDemoChatSourceClasses as source } from "./investor-demo-chat-presentation";
import type { InvestorDemoLanguage } from "./investor-demo-shell";
import styles from "./investor-demo-chat.module.css";

const filters = ["all", "unread", "favorites"] as const;
type Filter = (typeof filters)[number];
type LocalizedText = Record<InvestorDemoLanguage, string>;

const text = {
  ar: {
    title: "الدردشات", list: "قائمة الدردشات", detail: "تفاصيل الدردشة", search: "بحث…", all: "الكل", unread: "غير مقروء",
    favorites: "المفضلة", empty: "لا توجد دردشات مطابقة", choose: "اختر دردشة لقراءتها",
    summaryOnly: "يتوفر ملخص هذه الدردشة فقط.",
    checking: "جارٍ التحقق من إمكانية عرض الدردشات…", denied: "لا يمكنك عرض الدردشات.",
    failed: "تعذّر التحقق من إمكانية عرض الدردشات.", retry: "إعادة المحاولة",
    back: "العودة إلى الدردشات", online: "متصل الآن", typing: "جارٍ الكتابة…", composer: "اكتب رسالتك…",
    disabled: "إرسال الرسائل غير متاح في العرض التجريبي.", send: "إرسال", attach: "إرفاق رابط",
    add: "إضافة مرفق", emoji: "الرموز التعبيرية", more: "خيارات الدردشة",
    unreadCount: (count: number) => `دردشات غير مقروءة: ${count}`,
    unreadMessages: (count: number) => `الرسائل غير المقروءة: ${count}`,
  },
  en: {
    title: "Chats", list: "Conversations", detail: "Conversation details", search: "Search…", all: "All", unread: "Unread",
    favorites: "Favorites", empty: "No matching conversations", choose: "Select a conversation to read it",
    summaryOnly: "Only the summary is available for this conversation.",
    checking: "Checking access to conversations…", denied: "You can’t view conversations.",
    failed: "Couldn’t check access to conversations.", retry: "Retry",
    back: "Back to conversations", online: "Online now", typing: "Typing…", composer: "Write your message…",
    disabled: "Messaging is unavailable in this demo.", send: "Send", attach: "Attach link",
    add: "Add attachment", emoji: "Emoji", more: "Conversation options",
    unreadCount: (count: number) => `Unread conversations: ${count}`,
    unreadMessages: (count: number) => `Unread messages: ${count}`,
  },
};

const threads: readonly {
  id: string;
  name: LocalizedText;
  summary: LocalizedText;
  unread: number;
  favorite?: true;
  initial?: string;
}[] = [
  { id: "loom", name: { ar: "متجر النول التجريبي", en: "Loom Demo Store" }, summary: { ar: "شكرًا، سأراجع الملخص.", en: "Thanks, I’ll review the summary." }, unread: 0, favorite: true },
  { id: "paper", name: { ar: "متجر الورق التجريبي", en: "Paper Demo Store" }, summary: { ar: "هل يشمل الملخص الشهر الماضي؟", en: "Does the summary cover last month?" }, unread: 2, initial: "P" },
  { id: "clay", name: { ar: "متجر الطين التجريبي", en: "Clay Demo Store" }, summary: { ar: "أصبح وصف المنتجات التجريبية جاهزًا.", en: "The demo product description is ready." }, unread: 1 },
  { id: "linen", name: { ar: "متجر الكتان التجريبي", en: "Linen Demo Store" }, summary: { ar: "شكرًا على مراجعة البيانات.", en: "Thanks for reviewing the data." }, unread: 0, initial: "L" },
  { id: "grain", name: { ar: "متجر الحبوب التجريبي", en: "Grain Demo Store" }, summary: { ar: "هل يمكن مقارنة الفترتين؟", en: "Can we compare the two periods?" }, unread: 0 },
  { id: "glass", name: { ar: "متجر الزجاج التجريبي", en: "Glass Demo Store" }, summary: { ar: "الملخص التجريبي متاح للقراءة.", en: "The demo summary is available to read." }, unread: 4 },
  { id: "ink", name: { ar: "متجر الحبر التجريبي", en: "Ink Demo Store" }, summary: { ar: "أشكرك على التوضيح.", en: "Thanks for explaining." }, unread: 3, initial: "I" },
  { id: "wood", name: { ar: "متجر الخشب التجريبي", en: "Wood Demo Store" }, summary: { ar: "أتطلع إلى مراجعة بيانات العرض.", en: "I look forward to reviewing the demo data." }, unread: 0 },
  { id: "reed", name: { ar: "متجر القصب التجريبي", en: "Reed Demo Store" }, summary: { ar: "كانت المقارنة واضحة.", en: "The comparison was clear." }, unread: 0 },
];

const selectedMessages = [
  { side: "store", time: "10:28", body: {
    ar: "مرحبًا، أود مراجعة ملخص المتجر التجريبي. هل يمكن أن نبدأ بعدد الطلبات وقيمتها خلال الفترة المعروضة؟\n\nيساعدني تحديد الفترة على قراءة المقارنة.",
    en: "Hello, I’d like to review the demo store summary. Can we start with the order count and order value for the period shown?\n\nKnowing the period helps me read the comparison.",
  } },
  { side: "investor", time: "10:32", body: {
    ar: "نعم. يتضمن ملخص العرض عدد الطلبات وقيمتها، وتظهر الفترة بجانب الأرقام. يمكن مراجعة المتجرين في شاشة المقارنة.",
    en: "Yes. The demo summary includes order count and order value, with the period next to the figures. Both stores can be reviewed in the comparison view.",
  } },
  { side: "store", time: "10:33", body: threads[0].summary },
] as const;

type ChatProps = { lang: InvestorDemoLanguage; brandArtwork?: string };
type Access = "loading" | "ready" | "checking" | "denied" | "failed";

export function InvestorDemoChat({ lang, brandArtwork, session }: ChatProps & { session: string }) {
  const copy = text[lang];
  const [access, setAccess] = useState<Access>("loading");
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    let pending: AbortController | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let deadline = Infinity;
    let denied = false;
    function revoke() {
      denied = true;
      pending?.abort();
      window.clearTimeout(expiry);
      setAccess("denied");
    }
    async function check() {
      if (denied) return;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const started = Date.now();
      try {
        const response = await fetch("/api/local-investor/chat-session", {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
        });
        if (request.signal.aborted) return;
        if (response.status !== 204 && response.status !== 403 && response.status !== 404) {
          setAccess("failed");
          return;
        }
        const remaining = Number(response.headers.get("X-Session-Remaining-Ms"));
        if (response.status !== 204 || response.headers.get("X-Session-Instance") !== session ||
            !Number.isSafeInteger(remaining) || remaining <= 0 || remaining > 4 * 60 * 60 * 1000) {
          revoke();
          return;
        }
        deadline = Math.min(deadline, started + remaining);
        const timeLeft = deadline - Date.now();
        if (timeLeft <= 0) {
          revoke();
          return;
        }
        window.clearTimeout(expiry);
        expiry = setTimeout(revoke, timeLeft);
        setAccess("ready");
      } catch {
        if (!request.signal.aborted) setAccess("failed");
      }
    }
    function refresh() {
      if (document.hidden || denied) return;
      flushSync(() => setAccess(current => current === "ready" ? "checking" : current));
      void check();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    void check();
    const poll = window.setInterval(() => { if (!document.hidden) void check(); }, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending?.abort();
      window.clearTimeout(expiry);
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [attempt, session]);

  return <>
    {access !== "ready" && <p role="status">{access === "denied" ? copy.denied
      : access === "failed" ? copy.failed : copy.checking}</p>}
    {access === "failed" && <button type="button" onClick={() => {
      setAccess("loading");
      setAttempt(value => value + 1);
    }}>{copy.retry}</button>}
    {(access === "ready" || access === "checking") && <div hidden={access === "checking"}>
      <InvestorDemoChatPreview lang={lang} brandArtwork={brandArtwork} />
    </div>}
  </>;
}

function InvestorDemoChatPreview({ lang, brandArtwork }: ChatProps) {
  const copy = text[lang];
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState(threads[0].id);
  const [showThreadOnPhone, setShowThreadOnPhone] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const queryValue = query.trim().toLocaleLowerCase(lang);
  const counts = {
    all: threads.length,
    unread: threads.filter(thread => thread.unread > 0).length,
    favorites: threads.filter(thread => thread.favorite).length,
  };
  const results = threads.filter(thread =>
    (filter !== "unread" || thread.unread > 0) && (filter !== "favorites" || thread.favorite) &&
    `${thread.name[lang]} ${thread.summary[lang]}`.toLocaleLowerCase(lang).includes(queryValue));
  const active = results.find(thread => thread.id === selectedId);
  const fullThread = active?.id === threads[0].id;
  const BackIcon = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <section aria-labelledby="investor-demo-chat-heading">
      <header className={styles.heading}>
        <h1 id="investor-demo-chat-heading">{copy.title}</h1>
        <p>{copy.unreadCount(counts.unread)}</p>
      </header>
      <div className={`${styles.chat} ${source.layout}`} data-phone-thread={showThreadOnPhone && !!active}>
        <section className={`${styles.list} ${source.conversationList}`} aria-label={copy.list}>
          <label className={`${styles.search} ${source.search}`}>
            <Search size={20} aria-hidden="true" />
            <input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder={copy.search} aria-label={copy.search} />
          </label>
          <div className={`${styles.filters} ${source.tabs}`} role="group" aria-label={copy.list}>
            {filters.map(item => (
              <button className={source.tab} key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                {copy[item]} <small className={source.tabCount}>({counts[item]})</small>
              </button>
            ))}
          </div>
          {results.length ? (
            <ul className={styles.threads}>
              {results.map(thread => (
                <li key={thread.id}>
                  <button className={styles.row} type="button" aria-current={active?.id === thread.id ? "true" : undefined}
                    ref={active?.id === thread.id ? activeRow : undefined}
                    onClick={() => {
                      setSelectedId(thread.id);
                      setShowThreadOnPhone(true);
                      requestAnimationFrame(() => back.current?.focus());
                    }}>
                    <InvestorDemoChatAvatar kind={thread.initial ? "initial" : "participant"} initial={thread.initial} />
                    <span className={styles.rowText}><strong>{thread.name[lang]}</strong><span>{thread.summary[lang]}</span></span>
                    {thread.unread > 0 && (
                      <span className={styles.unread}>
                        <span aria-hidden="true">{thread.unread}</span>
                        <span className={styles.unreadLabel}>{copy.unreadMessages(thread.unread)}</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p role="status">{copy.empty}</p>}
        </section>
        <section className={`${styles.detail} ${source.messagePane}`} aria-label={active?.name[lang] ?? copy.detail}>
          {active ? (
            <>
              <header className={styles.threadHeading}>
                <button ref={back} type="button" className={styles.back} aria-label={copy.back}
                  onClick={() => { setShowThreadOnPhone(false); requestAnimationFrame(() => (activeRow.current ?? search.current)?.focus()); }}>
                  <BackIcon size={20} aria-hidden="true" />
                </button>
                <span className={styles.participant}>
                  <InvestorDemoChatAvatar kind={active.initial ? "initial" : "participant"} initial={active.initial} />
                  <span><strong>{active.name[lang]}</strong>{fullThread && <small>{copy.online}</small>}</span>
                </span>
                <button type="button" disabled aria-label={copy.more} title={copy.disabled}><MoreHorizontal size={22} aria-hidden="true" /></button>
              </header>
              {fullThread ? <ol className={styles.messages}>
                {selectedMessages.map(message => (
                  <li className={styles.message} data-side={message.side} key={message.time}>
                    <InvestorDemoChatAvatar kind={message.side === "store" ? "brand" : "participant"}
                      artwork={message.side === "store" ? brandArtwork : undefined} />
                    <div><p>{message.body[lang]}</p><time dateTime={message.time} dir="ltr">{message.time}</time></div>
                  </li>
                ))}
                <li className={styles.typing}>{copy.typing}</li>
              </ol> : <p className={styles.choose}>{copy.summaryOnly}</p>}
              {fullThread && <><div className={source.composer} aria-describedby="investor-demo-chat-disabled">
                <div className={`${styles.composer} ${source.composerField}`}>
                  <button type="button" disabled aria-label={copy.emoji}><Smile size={19} aria-hidden="true" /></button>
                  <button type="button" disabled aria-label={copy.attach}><Link2 size={19} aria-hidden="true" /></button>
                  <button type="button" disabled aria-label={copy.add}><Plus size={19} aria-hidden="true" /></button>
                  <input type="text" readOnly aria-label={copy.composer} placeholder={copy.composer} aria-describedby="investor-demo-chat-disabled" />
                  <button type="button" disabled aria-label={copy.send}><Send size={19} aria-hidden="true" /></button>
                </div>
              </div>
              <p className={styles.disabled} id="investor-demo-chat-disabled">{copy.disabled}</p></>}
            </>
          ) : <p className={styles.choose}>{copy.choose}</p>}
        </section>
      </div>
    </section>
  );
}
