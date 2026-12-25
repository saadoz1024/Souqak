"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Locale } from "../../lib/catalog";
import { failedWords, whose, type Answer, type Code } from "../../lib/notices";
import { dropTerm, keepTerm, longest, readTerms, searchable, searchPage, suggest, type Suggestion } from "../../lib/search-panel";
import type { Visitor } from "../../lib/visitor";
import { changed, moved } from "./question";
import css from "./search-panel.module.css";

/** The header's search field and the panel under it: no history yet (W005), products while typing (W006), earlier words (W007). */
export function SearchField({ lang, query, category, visitor, owner }: { lang: Locale; query: string; category: string; visitor: Visitor; owner?: string | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const input = useRef<HTMLInputElement>(null), panel = useRef<HTMLDivElement>(null), field = useRef<HTMLDivElement>(null);
  const account = useRef<string | null>(owner ?? null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(query);
  const [terms, setTerms] = useState<string[] | Code | null>(null);
  const [found, setFound] = useState<{ term: string; items: Suggestion[] | null } | null>(null);
  const [said, setSaid] = useState("");
  const term = searchable(value), typing = term !== null && value !== query;

  // The account's words, each time the panel opens.
  useEffect(() => {
    if (!open || visitor !== "in") return;
    let here = true;
    void (async () => {
      const who = await whose(owner);
      const read = who.ok ? await readTerms({ account: who.value.accountId }) : who;
      if (!here) return;
      if (who.ok) account.current = who.value.accountId;
      setTerms(read.ok ? read.value.terms : read.code);
    })();
    return () => { here = false; };
  }, [open, visitor, owner]);

  useEffect(() => {
    if (!open || !typing) return;
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      const items = await suggest(term, category, lang, fetch, stop.signal);
      if (!stop.signal.aborted) setFound({ term, items });
    }, 250);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [open, typing, term, category, lang]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const at = event.target as Node;
      if (!at.isConnected || panel.current?.contains(at) || field.current?.contains(at)) return;
      if (event.type === "click") changed();
      setOpen(false);
    };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    return () => { document.removeEventListener("click", outside); document.removeEventListener("focusin", outside); };
  }, [open]);

  // The form sends the search by itself, also without this. The word is only kept on the way.
  useEffect(() => {
    const form = input.current?.form;
    const keep = () => {
      const word = searchable(input.current?.value ?? "");
      if (word && visitor === "in") void keepTerm(word, { account: account.current });
    };
    form?.addEventListener("submit", keep);
    return () => form?.removeEventListener("submit", keep);
  }, [visitor]);

  async function drop(word: string) {
    const left: Answer<{ terms: string[] }> = await dropTerm(word, { account: account.current });
    if (!left.ok) return setSaid(failedWords(left.code, lang));
    // The rows below move up under the finger.
    moved(panel.current);
    setTerms(left.value.terms);
    setSaid(t(`أُزيل «${word}» من السجل.`, `Removed “${word}” from your searches.`));
    input.current?.focus({ preventScroll: true });
  }

  /** Arrow keys go through the rows and back to the field. */
  function keys(event: KeyboardEvent) {
    if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); input.current?.focus({ preventScroll: true }); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!open) return setOpen(true);
    const rows = [input.current!, ...panel.current?.querySelectorAll<HTMLElement>("a") ?? []];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(Math.max(at, 0) + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
  }

  const history = Array.isArray(terms) ? terms : null;
  const fits = typing && found?.term === term ? found : null;
  const clock = <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a7 7 0 1 0 2-4.9L3 7M3 3.4V7h3.6M10 6.4V10l2.6 1.6" /></svg>;
  return (
    <>
      <div className="search-field" ref={field} onKeyDown={keys} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11.5" cy="11.5" r="9" /><path d="m18 18 4 4" /></svg>
        <input ref={input} type="search" name="q" value={value} maxLength={longest} enterKeyHint="search" autoComplete="off"
          aria-label={t("البحث", "Search")} aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog" role="combobox"
          placeholder={t("ابحث عن منتج أو علامة تجارية هنا", "Search for a product or brand")}
          onChange={event => { setValue(event.target.value); setSaid(""); setOpen(true); }} />
      </div>
      {open && (
        <div ref={panel} id={id} className={css.panel} role="dialog" aria-label={typing ? t("اقتراحات البحث", "Search suggestions") : t("سجل البحث", "Search history")} onKeyDown={keys}>
          <p className={css.said} role="status">{said}</p>
          {typing ? <>
            <h2>{t("منتج", "Product")}</h2>
            {!fits ? <p className={css.note} role="status">{t("جارٍ البحث…", "Searching…")}</p>
              : !fits.items ? <p className={css.note} role="alert">{t("تعذّرت الاقتراحات الآن. اضغط Enter للبحث.", "Suggestions are not available right now. Press Enter to search.")}</p>
              : !fits.items.length ? <p className={css.note} role="status">{t("لا يوجد منتج بهذه الكلمات.", "No product has these words.")}</p>
              : <ul>{fits.items.map(({ slug, name }) => <li key={slug} className={css.row}><a href={`/product/${encodeURIComponent(slug)}`}><bdi>{name}</bdi>
                  <svg className={css.go} viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15.9 14.7 3.9 2.6M3.9 11.4V2.6h8.8" /></svg></a></li>)}</ul>}
          </> : visitor !== "in" ? <div className={css.empty}><p>{t("اكتب اسم منتج أو علامة تجارية. سجّل الدخول لتبقى كلمات بحثك هنا.", "Type a product or a brand. Sign in to keep your searches here.")}</p></div>
            : terms === null ? <p className={css.note} role="status">{t("جارٍ التحميل…", "Loading…")}</p>
            : !history ? <p className={css.note} role="alert">{failedWords(terms as Code, lang)}</p>
            : !history.length ? <div className={css.empty}><span className={css.art}>{clock}</span>
                <p>{t("لم تقم بالبحث عن أي شيء بعد، استكشف مجموعة منتجاتنا الواسعة واكتشف شيئًا ستحبه!", "You haven’t searched for anything yet. Explore our wide range of products and discover something you’ll love!")}</p></div>
            : <><h2>{t("سجل البحث", "Search history")}</h2>
              <ul>{history.map(word => <li key={word} className={css.row}>
                <a href={searchPage({ term: word, category })}>{clock}<bdi>{word}</bdi></a>
                <button type="button" onClick={() => void drop(word)} aria-label={t(`إزالة «${word}» من السجل`, `Remove “${word}” from history`)}>
                  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><path d="m5.5 5.5 9 9m0-9-9 9" /></svg></button></li>)}</ul></>}
        </div>
      )}
    </>
  );
}
