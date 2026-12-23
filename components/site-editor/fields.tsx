"use client";
// The boxes of the editor, all drawn from lib/site-blocks.ts. There is no second list of what a block has.
import type { Field as PuckField, Fields as PuckFields } from "@puckeditor/core";
import { createContext, useCallback, useContext, useId, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { contacts, look, policies, targets, type Field, type Fields } from "../../lib/site-blocks";
import { say, write, written } from "../../lib/site-editor";
import { choiceWords, contactWords, fieldWords, lookGroups, lookWords, nameOf, policyWords, targetWords } from "../../lib/site-words";
import { categoryName } from "../../lib/vendor-products";
import { ShopContext } from "../site/views";
import { Board } from "./board";
import css from "./editor.module.css";

/** The language of the editor's own words. The language of the store being written is `view` in ShopContext. */
export const EditorLang = createContext<Locale>("ar");
export const useWords = () => {
  const lang = useContext(EditorLang);
  return { lang, t: useCallback((ar: string, en: string) => lang === "ar" ? ar : en, [lang]) };
};

type BoxProps<T> = { label: string; value: T | null | undefined; onChange: (value: T | null) => void; readOnly?: boolean };

function Row({ label, more, id, children }: { label: string; more?: React.ReactNode; id?: string; children: React.ReactNode }) {
  return <div className={css.field}><div className={css.label}><label htmlFor={id}>{label}</label>{more}</div>{children}</div>;
}

function Clear({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useWords();
  return <button type="button" className={css.clear} aria-label={t("مسح: ", "Clear: ") + label} onClick={onClick}>{t("مسح", "Clear")}</button>;
}

function TextBox({ label, value, onChange, readOnly, max, lines }: BoxProps<unknown> & { max: number; lines?: boolean }) {
  const id = useId(), { t } = useWords(), { view } = useContext(ShopContext);
  const now = written(value, view), other = written(value, view === "ar" ? "en" : "ar");
  const box = {
    id, value: now, readOnly, dir: "auto" as const, "aria-describedby": id + "-more", "aria-invalid": now.length > max || undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(write(value, view, event.target.value)),
  };
  return (
    <Row label={label} id={id} more={<span className={css.lang}>{view === "ar" ? t("بالعربية", "in Arabic") : t("بالإنجليزية", "in English")}</span>}>
      {lines ? <textarea {...box} rows={4} /> : <input type="text" {...box} />}
      <p id={id + "-more"} className={now.length > max ? css.wrong : css.hint}>
        {now.length > max ? t(`احذف ${now.length - max} حرفًا. المسموح ${max}.`, `Remove ${now.length - max} letters. ${max} are allowed.`)
          : !now && other ? <>{t("يرى المتسوق: ", "Shoppers read: ")}<bdi>{other}</bdi></> : null}
      </p>
    </Row>
  );
}

function NumberBox({ label, value, onChange, readOnly, min, max, whole }: BoxProps<number> & { min: number; max: number; whole?: boolean }) {
  const id = useId(), { t } = useWords();
  // What is being typed, such as "1" on the way to "120". Only a number in the range goes into the page.
  const [typed, setTyped] = useState<string | null>(null);
  const step = whole ? 1 : max - min <= 3 ? 0.05 : 1;
  const read = (text: string) => { const n = Number(text); return text.trim() && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : undefined; };
  const wrong = typed !== null && typed !== "" && read(typed) === undefined;
  return (
    <Row label={label} id={id} more={value != null && !readOnly && <Clear label={label} onClick={() => { setTyped(null); onChange(null); }} />}>
      <div className={css.number}>
        {max - min <= 2000 && <input type="range" tabIndex={-1} aria-hidden="true" min={min} max={max} step={step} value={value ?? min} disabled={readOnly}
          onChange={event => { setTyped(null); onChange(Number(event.target.value)); }} />}
        <input id={id} type="number" dir="ltr" min={min} max={max} step={step} value={typed ?? value ?? ""} readOnly={readOnly} aria-invalid={wrong || undefined} aria-describedby={id + "-more"}
          onChange={event => { const text = event.target.value; setTyped(text); if (!text) onChange(null); else if (read(text) !== undefined) onChange(read(text)!); }}
          onBlur={() => { if (!wrong) setTyped(null); }} />
      </div>
      {wrong && <p id={id + "-more"} className={css.wrong}>{t(`اكتب رقمًا من ${min} إلى ${max}`, `Type a number from ${min} to ${max}`)}</p>}
    </Row>
  );
}

function Pick({ label, value, onChange, readOnly, options, none }: BoxProps<string> & { options: [string, string][]; none?: string }) {
  const id = useId(), { t } = useWords();
  return (
    <Row label={label} id={id}>
      <select id={id} value={value ?? ""} disabled={readOnly} onChange={event => onChange(event.target.value || null)}>
        <option value="">{none ?? t("تلقائي", "Automatic")}</option>
        {options.map(([name, words]) => <option key={name} value={name}>{words}</option>)}
      </select>
    </Row>
  );
}

function Switch({ label, value, onChange, readOnly }: BoxProps<boolean>) {
  const id = useId();
  return <div className={css.switch}><label htmlFor={id}>{label}</label><input id={id} type="checkbox" role="switch" checked={value ?? false} disabled={readOnly} onChange={event => onChange(event.target.checked)} /></div>;
}

function Colour({ label, value, onChange, readOnly }: BoxProps<string>) {
  const id = useId(), { t } = useWords();
  const [typed, setTyped] = useState<string | null>(null);
  const wrong = typed !== null && !/^#[0-9a-f]{6}$/i.test(typed);
  return (
    <Row label={label} id={id} more={value && !readOnly && <Clear label={label} onClick={() => { setTyped(null); onChange(null); }} />}>
      <div className={css.colour}>
        <input type="color" aria-label={t("اختر: ", "Choose: ") + label} value={value ?? "#ffffff"} disabled={readOnly} onChange={event => { setTyped(null); onChange(event.target.value); }} />
        <input id={id} type="text" dir="ltr" placeholder="#7444a4" maxLength={7} value={typed ?? value ?? ""} readOnly={readOnly} aria-invalid={wrong && !!typed || undefined}
          onChange={event => { const text = event.target.value; setTyped(text); if (/^#[0-9a-f]{6}$/i.test(text)) onChange(text.toLowerCase()); else if (!text) onChange(null); }}
          onBlur={() => setTyped(null)} />
      </div>
    </Row>
  );
}

/** Saudi Arabia is three hours before UTC all year. */
const riyadh = 3 * 3_600_000;
function Moment({ label, value, onChange, readOnly }: BoxProps<string>) {
  const id = useId(), { t } = useWords();
  return (
    <Row label={label} id={id}>
      <input id={id} type="datetime-local" readOnly={readOnly} value={value ? new Date(Date.parse(value) + riyadh).toISOString().slice(0, 16) : ""}
        onChange={event => { const at = Date.parse(event.target.value + "Z"); onChange(Number.isNaN(at) ? null : new Date(at - riyadh).toISOString()); }} />
      <p className={css.hint}>{t("بتوقيت الرياض", "Riyadh time")}</p>
    </Row>
  );
}

function PictureBox({ label, value, onChange, readOnly }: BoxProps<{ file: string }>) {
  const { t } = useWords();
  return (
    <Row label={label} more={value && !readOnly && <Clear label={label} onClick={() => onChange(null)} />}>
      <p className={css.closed}>{value ? t("توجد صورة مختارة", "A picture is chosen") : t("رفع الصور غير متاح بعد", "Uploading pictures is not available yet")}</p>
    </Row>
  );
}

type Link = { kind: string } & Record<string, string>;
function LinkBox({ label, value, onChange, readOnly, sections }: BoxProps<Link> & { sections: [string, string][] }) {
  const { lang, t } = useWords(), { products } = useContext(ShopContext);
  const options: Record<string, [string, string][]> = {
    product: products.map(({ id, name }) => [id, say(name, lang)]), section: sections,
    // Only categories with something in them: a link to an empty shelf helps nobody.
    category: [...new Set(products.map(({ category }) => category))].map(slug => [slug, categoryName(slug, lang)]),
    policy: policies.map(name => [name, policyWords[name]![lang]]), contact: contacts.map(name => [name, contactWords[name]![lang]]),
  };
  const [half, setHalf] = useState("");
  const kind = half || value?.kind || "", needs = targets[kind as keyof typeof targets];
  return (
    <div className={css.group}>
      <Pick label={label} value={kind} readOnly={readOnly} none={t("لا يؤدي إلى مكان", "Leads nowhere")}
        options={Object.keys(targets).map(name => [name, targetWords[name]![lang]])}
        onChange={next => {
          const more = next && targets[next as keyof typeof targets];
          // Half a link would be refused by the server, so it waits here for its second part.
          setHalf(more ? next : "");
          onChange(next && !more ? { kind: next } as Link : null);
        }} />
      {needs && options[needs] && <Pick label={targetWords[kind]![lang]} value={value?.[needs]} readOnly={readOnly} none={t("اختر", "Choose")}
        options={value?.[needs] && !options[needs].some(([name]) => name === value[needs]) ? [...options[needs], [value[needs], t("غير موجود", "No longer there")]] : options[needs]}
        onChange={which => { if (which) setHalf(""); onChange(which ? { kind, [needs]: which } as Link : null); if (!which) setHalf(kind); }} />}
    </div>
  );
}

function ProductsBox({ label, value, onChange, readOnly, max }: BoxProps<{ product: string }[]> & { max: number }) {
  const { lang, t } = useWords(), { products } = useContext(ShopContext);
  const chosen = (value ?? []).map(({ product }) => product), full = chosen.length >= max;
  const gone = chosen.filter(id => !products.some(one => one.id === id));
  const flip = (id: string, on: boolean) => onChange((on ? [...chosen, id] : chosen.filter(one => one !== id)).map(product => ({ product })));
  const line = (id: string, name: string) => (
    <li key={id}><label><input type="checkbox" checked={chosen.includes(id)} disabled={readOnly || full && !chosen.includes(id)} onChange={event => flip(id, event.target.checked)} /><bdi>{name}</bdi></label></li>
  );
  return (
    <fieldset className={css.products}>
      <legend>{label} <bdi>({chosen.length}/{max})</bdi></legend>
      {!products.length && !gone.length ? <p className={css.hint}>{t("لا توجد منتجات منشورة في متجرك بعد", "Your store has no published products yet")}</p>
        : <ul>{gone.map(id => line(id, t("منتج غير منشور", "A product that is not published")))}{products.map(({ id, name }) => line(id, say(name, lang)))}</ul>}
    </fieldset>
  );
}

type Values = Record<string, unknown>;
type Look = { all?: Values | null; phone?: Values | null };
function LookBox({ value, onChange, readOnly }: Omit<BoxProps<Look>, "label">) {
  const { lang, t } = useWords();
  const [on, setOn] = useState<"all" | "phone">("all");
  const now = value?.[on] ?? {};
  const put = (name: string, one: unknown) => {
    const { [name]: _, ...rest } = now;
    onChange({ ...value, [on]: one === null ? rest : { ...rest, [name]: one } });
  };
  return (
    <section className={css.look} aria-label={t("التصميم", "Design")}>
      <h3>{t("التصميم", "Design")}</h3>
      <div className={css.tabs} role="group" aria-label={t("على أي جهاز", "On which device")}>
        {([["all", t("كل الأجهزة", "All devices")], ["phone", t("الجوال فقط", "Phone only")]] as const).map(([name, words]) =>
          <button key={name} type="button" aria-pressed={on === name} onClick={() => setOn(name)}>{words}</button>)}
      </div>
      {lookGroups.map(({ words, fields }) => (
        <details key={words.en}><summary>{words[lang]}{fields.some(name => now[name] != null) && <span className={css.dot}><span className="spoken">{t("فيها تغييرات", "Has changes")}</span></span>}</summary>
          {fields.map(name => <Box key={on + name} field={look[name]!} name={nameOf(lookWords, name, lang)} value={now[name]} onChange={one => put(name, one)} readOnly={readOnly} />)}
        </details>
      ))}
    </section>
  );
}

/** The sections a link can lead to. Filled by the editor, because only it knows the page. */
export const SectionsContext = createContext<[string, string][]>([]);

/** One box for every kind of field that is not a list or a place for blocks. */
export function Box({ field, name, value, onChange, readOnly }: { field: Field; name: string; value: unknown; onChange: (value: unknown) => void; readOnly?: boolean }) {
  const lang = useContext(EditorLang), sections = useContext(SectionsContext);
  // The value was checked against this very field, so each box may trust its type.
  const same = { label: name, value: value as never, onChange, readOnly };
  switch (field.kind) {
    case "text": return <TextBox {...same} max={field.max} lines={field.lines} />;
    case "number": return <NumberBox {...same} min={field.min} max={field.max} whole={field.whole} />;
    case "choice": return <Pick {...same} options={field.of.map(one => [one, nameOf(choiceWords, one, lang)])} />;
    case "yes": return <Switch {...same} />;
    case "colour": return <Colour {...same} />;
    case "moment": return <Moment {...same} />;
    case "picture": return <PictureBox {...same} />;
    case "link": return <LinkBox {...same} sections={sections} />;
    case "products": return <ProductsBox {...same} max={field.max} />;
    default: return null;
  }
}

function Summary({ item, at }: { item: Values; at: number }) {
  const { t } = useWords(), { view } = useContext(ShopContext);
  return <>{say(item.title ?? item.text, view) || t(`عنصر ${at + 1}`, `Item ${at + 1}`)}</>;
}

/** The fields of one block for Puck. `owner` is the block's name, or "root" for the whole page. */
export function puckFields(fields: Fields, owner: string, lang: Locale): PuckFields {
  const one = (name: string, field: Field): PuckField => {
    const label = nameOf(fieldWords, name, lang, owner);
    if (field.kind === "slot") return { type: "slot" };
    if (owner === "Free" && name === "pieces") return { type: "custom", label, render: ({ value, onChange, readOnly }) => <Board label={label} value={value} onChange={onChange} readOnly={readOnly} /> };
    if (field.kind === "list") return {
      type: "array", label, max: field.max, defaultItemProps: {},
      arrayFields: Object.fromEntries(Object.entries(field.of).map(([key, inner]) => [key, one(key, inner)])),
      getItemSummary: (item: Values, at = 0) => <Summary item={item} at={at} />,
    } as PuckField;
    return { type: "custom", label, render: ({ value, onChange, readOnly }) => <Box field={field} name={label} value={value} onChange={onChange} readOnly={readOnly} /> };
  };
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, one(name, field)]));
}

export const lookField: PuckField = { type: "custom", label: "look", render: ({ value, onChange, readOnly }) => <LookBox value={value as Look} onChange={onChange as never} readOnly={readOnly} /> };
