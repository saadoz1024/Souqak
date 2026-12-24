"use client";
// A city: a field with a list that also takes a town the list does not have. Registering, addresses and shipping zones use it.
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { cityKey, searchCities } from "../../lib/cities";
import css from "./city-field.module.css";

export function CityField({ lang, id, label, value, onChange, error, note, placeholder, autoComplete = "address-level2" }: {
  lang: Locale; id: string; label: string; value: string; onChange: (city: string) => void; error?: string;
  /** Stands under the field until there is an error. */ note?: string; placeholder?: string; autoComplete?: string;
}) {
  const [open, setOpen] = useState(false);
  /** Only typing narrows the list down. A field that has a city already opens with every city, that one chosen. */
  const [typed, setTyped] = useState(false);
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  const own = useId();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const found = open ? searchCities(typed ? value : "") : [];
  const chosen = value ? cityKey(value) : null;
  useEffect(() => { if (open && at >= 0) list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at, open]);

  const show = () => {
    if (open) return;
    setTyped(false);
    setAt(searchCities("").findIndex(({ key }) => key === chosen));
    setOpen(true);
  };
  const choose = (place: number) => {
    const city = found[place];
    if (city) onChange(city.name[lang]);
    setOpen(false);
    input.current?.focus();
  };
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }[event.key];
    if (step && !open) show();
    else if (step) setAt(Math.max(0, Math.min(found.length - 1, at + step)));
    else if (open && event.key === "Enter") choose(at);
    // The window around the field stays open: this Escape closes the list.
    else if (open && event.key === "Escape") setOpen(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const message = error ? `${id}-error` : note ? `${id}-note` : undefined;
  return (
    <div className={css.field} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <label htmlFor={id}>{label}</label>
      <div className={error ? css.control + " " + css.wrong : css.control}>
        <input ref={input} id={id} name={id} type="text" role="combobox" autoComplete={open ? "off" : autoComplete} spellCheck={false} maxLength={100}
          placeholder={placeholder ?? t("اختر المدينة أو اكتبها", "Choose or type a city")} value={value}
          aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${own}-list` : undefined}
          aria-activedescendant={open && found[at] ? `${own}-${at}` : undefined} aria-invalid={error ? true : undefined} aria-describedby={message}
          onClick={show} onKeyDown={keys}
          onChange={event => { onChange(event.target.value); setTyped(true); setAt(-1); setOpen(true); }} />
        <svg className={css.arrow} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </div>
      {open && (
        <div className={css.panel}>
          {found.length > 0 && (
            <ul ref={list} role="listbox" id={`${own}-list`} aria-label={t("المدن", "Cities")}>
              {found.map((city, place) => (
                <li key={city.key} id={`${own}-${place}`} role="option" aria-selected={city.key === chosen} className={place === at ? css.now : undefined}
                  // The field keeps the keyboard.
                  onMouseDown={event => event.preventDefault()} onClick={() => choose(place)}>
                  <span>{city.name[lang]}</span>
                  {city.key === chosen && <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
                </li>
              ))}
            </ul>
          )}
          <p className={found.length ? css.spoken : css.none} role="status">{found.length
            ? t(`عدد المدن: ${found.length}`, `Cities: ${found.length}`)
            : t("ليست في القائمة. نحفظها كما كتبتها.", "Not in the list. We save it as you wrote it.")}</p>
        </div>
      )}
      {error ? <p className={css.message} id={message}>{error}</p>
        : note ? <p className={css.note} id={message}>{note}</p> : null}
    </div>
  );
}
