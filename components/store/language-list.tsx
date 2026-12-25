"use client";
import { useRouter } from "next/navigation";
import type { Locale } from "../../lib/catalog";
import { HeaderWindow, useHeaderWindow } from "./header-window";
import css from "./language-list.module.css";

/** Only languages that every page really has. The drawing also shows French, Indonesian, German, Italian, Chinese and Japanese, and a
 * search box over the eight; with two rows it would find nothing that is not already seen. */
const languages = [
  { code: "en", ar: "الإنجليزية (EN)", en: "English (EN)", short: "EN",
    flag: <><path fill="#0052b4" d="M0 0h20v15H0z" /><path stroke="#fff" strokeWidth="3" d="m0 0 20 15M20 0 0 15" /><path stroke="#d80027" d="m0 0 20 15M20 0 0 15" /><path stroke="#fff" strokeWidth="5" d="M10 0v15M0 7.5h20" /><path stroke="#d80027" strokeWidth="3" d="M10 0v15M0 7.5h20" /></> },
  { code: "ar", ar: "العربية (AR)", en: "Arabic (AR)", short: "العربية",
    flag: <><path fill="#0b7a3b" d="M0 0h20v15H0z" /><path stroke="#fff" strokeWidth="1.5" d="M5 6h10M6 10h8" /></> },
] as const;

/** The language button of the top bar and its list (W010). The button names the language of the page. */
export function LanguageList({ lang }: { lang: Locale }) {
  const router = useRouter(), own = useHeaderWindow();
  const title = lang === "ar" ? "اختر اللغة" : "Choose a language";
  const now = languages.find(({ code }) => code === lang)!;
  const flag = (one: typeof languages[number]) => <svg className={css.flag} viewBox="0 0 20 15" width="20" height="15" aria-hidden="true">{one.flag}</svg>;
  function choose(code: Locale) {
    own.close();
    if (code === lang) return;
    document.cookie = `souqak-lang=${code}; Path=/; SameSite=Lax; Max-Age=31536000`;
    router.refresh();
  }
  return (
    <>
      <button {...own.button} className="language" aria-label={title + (lang === "ar" ? "، " : ", ") + now.short} onClick={own.toggle}>
        {flag(now)}
        <span>{now.short}</span>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
      </button>
      <HeaderWindow of={own} label={title} className={css.place} shade>
        <h2 className={css.head}>{title}</h2>
        <ul className={css.list}>
          {languages.map(one => (
            <li key={one.code}>
              <button type="button" className={css.row} aria-current={one.code === lang || undefined} onClick={() => choose(one.code)}>
                {flag(one)}<span>{one[lang]}</span>
                {one.code === lang && <svg className={css.tick} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#7444a4" /><path d="m5 8.2 2.1 2L11 6.3" fill="none" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </button>
            </li>
          ))}
        </ul>
      </HeaderWindow>
    </>
  );
}
