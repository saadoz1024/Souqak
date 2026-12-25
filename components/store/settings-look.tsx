"use client";
// How one person sees the dashboard (V045). Nobody else sees the change, and the shop keeps its own look.
import { ALargeSmall, Check, Eye, Palette, Type } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/catalog";
import { colourOf, firstLook, fonts, lookStyle, readable, sameLook, saveLook, sizes, type Look } from "../../lib/settings";
import { about, Card, Field, goTo, Head, Refused, SaveBar, useSaving } from "./settings";
import css from "./settings-look.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
/** The first is the dashboard's own colour. It is not drawn, but without it nobody could come back to it. */
const colours: (Words & { value: string })[] = [
  { value: firstLook.colour, ar: "بنفسجي سوقك", en: "Souqak purple" }, { value: "#1f1f20", ar: "أسود", en: "Black" }, { value: "#0d9251", ar: "أخضر", en: "Green" },
  { value: "#0c8ab1", ar: "أزرق مخضر", en: "Teal" }, { value: "#3090fb", ar: "أزرق سماوي", en: "Sky blue" }, { value: "#175cf1", ar: "أزرق", en: "Blue" },
  { value: "#464ce8", ar: "نيلي", en: "Indigo" }, { value: "#7639ef", ar: "بنفسجي", en: "Violet" },
];
const fontNames: Record<Look["font"], string> = { "readex-pro": "Readex Pro", alexandria: "Alexandria", inter: "Inter", "inter-tight": "Inter Tight" };
const sizeNames: Record<Look["size"], Words> = { small: { ar: "صغير", en: "Small" }, medium: { ar: "متوسط", en: "Medium" }, large: { ar: "كبير", en: "Large" } };

export function LookSettings({ lang, account, store, first }: { lang: Locale; account: string; store: string; first: Look | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first ?? firstLook), [look, setLook] = useState(stored);
  const [code, setCode] = useState(colours.some(({ value }) => value === stored.colour) ? "" : stored.colour.slice(1).toUpperCase()), [bad, setBad] = useState(false);
  const saving = useSaving(!sameLook(stored, look) || bad);
  const shownColour = readable(look.colour), error = bad ? t("اكتب 6 خانات من الأرقام 0-9 والحروف A-F، مثل 1FD195.", "Enter 6 characters, 0-9 and A-F, such as 1FD195.") : undefined;
  function type(text: string) {
    setCode(text);
    const colour = colourOf(text);
    setBad(text.trim() !== "" && !colour);
    if (colour) setLook({ ...look, colour });
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    if (bad) { saving.say("invalid"); return goTo("look-code"); }
    const answer = await saving.run(() => saveLook(account, store, look)), saved = answer?.ok && answer.value;
    // What was chosen while this was being saved stays as it is.
    if (saved) { setStored(saved); setLook(now => now === look ? saved : now); }
  }
  return (
    <form className={shared.page} onSubmit={save} noValidate>
      <Head title={t("المظهر", "Appearance")} sub={t("تخصيص شكل لوحة التحكم بما يناسبك", "Make the dashboard look the way you like")} />
      <div className={shared.grid}>
        <Card id="colour" icon={Palette} title={t("اللون الأساسي", "Main colour")} sub={t("اختر لونك المفضل للواجهة", "Choose your favourite colour for the dashboard")}>
          <fieldset className={css.set}>
            <legend className="spoken">{t("اللون الأساسي", "Main colour")}</legend>
            <div className={css.colours}>
              {colours.map(({ value, ...name }) => (
                <label key={value} className={css.colour} title={name[lang]} style={{ "--dot": value } as React.CSSProperties}>
                  <input type="radio" name="colour" value={value} aria-label={name[lang]} checked={!bad && look.colour === value} onChange={() => { setLook({ ...look, colour: value }); setCode(""); setBad(false); }} />
                  {!bad && look.colour === value && <Check size={20} strokeWidth={3} aria-hidden="true" />}
                </label>
              ))}
            </div>
          </fieldset>
          <div className={css.own}>
            <Field id="look-code" label={t("لون مخصص", "Your own colour")} error={error} hint={t("رمز اللون من 6 خانات", "The colour's code of 6 characters")}>
              <span className={css.dot} style={{ background: look.colour }} aria-hidden="true" /><span aria-hidden="true">#</span>
              <input {...about("look-code", error, true)} dir="ltr" autoComplete="off" spellCheck={false} maxLength={7} placeholder="1FD195" value={code} onChange={event => type(event.target.value)} />
            </Field>
          </div>
        </Card>
        <div className={shared.group} style={{ gap: 16 }}>
          <Card id="font" icon={Type} title={t("الخط", "Font")} sub={t("اختر نوع الخط لحروف الواجهة", "Choose the font of the dashboard's letters")}>
            <Field id="look-font" label={t("نوع الخط", "Font")} hint={look.font.startsWith("inter") ? t("حروفه لاتينية فقط، فتظهر العربية بخط جهازك.", "It has Latin letters only, so Arabic shows in your device's font.") : undefined}>
              <select {...about("look-font", undefined, look.font.startsWith("inter"))} value={look.font} onChange={event => setLook({ ...look, font: event.target.value as Look["font"] })}>
                {[...fonts].sort(one => one === firstLook.font ? -1 : 0).map(font => <option key={font} value={font}>{fontNames[font]}</option>)}
              </select>
            </Field>
          </Card>
          <Card id="size" icon={ALargeSmall} title={t("حجم الخط", "Text size")} sub={t("اختر حجم الخط المناسب لك", "Choose the text size that suits you")}>
            <fieldset className={css.set}>
              <legend className="spoken">{t("حجم الخط", "Text size")}</legend>
              <div className={css.sizes}>
                {sizes.map(size => <label key={size} className={css.size}><input type="radio" name="size" value={size} checked={look.size === size} onChange={() => setLook({ ...look, size })} />{sizeNames[size][lang]}</label>)}
              </div>
            </fieldset>
          </Card>
        </div>
        <Card id="sample" all icon={Eye} title={t("معاينة", "Preview")} sub={t("هكذا تبدو العناوين والأزرار بعد الحفظ", "How titles and buttons look after you save")}>
          <div className={css.sample} style={lookStyle(look) as React.CSSProperties}>
            <b>{t("المنتجات", "Products")}</b><span>{t("إدارة منتجات متجرك", "Manage your store's products")}</span>
            <span className={css.sampleRow}>{t("الصفحة الحالية في القائمة", "The current page in the menu")}</span><span className={css.sampleMain}>{t("زر رئيسي", "Main button")}</span>
          </div>
          {shownColour !== look.colour && <p className={shared.hint} style={{ marginBlockStart: 8 }}>{t("نغمّق هذا اللون قليلاً في النصوص والأزرار ليبقى مقروءاً.", "We darken this colour a little in text and buttons so that it stays readable.")}</p>}
        </Card>
      </div>
      <SaveBar lang={lang} saving={saving} />
      <Refused lang={lang} code={saving.trouble} />
    </form>
  );
}
