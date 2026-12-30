import { Image as ImageIcon, ImagePlus } from "lucide-react";
import type { Ref } from "react";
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
export function NeedsStep({ lang, form, errors, edit, hidden, headingRef }: StepProps & {
  hidden: boolean; headingRef?: Ref<HTMLHeadingElement>;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const pair = (name: LabelField) => (["ar", "en"] as const).map(language => (
    <DraftField key={name + language} lang={lang} field={`${name}.${language}`} errors={errors}
      label={t(...names[name]) + (language === "ar" ? t(" بالعربية", " in Arabic") : t(" بالإنجليزية", " in English"))}>
      {/* The error of one language is answered in either box: by writing the one, or by clearing the other. */}
      {box => <span className={base.box}><input {...box} lang={language} dir={language === "ar" ? "rtl" : "ltr"} autoComplete="off" value={form[name][language]}
        onChange={event => edit({ [name]: { ...form[name], [language]: event.target.value } }, `${name}.ar`, `${name}.en`)} /></span>}
    </DraftField>
  ));
  const pieceUnitId = "draft-quantity-unit";
  const freeText = (name: "sku" | "sizes") => (
    <DraftField lang={lang} field={name} label={t(...others[name])} errors={errors}>
      {box => <span className={base.box}><input {...box} dir="auto" autoComplete="off" value={form[name]} onChange={event => edit({ [name]: event.target.value }, name)} /></span>}
    </DraftField>
  );
  return (
    <div className={css.needsCards} hidden={hidden}>
      <section className={base.card} aria-labelledby="step-needs">
        <div className={base.cardHead + " " + css.needsHead}>
          <h2 id="step-needs" ref={headingRef} tabIndex={-1}>{t("نوع المنتج", "Product type")}</h2>
          <p>{t("كل الحقول اختيارية في المسودة. لكل اسم خانتان، بالعربية وبالإنجليزية: املأهما معًا أو اتركهما فارغتين معًا. لا يُترجم الاسم ولا يُنسخ من لغة إلى أخرى.",
            "Every field is optional in a draft. Each name has two boxes, Arabic and English: fill in both, or leave both empty. Names are not translated, and not copied from one to the other.")}</p>
        </div>
        <div className={base.terms + " " + css.needsGrid}>
          <div className={css.needsPair}>{pair("category")}</div>
          <div className={css.needsPair}>{pair("productType")}</div>
          <div className={css.needsImages} role="group" aria-labelledby="draft-images">
            <b id="draft-images">{t("صور المنتج", "Product images")}</b>
            <p id="draft-images-why">{t("لا يمكن إضافة صور إلى هذه المسودة.", "Images cannot be added to this draft.")}</p>
            <div className={css.needsTiles}>
              {[0, 1, 2].map(position => (
                <span key={position} aria-hidden="true"><ImageIcon size={24} strokeWidth={1.5} /></span>
              ))}
              <button type="button" disabled aria-describedby="draft-images-why">
                <ImagePlus size={24} strokeWidth={1.5} aria-hidden="true" />
                <span>{t("إضافة صورة", "Add image")}</span>
              </button>
            </div>
          </div>
          <div className={css.needsCode}>{freeText("sku")}</div>
        </div>
      </section>
      <section className={base.card} aria-labelledby="step-specifications">
        <div className={base.cardHead + " " + css.needsHead}>
          <h2 id="step-specifications">{t("المواصفات", "Specifications")}</h2>
          <p>{t("حدد المواصفات المطلوبة للمنتج.", "Set the specifications the product needs.")}</p>
        </div>
        <div className={base.terms + " " + css.needsGrid}>
          <DraftField lang={lang} field="quantity" label={t(...others.quantity)} errors={errors} wide>
            {box => (
              <span className={base.box + " " + css.needsQuantity}>
                <label className={css.needsQuantitySurface} htmlFor={box.id} aria-hidden="true" />
                <input {...box} aria-describedby={box["aria-describedby"] ? box["aria-describedby"] + " " + pieceUnitId : pieceUnitId}
                  inputMode="numeric" autoComplete="off" value={form.quantity} onChange={event => edit({ quantity: event.target.value }, "quantity")} />
                <span id={pieceUnitId} className={base.unit}>{t("قطعة", "pieces")}</span>
              </span>
            )}
          </DraftField>
          <div className={css.needsPair}>{pair("color")}</div>
          <div className={css.needsSize}>{freeText("sizes")}</div>
          <div className={css.needsPair}>{pair("print")}</div>
          <div className={css.needsPair}>{pair("fabric")}</div>
          <DraftField lang={lang} field="notes" label={t(...others.notes)} errors={errors} wide>
            {box => <textarea {...box} rows={4} value={form.notes} onChange={event => edit({ notes: event.target.value }, "notes")} />}
          </DraftField>
        </div>
      </section>
    </div>
  );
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
