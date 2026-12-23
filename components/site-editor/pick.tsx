"use client";
// Every "choose one of these" of the editor. Short lists use Souqak's shared drop-down, longer ones a list with a search box.
import { createUsePuck } from "@puckeditor/core";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Choice } from "../choice";
import { useWords } from "./words";
import css from "./editor.module.css";

const usePuck = createUsePuck();
/** From about ten entries a list gets a search box (docs/DESIGN-SYSTEM.md, "Drop-down"). */
const many = 10;

export type PickProps = { label: string; value: string | null | undefined; onChange: (value: string | null) => void; readOnly?: boolean; options: [name: string, words: string][]; none?: string };

export function Pick({ label, value, onChange, readOnly, options, none }: PickProps) {
  const id = useId(), { t } = useWords(), [search, setSearch] = useState("");
  const empty = none ?? t("تلقائي", "Automatic");
  if (options.length <= many) return (
    <div className={css.field}><div className={css.label}><label htmlFor={id}>{label}</label></div>
      {/* Drawn anew when its words change: the shared list reads them once from the options. */}
      <Choice key={options.join()} id={id} aria-label={label} value={value ?? ""} disabled={readOnly} onChange={event => onChange(event.target.value || null)}>
        <option value="">{empty}</option>
        {options.map(([name, words]) => <option key={name} value={name}>{words}</option>)}
      </Choice></div>
  );
  const wanted = search.trim().toLocaleLowerCase(), hits = options.filter(([name, words]) => name === value || words.toLocaleLowerCase().includes(wanted));
  const line = (name: string, words: string) => <li key={name}><label><input type="radio" name={id} checked={(value ?? "") === name} disabled={readOnly} onChange={() => onChange(name || null)} /><bdi>{words}</bdi></label></li>;
  return (
    <fieldset className={css.products}><legend>{label}</legend>
      <input type="search" value={search} aria-label={t("ابحث: ", "Search: ") + label} placeholder={t("ابحث", "Search")} onChange={event => setSearch(event.target.value)} />
      <ul>{line("", empty)}{hits.map(([name, words]) => line(name, words))}</ul>
      {wanted && <p className={css.hint} role="status">{t(`النتائج: ${hits.length}`, `Found: ${hits.length}`)}</p>}
    </fieldset>
  );
}

/** Puck draws its zoom as a browser list. This puts the shared drop-down in its place and passes the choice on to it. */
export function ZoomBox() {
  const { t } = useWords(), shown = usePuck(state => state.appState.ui.viewports.controlsVisible);
  const [list, setList] = useState<HTMLSelectElement | null>(null), [seen, setSeen] = useState<{ value: string; options: [string, string][] }>({ value: "", options: [] });
  useEffect(() => {
    const find = () => {
      const one = document.querySelector<HTMLSelectElement>('[data-puck-viewport-controls] select[class*="zoomSelect"]');
      setList(one);
      if (!one) return;
      const next = { value: one.value, options: [...one.options].map((option): [string, string] => [option.value, option.label]) };
      setSeen(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
    };
    find();
    // The buttons beside it and the width of the window change the zoom too, and with it Puck's own list.
    const watch = new MutationObserver(find), bar = document.querySelector("[data-puck-viewport-controls]")?.parentElement ?? document.body;
    watch.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ["value", "label", "disabled"] });
    return () => watch.disconnect();
  }, [shown]);
  if (!list?.parentElement) return null;
  return createPortal(
    <div className={css.zoom} data-zoom><Choice key={seen.options.join()} aria-label={t("حجم العرض", "Zoom")} value={seen.value} onChange={event => {
      // React hears a change of its own list only when the browser's setter is used.
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(list, event.target.value);
      list.dispatchEvent(new Event("change", { bubbles: true }));
      setSeen(old => ({ ...old, value: list.value }));
    }}>{seen.options.map(([value, words]) => <option key={value} value={value}>{words}</option>)}</Choice></div>, list.parentElement);
}
