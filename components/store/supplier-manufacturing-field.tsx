import type { Locale } from "../../lib/catalog";
import { errorWords, type DraftErrors } from "../../lib/supplier-manufacturing-draft";
import form from "./supplier-quote-form.module.css";

/** What a box of the draft gets: its id, and its error when there is one. */
export type Box = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

/** A label, its box and the error under it. `field` is the server's name, such as "category.en". */
export function DraftField({ lang, field, label, errors, wide = false, children }: {
  lang: Locale; field: string; label: string; errors: DraftErrors; wide?: boolean; children: (box: Box) => React.ReactNode;
}) {
  const id = "draft-" + field.replace(".", "-"), wrong = errors[field];
  return (
    <div className={wide ? form.wide : undefined}>
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(wrong && { "aria-invalid": true, "aria-describedby": id + "-error" }) })}
      {wrong && <p id={id + "-error"} className={form.error}>{errorWords(field, wrong, lang)}</p>}
    </div>
  );
}
