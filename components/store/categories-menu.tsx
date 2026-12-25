"use client";
import { useEffect, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { brandsOf, searchPage } from "../../lib/search-panel";
import { CloseButton, HeaderWindow, useHeaderWindow } from "./header-window";
import css from "./categories-menu.module.css";

type Label = { slug: string; ar: string; en: string };

/** The categories button of the search box and its window (W003). A press on a category opens its products; the mouse or the keyboard
 * on it shows its brands. The logos and the sub-departments with pictures of the drawing are left out: the server has none for the whole market. */
export function CategoriesMenu({ lang, categories, category, query }: { lang: Locale; categories: Label[]; category: string; query: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const own = useHeaderWindow();
  const [chosen, setChosen] = useState(category);
  /** Read once for each category while the page is open. Null: it could not be read. */
  const [brands, setBrands] = useState<Record<string, string[] | null>>({});
  const known = Object.hasOwn(brands, chosen);
  useEffect(() => {
    if (!own.open || known) return;
    const stop = new AbortController();
    // The mouse only passes over most rows on its way.
    const wait = setTimeout(async () => {
      const found = await brandsOf(chosen, fetch, stop.signal);
      if (!stop.signal.aborted) setBrands(now => ({ ...now, [chosen]: found }));
    }, 150);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [own.open, chosen, known]);

  const all = { slug: "", ar: "جميع الفئات", en: "All categories" };
  const title = t("الفئات", "Categories");
  const name = (categories.find(({ slug }) => slug === category) ?? all)[lang];
  const list = brands[chosen];
  return (
    <>
      <button {...own.button} className="category" aria-label={t("الفئة: ", "Category: ") + name}
        onClick={() => { setChosen(category); own.toggle(); }}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
        <span>{name}</span>
      </button>
      <HeaderWindow of={own} label={title} className={css.place} shade>
        <div className={css.head}><h2>{title}</h2><CloseButton lang={lang} close={own.close} /></div>
        <div className={css.body}>
          <nav className={css.kinds} aria-label={title}>
            <ul>{[all, ...categories].map(one => (
              <li key={one.slug}>
                <a href={searchPage({ category: one.slug, term: query })} aria-current={one.slug === category ? "true" : undefined} data-chosen={one.slug === chosen || undefined}
                  onFocus={() => setChosen(one.slug)} onPointerEnter={event => { if (event.pointerType === "mouse") setChosen(one.slug); }}>{one[lang]}</a>
              </li>
            ))}</ul>
          </nav>
          <section className={css.brands} aria-labelledby={own.id + "brands"}>
            <h3 id={own.id + "brands"}>{t("اكتشف حسب العلامة التجارية", "Discover by brand")}</h3>
            {!known ? <p role="status">{t("جارٍ التحميل…", "Loading…")}</p>
              : !list ? <><p role="alert">{t("تعذّر تحميل العلامات الآن.", "The brands could not be loaded right now.")}</p>
                <button type="button" className={css.again} onClick={() => setBrands(({ [chosen]: _, ...rest }) => rest)}>{t("حاول مرة أخرى", "Try again")}</button></>
              : !list.length ? <p role="status">{t("لا توجد علامات تجارية في هذه الفئة بعد.", "There are no brands in this category yet.")}</p>
              : <ul>{list.map(brand => <li key={brand}><a href={searchPage({ category: chosen, brand })}><bdi>{brand}</bdi></a></li>)}</ul>}
          </section>
        </div>
      </HeaderWindow>
    </>
  );
}
