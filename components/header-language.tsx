"use client";

import { useId, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, Search } from "lucide-react";
import type { Locale } from "../lib/catalog";
import styles from "./header-language.module.css";

const languages = [
  { code: "en", ar: "الإنجليزية", en: "English" },
  { code: "ar", ar: "العربية", en: "Arabic" },
] as const;

export function HeaderLanguage({
  lang,
  onSelect,
}: {
  lang: Locale;
  onSelect: (locale: Locale) => void;
}) {
  const id = useId();
  const titleId = id + "-title";
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const ar = lang === "ar";
  const title = ar ? "اختر اللغة" : "Choose language";
  const searchLabel = ar ? "ابحث عن اللغة" : "Search languages";
  const term = query
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  const choices = languages.filter(({ ar, en, code }) =>
    [ar, en, code].some((value) =>
      value
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .includes(term),
    ),
  );

  return (
    <div className={styles.controls} dir="ltr">
      <button
        type="button"
        className="lang"
        data-testid="language"
        onClick={() => onSelect(ar ? "en" : "ar")}
      >
        <img alt="" width="20" height="20" src="/design/flag.svg" />
        <span lang={ar ? "en" : "ar"}>{ar ? "EN" : "العربية"}</span>
      </button>
      <button
        type="button"
        className={styles.trigger}
        ref={trigger}
        aria-label={title}
        popoverTarget={id}
      >
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <section
        id={id}
        ref={panel}
        className={styles.panel}
        aria-labelledby={titleId}
        dir={ar ? "rtl" : "ltr"}
        popover="auto"
        onBeforeToggle={(event) => {
          if (event.newState !== "open") return;
          const bottom = event.currentTarget
            .closest(".stripe")
            ?.getBoundingClientRect().bottom;
          if (bottom !== undefined) {
            event.currentTarget.style.setProperty(
              "--stripe-bottom",
              `${bottom}px`,
            );
          }
        }}
        onToggle={(event) => {
          if (event.newState === "open")
            search.current?.focus({ preventScroll: true });
          else setQuery("");
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.currentTarget.hidePopover();
          trigger.current?.focus({ preventScroll: true });
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (
            next &&
            next !== trigger.current &&
            !event.currentTarget.contains(next)
          ) {
            event.currentTarget.hidePopover();
          }
        }}
      >
        <div className={styles.heading}>
          <h2 id={titleId}>{title}</h2>
          <label className={styles.search}>
            <Search size={18} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              autoComplete="off"
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        </div>
        <ul className={styles.options} aria-label={title}>
          {choices.map((language) => (
            <li key={language.code}>
              <button
                type="button"
                aria-pressed={language.code === lang}
                onClick={() => {
                  panel.current?.hidePopover();
                  onSelect(language.code);
                  trigger.current?.focus({ preventScroll: true });
                }}
              >
                <span>
                  {language[lang]}{" "}
                  <bdi lang="en">({language.code.toUpperCase()})</bdi>
                </span>
                {language.code === lang && (
                  <CheckCircle2 size={18} aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
        </ul>
        {choices.length === 0 && (
          <p className={styles.empty} role="status">
            {ar ? "لا توجد لغات مطابقة." : "No languages found."}
          </p>
        )}
      </section>
    </div>
  );
}
