"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Bell, Ellipsis, House, MessageSquare, Search, ShoppingBag, UserRound } from "lucide-react";
import type {
  ConversationArea,
  ConversationsRequest,
} from "../../lib/conversations-contract";
import { copy, type ConversationLocale } from "./copy";
import {
  filterConversations,
  updateDraft,
  type ConversationFilter,
  type Draft,
} from "./model";
import {
  createInvestorConversationReader,
  type InvestorRequest,
  type InvestorView,
} from "./investor-reader";
import { createConversationReader, type ConversationView } from "./reader";
import styles from "./conversations.module.css";
import investorStyles from "./investor-conversations.module.css";

type Props = { area: ConversationArea; initialLocale: ConversationLocale } & (
  | { area: "investor"; useInvestorReader: true }
  | { useInvestorReader?: false }
);
type Request = ConversationsRequest | InvestorRequest;
type View = ConversationView | InvestorView;

const listRequest = { action: "list" } as const;
const filters = ["all", "unread", "favorite"] as const;

function isInvestorList(view: View | undefined): view is Extract<InvestorView, { kind: "list" }> {
  return view?.kind === "list" && "next" in view;
}

export function Conversations({ area, initialLocale, useInvestorReader = false }: Props) {
  const [locale, setLocale] = useState(initialLocale);
  const [view, setView] = useState<View>({ kind: "checking" });
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>(null);
  const [canceled, setCanceled] = useState(false);
  const [investorList, setInvestorList] = useState<Extract<InvestorView, { kind: "list" }>>();
  const [messageSearch, setMessageSearch] = useState<string>();
  const [showListControls, setShowListControls] = useState(false);
  const reader = useRef<{
    read: (request: Request) => Promise<View | undefined>;
  } | null>(null);
  const command = useRef<Request>(listRequest);
  const selected = useRef<HTMLButtonElement | null>(null);
  const selectedId = useRef<string | null>(null);
  const focusAfterLoad = useRef(false);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const draftButton = useRef<HTMLButtonElement>(null);
  const draftField = useRef<HTMLTextAreaElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const t = copy[locale];
  const searching = useInvestorReader && showListControls && view.kind === "checking";
  const invalidSearch = view.kind === "invalidSearch";
  const detailWithList = useInvestorReader && view.kind === "detail" ? investorList : undefined;
  const renderedList = view.kind === "list" ? view : detailWithList;
  const counts = isInvestorList(renderedList) ? renderedList.counts : undefined;
  const messages = view.kind === "detail" ? view.item.messages.filter(message =>
    !messageSearch?.trim() || message.text[locale].toLocaleLowerCase(locale).includes(
      messageSearch.trim().toLocaleLowerCase(locale),
    ),
  ) : [];
  const number = new Intl.NumberFormat(locale);
  const ar = locale === "ar";
  const Frame = useInvestorReader ? "div" : Fragment;

  useEffect(() => {
    command.current = listRequest;
    const publish = (next: View) => {
      if (useInvestorReader && next.kind !== "checking") {
        setShowListControls(next.kind === "list" || next.kind === "invalidSearch");
        if (isInvestorList(next)) setInvestorList(next);
        if (next.kind !== "list" && next.kind !== "detail") {
          setInvestorList(undefined);
          setMessageSearch(undefined);
        }
        if (next.kind === "detail" && !next.item.unread) {
          const id = next.item.id;
          setInvestorList(previous => {
            const opened = previous?.items.find(item => item.id === id);
            if (!previous || !opened?.unread) return previous;
            const saved = previous.counts && opened.unreadCount !== undefined ? {
              ...previous.counts,
              unread: Math.max(0, previous.counts.unread - 1),
              messages: Math.max(0, previous.counts.messages - opened.unreadCount),
            } : previous.counts;
            return { ...previous, counts: saved, items: previous.items.map(item =>
              item.id === id ? { ...item, unread: false, unreadCount: 0 } : item) };
          });
        }
      }
      if (next.kind === "denied") {
        focusAfterLoad.current ||= !!panel.current?.contains(
          document.activeElement,
        );
        // Retain no thread selection or user input after a scope change.
        command.current = listRequest;
        selectedId.current = null;
        setQuery("");
        setFilter("all");
      }
      if (next.kind !== "detail" && next.kind !== "checking") {
        setDraft(null);
        setCanceled(false);
      }
      setView(next);
    };
    const controller = useInvestorReader
      ? createInvestorConversationReader(publish, fetch, true)
      : createConversationReader(area, publish);
    reader.current = controller;
    const refresh = () => {
      if (document.hidden) return;
      if (!useInvestorReader || command.current.action !== "list") {
        focusAfterLoad.current ||= !!panel.current?.contains(
          document.activeElement,
        );
      }
      void controller.read(command.current);
    };
    const hide = () => {
      focusAfterLoad.current ||= !!panel.current?.contains(
        document.activeElement,
      );
      // Clear the rendered content before the browser can save a page snapshot.
      flushSync(() => {
        setShowListControls(false);
        if (useInvestorReader) {
          setInvestorList(undefined);
          setMessageSearch(undefined);
        }
        controller.hide();
      });
    };
    const leaving = () => {
      flushSync(() => {
        setDraft(null);
        setCanceled(false);
      });
      hide();
    };
    const visibility = () => (document.hidden ? hide() : refresh());
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", leaving);
    window.addEventListener("pageshow", restore);
    const interval = window.setInterval(refresh, 60_000);
    refresh();
    return () => {
      controller.dispose();
      reader.current = null;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", restore);
      window.clearInterval(interval);
    };
  }, [area, useInvestorReader]);

  useEffect(() => {
    if (view.kind === "checking" || !focusAfterLoad.current) return;
    focusAfterLoad.current = false;
    const target =
      view.kind === "list" && selected.current
        ? selected.current
        : heading.current;
    target?.focus();
  }, [view]);

  function read(next: Request, moveFocus = true) {
    command.current = next;
    focusAfterLoad.current = moveFocus;
    if (next.action === "detail") {
      setShowListControls(false);
      if (next.id !== selectedId.current) setMessageSearch(undefined);
    }
    void reader.current?.read(next);
  }

  function returnToList() {
    setMessageSearch(undefined);
    setDraft(null);
    setCanceled(false);
    read(
      useInvestorReader ? { action: "list", find: query, show: filter } : listRequest,
    );
  }

  function search(next: string) {
    setQuery(next);
    if (useInvestorReader) read({ action: "list", find: next, show: filter }, false);
  }

  function changeFilter(next: ConversationFilter) {
    setFilter(next);
    if (useInvestorReader) read({ action: "list", find: query, show: next }, false);
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDraft((value) => updateDraft(value, { action: "review" }));
  }

  useEffect(() => {
    if (draft?.phase === "edit") draftField.current?.focus();
    if (draft?.phase === "review") reviewHeading.current?.focus();
    if (canceled) draftButton.current?.focus();
  }, [draft?.phase, canceled]);

  return (
    <main
      className={useInvestorReader ? `${styles.page} ${investorStyles.page}` : styles.page}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      {useInvestorReader && (
        <header className={investorStyles.siteHeader}>
          <a href="/" aria-label={ar ? "سوقك" : "Souqak"}>
            <img src="/design/logo.svg" alt="" width="112" height="38" />
          </a>
          <form action="/search" className={investorStyles.siteSearch}>
            <input type="text" name="q" aria-label={ar ? "البحث في المتجر" : "Search the store"}
              placeholder={ar ? "ابحث في سوقك" : "Search Souqak"} />
            <button type="submit" aria-label={ar ? "بحث" : "Search"}><Search aria-hidden="true" size={19} /></button>
          </form>
          <a href="/local-cart" aria-label={ar ? "السلة" : "Basket"}><ShoppingBag aria-hidden="true" size={20} /></a>
          <button type="button" disabled aria-label={ar ? "التنبيهات غير متاحة هنا" : "Notifications unavailable here"}>
            <Bell aria-hidden="true" size={20} />
          </button>
          <button type="button" disabled aria-label={ar ? "الحساب غير متاح هنا" : "Account unavailable here"}>
            <UserRound aria-hidden="true" size={20} />
          </button>
        </header>
      )}
      <Frame {...(useInvestorReader && { className: investorStyles.workspace })}>
      {useInvestorReader && (
        <aside className={investorStyles.rail} aria-label={ar ? "لوحة التحكم" : "Dashboard"}>
          <strong>{ar ? "لوحة التحكم" : "Dashboard"}</strong>
          <a href="/investor/home"><House aria-hidden="true" size={18} />{ar ? "الرئيسية" : "Overview"}</a>
          <a href={"/investor/conversations?lang=" + locale} aria-current="page">
            <MessageSquare aria-hidden="true" size={18} />{ar ? "الرسائل" : "Messages"}
            {counts !== undefined && <span>{number.format(counts.messages)}</span>}
          </a>
        </aside>
      )}
      <Frame {...(useInvestorReader && { className: investorStyles.content })}>
      <header className={styles.header}>
        {useInvestorReader ? (
          <div>
            <h1>{ar ? "الدردشات" : t.title}</h1>
            {counts !== undefined && <p>{number.format(counts.messages)} {ar ? "رسائل غير مقروءة" : "unread messages"}</p>}
          </div>
        ) : <h1>{t.title}</h1>}
        <button
          type="button"
          lang={locale === "ar" ? "en" : "ar"}
          onClick={() => {
            setLocale(locale === "ar" ? "en" : "ar");
          }}
        >
          {t.language}
        </button>
      </header>
      <section
        className={useInvestorReader ? investorStyles.panes : styles.panel}
        data-detail={detailWithList ? true : undefined}
        ref={panel}
        aria-busy={view.kind === "checking"}
      >
        {(renderedList || searching || invalidSearch) && (
          <Frame {...(useInvestorReader && { className: investorStyles.listCard })}>
            <h2 ref={view.kind === "detail" ? undefined : heading} tabIndex={-1}>
              {t.list}
            </h2>
            {area === "investor" && (
              <div className={styles.search}>
                <label htmlFor="conversation-search">{t.search}</label>
                <input
                  id="conversation-search"
                  ref={searchField}
                  type="search"
                  autoComplete="off"
                  aria-invalid={invalidSearch || undefined}
                  aria-describedby={invalidSearch ? "conversation-search-error" : undefined}
                  maxLength={useInvestorReader ? 100 : undefined}
                  value={query}
                  onChange={(event) => search(event.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      search("");
                      searchField.current?.focus();
                    }}
                  >
                    {t.clear}
                  </button>
                )}
              </div>
            )}
            <div
              className={styles.controls}
              role="group"
              aria-label={t.filters}
            >
              {filters.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => changeFilter(value)}
                >
                  {t[value]}
                  {counts && <span aria-hidden="true"> {number.format(counts[value])}</span>}
                </button>
              ))}
            </div>
            {searching ? <p role="status">{t.checking}</p> : renderList()}
            {invalidSearch && (
              <>
                <p id="conversation-search-error" role="status">{t.invalidSearch}</p>
                <button type="button" onClick={() => {
                  search("");
                  searchField.current?.focus();
                }}>{t.retry}</button>
              </>
            )}
            {view.kind === "list" && "next" in view && view.next && (
              <button
                type="button"
                onClick={() => {
                  if (view.next) read({ action: "list", find: query, show: filter, before: view.next });
                }}
              >
                {t.nextPage}
              </button>
            )}
            {view.kind === "list" && "before" in command.current && command.current.before && (
              <button type="button" onClick={returnToList}>{t.firstPage}</button>
            )}
          </Frame>
        )}
        {view.kind === "detail" && (
          <Frame {...(useInvestorReader && {
            className: investorStyles.thread, role: "region",
            "aria-label": ar ? "المحادثة المفتوحة" : "Open conversation",
          })}>
            <button type="button" onClick={returnToList}>
              {t.back}
            </button>
            <h2 ref={heading} tabIndex={-1}>
              {view.item.subject[locale]}
            </h2>
            <p>{view.item.counterparty[locale]}</p>
            {useInvestorReader && (
              <div className={investorStyles.threadActions}>
                <button type="button" aria-expanded={messageSearch !== undefined}
                  onClick={() => setMessageSearch(messageSearch === undefined ? "" : undefined)}>
                  <Search size={18} aria-hidden="true" />{ar ? "بحث في الرسائل المعروضة" : "Search displayed messages"}
                </button>
                {"more" in view && view.more && (
                  <button type="button" onClick={() =>
                    read({ action: "detail", id: view.item.id, before: Number(view.item.messages[0]?.id) })}>
                    <Ellipsis size={18} aria-hidden="true" />{ar ? "رسائل أقدم" : "Older messages"}
                  </button>
                )}
                {"before" in command.current && command.current.before !== undefined && (
                  <button type="button" onClick={() => read({ action: "detail", id: view.item.id })}>
                    {ar ? "أحدث الرسائل" : "Latest messages"}
                  </button>
                )}
                {messageSearch !== undefined && (
                  <input type="search" aria-label={ar ? "البحث في الرسائل المعروضة" : "Search displayed messages"}
                    value={messageSearch} onChange={event => setMessageSearch(event.target.value)} />
                )}
              </div>
            )}
            {messages.length ? (
              <ol className={styles.messages}>
                {messages.map((message) => (
                  <li
                    key={message.id}
                    className={
                      message.direction === "outgoing"
                        ? styles.outgoing
                        : undefined
                    }
                  >
                    <span className={styles.meta}>{t[message.direction]}</span>
                    <p dir="auto">{message.text[locale]}</p>
                    {"at" in message && typeof message.at === "string" && !Number.isNaN(Date.parse(message.at)) && (
                      <time dateTime={message.at}>
                        {new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" })
                          .format(new Date(message.at))}
                      </time>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p>{messageSearch ? (ar ? "لا توجد رسائل مطابقة." : "No matching messages.") : t.noMessages}</p>
            )}
            {useInvestorReader && (
              <div className={investorStyles.composer}>
                <input disabled aria-label={ar ? "إرسال الرسائل غير متاح هنا" : "Sending messages is unavailable here"}
                  placeholder={ar ? "إرسال الرسائل غير متاح هنا" : "Sending messages is unavailable here"} />
              </div>
            )}
            {area === "vendor" && (
              <div className={styles.draft}>
                {!draft && (
                  <button
                    ref={draftButton}
                    className={styles.primary}
                    type="button"
                    onClick={() => {
                      setCanceled(false);
                      setDraft(updateDraft(null, { action: "open" }));
                    }}
                  >
                    {t.draft}
                  </button>
                )}
                {draft?.phase === "edit" && (
                  <form onSubmit={review} autoComplete="off">
                    <label htmlFor="conversation-draft">{t.draftText}</label>
                    <p id="conversation-draft-note">{t.draftLocal}</p>
                    <textarea
                      id="conversation-draft"
                      aria-describedby="conversation-draft-note"
                      ref={draftField}
                      dir="auto"
                      rows={4}
                      value={draft.text}
                      onChange={(event) =>
                        setDraft(
                          updateDraft(draft, {
                            action: "type",
                            text: event.target.value,
                          }),
                        )
                      }
                    />
                    <div className={styles.controls}>
                      <button
                        className={styles.primary}
                        type="submit"
                        disabled={!draft.text.trim()}
                      >
                        {t.review}
                      </button>
                      <button type="button" onClick={cancelDraft}>
                        {t.cancel}
                      </button>
                    </div>
                  </form>
                )}
                {draft?.phase === "review" && (
                  <>
                    <h3 tabIndex={-1} ref={reviewHeading}>
                      {t.review}
                    </h3>
                    <p className={styles.reviewText} dir="auto">
                      {draft.text}
                    </p>
                    <div className={styles.controls}>
                      <button
                        className={styles.primary}
                        type="button"
                        onClick={() => {
                          setDraft(updateDraft(draft, { action: "edit" }));
                        }}
                      >
                        {t.edit}
                      </button>
                      <button type="button" onClick={cancelDraft}>
                        {t.cancel}
                      </button>
                    </div>
                  </>
                )}
                <p className={styles.notice} role="status">
                  {canceled ? t.canceled : null}
                </p>
              </div>
            )}
          </Frame>
        )}
        {view.kind !== "list" && view.kind !== "detail" && !searching && !invalidSearch && (
          <>
            <h2
              ref={heading}
              tabIndex={-1}
              role={view.kind === "checking" ? "status" : undefined}
            >
              {t[view.kind]}
            </h2>
            {view.kind === "failed" && (
              <button type="button" onClick={() => read(command.current)}>
                {t.retry}
              </button>
            )}
            {(view.kind === "unavailable" || view.kind === "failed") &&
              command.current.action === "detail" && (
                <button type="button" onClick={returnToList}>
                  {t.back}
                </button>
              )}
            {view.kind === "unavailable" &&
              command.current.action === "list" && (
                <button type="button" onClick={returnToList}>
                  {t.retry}
                </button>
              )}
          </>
        )}
      </section>
      </Frame>
      </Frame>
    </main>
  );

  function cancelDraft() {
    setDraft(updateDraft(draft, { action: "cancel" }));
    setCanceled(true);
  }

  function renderList() {
    if (!renderedList) return null;
    const items = useInvestorReader
      ? renderedList.items
      : filterConversations(renderedList.items, filter, area === "investor" ? query : "");
    if (!items.length) {
      const narrowed = useInvestorReader && (query.trim() || filter !== "all");
      return <p role="status">{renderedList.items.length || narrowed ? t.noMatches : t.empty}</p>;
    }
    return (
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              ref={item.id === selectedId.current ? selected : undefined}
              type="button"
              aria-current={detailWithList && selectedId.current === item.id ? "true" : undefined}
              onClick={() => {
                if (useInvestorReader) setMessageSearch(undefined);
                selectedId.current = item.id;
                read({ action: "detail", id: item.id });
              }}
            >
              {useInvestorReader && <span className={investorStyles.avatar} aria-hidden="true">{item.counterparty[locale].trim().charAt(0)}</span>}
              <strong>{item.subject[locale]}</strong>
              <span>{item.counterparty[locale]}</span>
              {useInvestorReader && "preview" in item && typeof item.preview === "string" && item.preview &&
                <span className={investorStyles.preview} dir="auto">{item.preview}</span>}
              {(item.unread || item.favorite) && (
                <span className={styles.flags}>
                  {item.unread && <span>{t.unread}{"unreadCount" in item && typeof item.unreadCount === "number" &&
                    <span aria-hidden="true"> {number.format(item.unreadCount)}</span>}</span>}
                  {item.favorite && <span>{t.favorite}</span>}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    );
  }
}
