"use client";
// The boxes of the editor, all drawn from lib/site-blocks.ts. There is no second list of what a block has.
import type { Field as PuckField, Fields as PuckFields } from "@puckeditor/core";
import { createContext, useCallback, useContext, useEffect, useId, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { contacts, look, policies, targets, type Field, type Fields } from "../../lib/site-blocks";
import { findProducts, say, write, written } from "../../lib/site-editor";
import { choiceWords, contactWords, fieldWords, lookGroups, lookWords, nameOf, policyWords, targetWords } from "../../lib/site-words";
import { categoryName } from "../../lib/vendor-products";
import type { SiteProducts } from "../../lib/server/site-screen";
import { ShopContext, type ShopProduct } from "../site/views";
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

function Switch({ label, value, onChange, readOnly, on = false }: BoxProps<boolean> & { on?: boolean }) {
  const id = useId();
  return <div className={css.switch}><label htmlFor={id}>{label}</label><input id={id} type="checkbox" role="switch" checked={value ?? on} disabled={readOnly} onChange={event => onChange(event.target.checked)} /></div>;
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

/** What the editor knows of the store's products, and how it learns of more. */
export type Goods = Omit<SiteProducts, "list"> & {
  account: string; store: string;
  /** Ids that were asked for and do not exist. */
  gone: string[];
  learn: (list: ShopProduct[]) => void;
  miss: (ids: string[]) => void;
};
export const GoodsContext = createContext<Goods>({ state: "ok", total: 0, categories: [], account: "", store: "", gone: [], learn: () => {}, miss: () => {} });

/** Why there is nothing to choose from, or null when there is. */
function useNoGoods() {
  const { state, total } = useContext(GoodsContext), { t } = useWords();
  return state === "denied" ? t("لا تملك صلاحية رؤية منتجات المتجر. اطلبها من مالك المتجر.", "You do not have the right to see the store's products. Ask the store's owner for it.")
    : state === "failed" ? t("تعذّر عرض المنتجات الآن. حمّل الصفحة من جديد.", "The products did not load. Load the page again.")
      : total ? null : t("لا توجد منتجات منشورة في متجرك بعد", "Your store has no published products yet");
}

/** The name of a product on the page, and what is wrong with it. */
function useProductName() {
  const { lang, t } = useWords(), { products } = useContext(ShopContext), { gone, state } = useContext(GoodsContext);
  return (id: string) => {
    const one = products.find(product => product.id === id);
    if (one) return one.published ? say(one.name, lang) : `${say(one.name, lang)} (${t("غير منشور", "not published")})`;
    return gone.includes(id) ? t("منتج لم يعد موجودًا", "A product that no longer exists") : state === "ok" ? t("جارٍ البحث عن المنتج", "Looking for the product") : t("منتج مختار", "A chosen product");
  };
}

/** Choosing products by name. A store with more products than the editor holds is searched on the server. */
function Goods({ chosen, only, full, onPick, readOnly }: { chosen: string[]; only?: boolean; full?: boolean; onPick: (id: string, on: boolean) => void; readOnly?: boolean }) {
  const { lang, t } = useWords(), { products } = useContext(ShopContext), goods = useContext(GoodsContext);
  const { account, store, total, learn } = goods, none = useNoGoods(), nameOne = useProductName(), group = useId();
  const [search, setSearch] = useState(""), [found, setFound] = useState<{ search: string; total: number; ids: string[] } | "failed" | null>(null);
  const published = products.filter(one => one.published), more = total > published.length, wanted = search.trim();
  useEffect(() => {
    if (!more || !wanted) return;
    let over = false;
    const wait = setTimeout(async () => {
      const answer = await findProducts(account, store, { search: wanted });
      if (over) return;
      if (typeof answer === "string") return setFound("failed");
      learn(answer.list);
      setFound({ search: wanted, total: answer.total, ids: answer.list.map(({ id }) => id) });
    }, 300);
    return () => { over = true; clearTimeout(wait); };
  }, [more, wanted, account, store, learn]);
  const has = ({ name }: ShopProduct) => [name.ar, name.en].some(one => one.toLocaleLowerCase().includes(wanted.toLocaleLowerCase()));
  const answer = found && found !== "failed" && found.search === wanted ? found : null;
  const hits = !wanted ? published : answer ? answer.ids.flatMap(id => published.filter(one => one.id === id)) : published.filter(has);
  const rest = wanted ? answer ? answer.total - answer.ids.length : 0 : total - hits.length;
  const line = (id: string) => (
    <li key={id}><label><input type={only ? "radio" : "checkbox"} name={group} checked={chosen.includes(id)} disabled={readOnly || full && !chosen.includes(id)} onChange={event => onPick(id, event.target.checked)} /><bdi>{nameOne(id)}</bdi></label></li>
  );
  return <>
    {none ? <p className={css.hint}>{none}</p> : total > 10 && !readOnly && <input type="search" value={search} aria-label={t("ابحث باسم المنتج", "Search by product name")} placeholder={t("ابحث باسم المنتج", "Search by product name")} onChange={event => setSearch(event.target.value)} />}
    <ul>{[...chosen, ...hits.map(({ id }) => id).filter(id => !chosen.includes(id))].map(line)}</ul>
    {wanted && <p className={css.hint} role="status">{found === "failed" && more ? t("تعذّر البحث الآن. حاول مرة أخرى.", "Searching did not work just now. Try again.")
      : more && !answer ? t("جارٍ البحث", "Searching") : t(`النتائج: ${answer?.total ?? hits.length}`, `Found: ${answer?.total ?? hits.length}`)}</p>}
    {rest > 0 && <p className={css.hint}>{t(`و${rest.toLocaleString("en-US")} غيرها. ابحث بالاسم لتجدها.`, `And ${rest.toLocaleString("en-US")} more. Search by name to find them.`)}</p>}
  </>;
}

type Link = { kind: string } & Record<string, string>;
function LinkBox({ label, value, onChange, readOnly, sections }: BoxProps<Link> & { sections: [string, string][] }) {
  const { lang, t } = useWords(), { categories } = useContext(GoodsContext), nameOne = useProductName();
  const options: Record<string, [string, string][]> = {
    section: sections, category: categories.map(slug => [slug, categoryName(slug, lang)]),
    policy: policies.map(name => [name, policyWords[name]![lang]]), contact: contacts.map(name => [name, contactWords[name]![lang]]),
  };
  const [half, setHalf] = useState("");
  const kind = half || value?.kind || "", needs = targets[kind as keyof typeof targets];
  const which = value?.kind && targets[value.kind as keyof typeof targets], old = which && value[which];
  const leads = !value ? "" : [targetWords[value.kind]?.[lang], old && (which === "product" ? nameOne(old) : options[which!]?.find(([name]) => name === old)?.[1])].filter(Boolean).join(": ");
  return (
    <div className={css.group}>
      <Pick label={label} value={kind} readOnly={readOnly} none={t("لا يؤدي إلى مكان", "Leads nowhere")}
        options={Object.keys(targets).map(name => [name, targetWords[name]![lang]])}
        onChange={next => {
          const more = next && targets[next as keyof typeof targets];
          // Half a link would be refused by the server. It waits here for its second part, and the page keeps the old one until then.
          setHalf(more && next !== value?.kind ? next : "");
          if (!more) onChange(next ? { kind: next } as Link : null);
        }} />
      {half && <p className={css.hint} role="status">{t("اختر أدناه ليتغير الرابط.", "Choose below to change the link.")} {leads ? <>{t("حتى ذلك الحين يؤدي إلى: ", "Until then it leads to: ")}<bdi>{leads}</bdi></> : t("حتى ذلك الحين لا يؤدي إلى مكان.", "Until then it leads nowhere.")}</p>}
      {needs === "product" && <fieldset className={css.products}><legend>{targetWords[kind]![lang]}</legend>
        <Goods only chosen={value?.product && !half ? [value.product] : []} readOnly={readOnly} onPick={id => { setHalf(""); onChange({ kind, product: id } as Link); }} /></fieldset>}
      {needs && options[needs] && <Pick label={targetWords[kind]![lang]} value={half ? null : value?.[needs]} readOnly={readOnly} none={t("اختر", "Choose")}
        options={value?.[needs] && !options[needs].some(([name]) => name === value[needs]) ? [...options[needs], [value[needs], t("غير موجود", "No longer there")]] : options[needs]}
        onChange={which => { if (which) { setHalf(""); onChange({ kind, [needs]: which } as Link); } }} />}
    </div>
  );
}

function ProductsBox({ label, value, onChange, readOnly, max }: BoxProps<{ product: string }[]> & { max: number }) {
  const chosen = (value ?? []).map(({ product }) => product);
  const flip = (id: string, on: boolean) => onChange((on ? [...chosen, id] : chosen.filter(one => one !== id)).map(product => ({ product })));
  return (
    <fieldset className={css.products}>
      <legend>{label} <bdi>({chosen.length}/{max})</bdi></legend>
      <Goods chosen={chosen} full={chosen.length >= max} onPick={flip} readOnly={readOnly} />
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
    case "yes": return <Switch {...same} on={field.on} />;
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
