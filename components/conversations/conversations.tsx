"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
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
import { createConversationReader, type ConversationView } from "./reader";
import styles from "./conversations.module.css";

type Props = { area: ConversationArea; initialLocale: ConversationLocale };

const listRequest = { action: "list" } as const;
const filters = ["all", "unread", "favorite"] as const;

export function Conversations({ area, initialLocale }: Props) {
  const [locale, setLocale] = useState(initialLocale);
  const [view, setView] = useState<ConversationView>({ kind: "checking" });
  const [filter, setFilter] = useState<ConversationFilter>("all");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>(null);
  const [canceled, setCanceled] = useState(false);
  const reader = useRef<ReturnType<typeof createConversationReader> | null>(
    null,
  );
  const command = useRef<ConversationsRequest>(listRequest);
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

  useEffect(() => {
    command.current = listRequest;
    const controller = createConversationReader(area, (next) => {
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
    });
    reader.current = controller;
    const refresh = () => {
      if (document.hidden) return;
      focusAfterLoad.current ||= !!panel.current?.contains(
        document.activeElement,
      );
      void controller.read(command.current);
    };
    const hide = () => {
      focusAfterLoad.current ||= !!panel.current?.contains(
        document.activeElement,
      );
      // Clear the rendered content before the browser can save a page snapshot.
      flushSync(() => controller.hide());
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
  }, [area]);

  useEffect(() => {
    if (view.kind === "checking" || !focusAfterLoad.current) return;
    focusAfterLoad.current = false;
    const target =
      view.kind === "list" && selected.current
        ? selected.current
        : heading.current;
    target?.focus();
  }, [view]);

  function read(next: ConversationsRequest) {
    command.current = next;
    focusAfterLoad.current = true;
    void reader.current?.read(next);
  }

  function returnToList() {
    setDraft(null);
    setCanceled(false);
    read(listRequest);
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
      className={styles.page}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      <header className={styles.header}>
        <h1>{t.title}</h1>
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
        className={styles.panel}
        ref={panel}
        aria-busy={view.kind === "checking"}
      >
        {view.kind === "list" && (
          <>
            <h2 ref={heading} tabIndex={-1}>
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
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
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
                  onClick={() => setFilter(value)}
                >
                  {t[value]}
                </button>
              ))}
            </div>
            {renderList()}
          </>
        )}
        {view.kind === "detail" && (
          <>
            <button type="button" onClick={returnToList}>
              {t.back}
            </button>
            <h2 ref={heading} tabIndex={-1}>
              {view.item.subject[locale]}
            </h2>
            <p>{view.item.counterparty[locale]}</p>
            {view.item.messages.length ? (
              <ol className={styles.messages}>
                {view.item.messages.map((message) => (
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
                  </li>
                ))}
              </ol>
            ) : (
              <p>{t.noMessages}</p>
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
          </>
        )}
        {view.kind !== "list" && view.kind !== "detail" && (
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
    </main>
  );

  function cancelDraft() {
    setDraft(updateDraft(draft, { action: "cancel" }));
    setCanceled(true);
  }

  function renderList() {
    if (view.kind !== "list") return null;
    const items = filterConversations(
      view.items,
      filter,
      area === "investor" ? query : "",
    );
    if (!items.length)
      return <p role="status">{view.items.length ? t.noMatches : t.empty}</p>;
    return (
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              ref={item.id === selectedId.current ? selected : undefined}
              type="button"
              onClick={() => {
                selectedId.current = item.id;
                read({ action: "detail", id: item.id });
              }}
            >
              <strong>{item.subject[locale]}</strong>
              <span>{item.counterparty[locale]}</span>
              {(item.unread || item.favorite) && (
                <span className={styles.flags}>
                  {item.unread && <span>{t.unread}</span>}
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
