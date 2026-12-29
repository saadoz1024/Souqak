import type { Locale } from "../../lib/catalog";
import { countPieces } from "../../lib/supplier-format";
import { readQuantity, type DraftForm, type LabelField, type StepProps } from "../../lib/supplier-manufacturing-draft";
import { DraftField } from "./supplier-manufacturing-field";
import base from "./supplier-quote-form.module.css";
import css from "./supplier-manufacturing.module.css";

type Words = readonly [ar: string, en: string];
const names: Record<LabelField, Words> = {
  category: ["فئة المنتج", "Product category"], productType: ["نوع المنتج", "Product type"], color: ["اللون", "Colour"],
  print: ["الطباعة أو التطريز", "Print or embroidery"], fabric: ["القماش", "Fabric"],
};
const others = { sku: ["رمز المنتج", "Product code"], quantity: ["الكمية المطلوبة", "Quantity needed"], sizes: ["المقاسات", "Sizes"], notes: ["ملاحظات", "Notes"] } satisfies Record<string, Words>;

/** SUP-017: what should be made (S016). The five names are kept in both languages, so each has a box for each. */
export function NeedsStep({ lang, form, errors, edit }: StepProps) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const pair = (name: LabelField) => (["ar", "en"] as const).map(language => (
    <DraftField key={name + language} lang={lang} field={`${name}.${language}`} errors={errors}
      label={t(...names[name]) + (language === "ar" ? t(" بالعربية", " in Arabic") : t(" بالإنجليزية", " in English"))}>
      {/* The error of one language is answered in either box: by writing the one, or by clearing the other. */}
      {box => <span className={base.box}><input {...box} lang={language} dir={language === "ar" ? "rtl" : "ltr"} autoComplete="off" value={form[name][language]}
        onChange={event => edit({ [name]: { ...form[name], [language]: event.target.value } }, `${name}.ar`, `${name}.en`)} /></span>}
    </DraftField>
  ));
  const line = (name: "sku" | "quantity" | "sizes", more: React.InputHTMLAttributes<HTMLInputElement> = {}, wide = false) => (
    <DraftField lang={lang} field={name} label={t(...others[name])} errors={errors} wide={wide}>
      {box => <span className={base.box}><input {...box} {...more} autoComplete="off" value={form[name]} onChange={event => edit({ [name]: event.target.value }, name)} /></span>}
    </DraftField>
  );
  return <>
    <p className={css.hint}>{t("كل الحقول اختيارية في المسودة. لكل اسم خانتان، بالعربية وبالإنجليزية: املأهما معًا أو اتركهما فارغتين معًا. لا يُترجم الاسم ولا يُنسخ من لغة إلى أخرى.",
      "Every field is optional in a draft. Each name has two boxes, Arabic and English: fill in both, or leave both empty. Names are not translated, and not copied from one to the other.")}</p>
    <div className={base.terms}>
      {pair("category")}{pair("productType")}
      {line("sku", { dir: "auto" })}{line("quantity", { inputMode: "numeric" })}
      {pair("color")}
      {line("sizes", { dir: "auto" }, true)}
      {pair("print")}{pair("fabric")}
      <DraftField lang={lang} field="notes" label={t(...others.notes)} errors={errors} wide>
        {box => <textarea {...box} rows={4} value={form.notes} onChange={event => edit({ notes: event.target.value }, "notes")} />}
      </DraftField>
    </div>
  </>;
}

/** SUP-017's lines of the review: everything that was written, and what was not. */
export function NeedsReview({ lang, form }: { lang: Locale; form: DraftForm }) {
  const none = <span className={css.none}>{lang === "ar" ? "لم يُكتب" : "Not written"}</span>, at = lang === "ar" ? 0 : 1;
  const row = (name: string, words: Words, value: React.ReactNode) => <div key={name} data-line={name}><dt>{words[at]}</dt><dd>{value || none}</dd></div>;
  const label = (name: LabelField) => {
    const { ar, en } = form[name], first = lang === "ar" ? ar : en, second = lang === "ar" ? en : ar;
    return row(name, names[name], ar.trim() || en.trim() ? <><span><bdi>{first}</bdi></span><span className={css.none}><bdi lang={lang === "ar" ? "en" : "ar"}>{second}</bdi></span></> : null);
  };
  const text = (name: "sku" | "sizes" | "notes") => row(name, others[name], form[name].trim() && <bdi>{form[name].trim()}</bdi>);
  const count = form.quantity.trim() ? readQuantity(form.quantity) : null;
  return <>
    {label("category")}{label("productType")}{text("sku")}
    {row("quantity", others.quantity, typeof count === "number" ? countPieces(count, lang) : form.quantity)}
    {label("color")}{text("sizes")}{label("print")}{label("fabric")}{text("notes")}
  </>;
}
