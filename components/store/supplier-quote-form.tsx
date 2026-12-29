"use client";
import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, ChevronDown, ImageOff, Minus, Plus, Store, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { countPieces, money } from "../../lib/supplier-format";
import { amountText, changeQuote, checkForm, countOf, dayChoices, daysWords, errorWords, formAddress, formOf, lineKey, minorOf, offerOf, refusalWords, today, totals,
  type Attempt, type Errors, type Form, type FormLine, type Product, type Quote, type Refusal, type Terms } from "../../lib/supplier-quotes";
import { changed, moved } from "./question";
import { SupplierNotice } from "./supplier-frame";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import css from "./supplier-quote-form.module.css";

const title = { ar: "إنشاء عرض سعر", en: "Create a quote" };
const stepWords: (readonly [string, string])[] = [["اختيار التاجر", "Choose the trader"], ["إضافة المنتجات", "Add the products"], ["تفاصيل العرض", "Quote details"]];
/** The step that holds a field. The trader who asked is the first step, and stays. */
const stepOf = (field: string) => field.startsWith("lines") ? 2 : 3;

/** The answer to a trader's request: quantities and prices (S004), then the terms (S005). It saves a draft and sends nothing. */
export function SupplierQuoteForm({ lang, owner, store, quote: given, products }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  quote: Quote;
  /** The store's own products that the quote names. */
  products: Product[];
}) {
  const [quote, setQuote] = useState(given);
  const [step, setStep] = useState(2);
  const [form, setForm] = useState<Form>(() => formOf(given, products));
  const [errors, setErrors] = useState<Errors>({});
  const [said, setSaid] = useState<{ text: string; refusal?: Refusal } | null>(null);
  const [saving, setSaving] = useState(false);
  // No answer came back: until it is known what was saved, only the very same request may go out again.
  const [open, setOpen] = useState<Attempt | null>(null);
  const [other, setOther] = useState(false);
  const busy = useRef(false), dirty = useRef(false), started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null), alert = useRef<HTMLParagraphElement>(null), day = useRef<HTMLInputElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const list = "/supplier/quotes?" + new URLSearchParams({ store }), sum = totals(form);

  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
  // "Next" and "Save" stand at the same place, so a double click must not do both.
  useLayoutEffect(() => {
    if (!started.current) { started.current = true; return; }
    changed();
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("main")?.scrollIntoView({ block: "start" });
  }, [step]);

  function edit(change: Partial<Form>, field?: string) {
    dirty.current = true;
    setForm(now => ({ ...now, ...change }));
    setSaid(null);
    // Line numbers move when a line goes, so all their errors go with it.
    setErrors(now => Object.fromEntries(Object.entries(now).filter(([name]) => field ? name !== field : !name.startsWith("lines"))));
  }
  const term = (name: keyof Terms, value: string, field: string) => edit({ terms: { ...form.terms, [name]: value } }, field);
  const editLine = (n: number, change: Partial<FormLine>, field: string) =>
    edit({ lines: form.lines.map((line, i) => i === n ? { ...line, ...change } : line) }, `lines.${n}.${field}`);

  function show(found: Errors) {
    setErrors(found);
    setStep(Math.min(...Object.keys(found).map(stepOf)));
    setSaid({ text: refusalWords("invalid", lang), refusal: "invalid" });
    requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector<HTMLElement>("main [aria-invalid=true]") ?? alert.current)?.focus()));
  }
  function next() {
    // A missing price may wait: the summary names it, and there is no total until it is there.
    const found = Object.fromEntries(Object.entries(checkForm(form, false)).filter(([name]) => stepOf(name) === 2));
    if (Object.keys(found).length) { show(found); return setSaid({ text: t("صحّح المنتجات المحددة أولًا.", "Correct the marked products first."), refusal: "invalid" }); }
    setSaid(null);
    setErrors({});
    setStep(3);
  }

  async function save() {
    if (busy.current) return;
    const wrong: Errors = open ? {} : checkForm(form, false);
    // The browser gives a half-typed day as an empty one, so without this it would be gone without a word.
    if (!open && day.current?.validity.badInput) wrong.validUntil = "invalid";
    if (Object.keys(wrong).length) return show(wrong);
    busy.current = true;
    const attempt: Attempt = open ?? { id: quote.id, body: { action: "draft", key: crypto.randomUUID(), revision: quote.revision, offer: offerOf(form) } };
    setSaving(true);
    setSaid(null);
    const answer = await changeQuote(owner, store, attempt);
    busy.current = false;
    setSaving(false);
    setOpen(!answer.ok && (answer.refusal === "unconfirmed" || open && answer.refusal === "signed_out") ? attempt : null);
    changed();
    if (!answer.ok) {
      if (answer.refusal === "other_account") { dirty.current = false; setOther(true); return; }
      if (answer.refusal === "invalid" && answer.fields && Object.keys(answer.fields).length) return show(answer.fields);
      setSaid({ text: refusalWords(answer.refusal, lang), refusal: answer.refusal });
      return alert.current?.focus();
    }
    dirty.current = false;
    setErrors({});
    if (answer.quote) setQuote(answer.quote);
    setSaid({ text: t("حُفظت المسودة. لا يراها التاجر.", "The draft is saved. The trader cannot see it.") });
    alert.current?.focus();
  }

  if (other) return <SupplierNotice lang={lang} kind="other" title={title} />;
  const Back = lang === "ar" ? ArrowRight : ArrowLeft, On = lang === "ar" ? ArrowLeft : ArrowRight;
  const locked = !!open || saving, over = !errors.validUntil && !!form.terms.validUntil && form.terms.validUntil < today();
  const wrong = (field: string) => errors[field] ? { "aria-invalid": true, "aria-describedby": "error-" + field } : {};
  const error = (field: string) => errors[field] && <p id={"error-" + field} className={css.error}>{errorWords(field, errors[field]!, lang)}</p>;
  const lines = form.lines.map((line, n) => {
    const name = lang === "ar" ? line.nameAr : line.nameEn, option = lang === "ar" ? line.optionAr : line.optionEn;
    const amount = sum.amounts[n] ?? null, count = countOf(line.quantity);
    // What keeps this line, and so the quote, without a total.
    const lacks = amount !== null ? null : !line.price.trim() ? "price" as const : minorOf(line.price) === null || count === null ? "wrong" as const : "large" as const;
    return { line, n, name, option, whole: option ? `${name} (${option})` : name, amount, count, lacks };
  });
  const lackWords = { price: t("بلا سعر", "No price"), wrong: t("قيمة غير صحيحة", "Not a right value"), large: t("مبلغ كبير جدًا", "Too large") };
  const lacking = ([["price", t("بلا سعر بعد:", "Still without a price:")], ["wrong", t("السعر أو الكمية غير صحيحة:", "The price or quantity is not right:")], ["large", t("المبلغ كبير جدًا:", "The amount is too large:")]] as const)
    .map(([kind, words]) => ({ words, names: lines.filter(({ lacks }) => lacks === kind).map(({ whole }) => whole) })).filter(({ names }) => names.length);
  const none = <span className={css.nothing}>{t("لا إجمالي بعد", "No total yet")}</span>;
  return (
    <div className={shared.page}>
      <div className={css.top}>
        <h1>{t(title.ar, title.en)}</h1>
        <nav aria-label={t("مسار الصفحة", "Breadcrumb")}><a href={list}>{t("عروض الأسعار", "Quotes")}</a><span aria-hidden="true">/</span><span aria-current="page"><bdi>{quote.number}</bdi></span></nav>
      </div>

      <ol className={css.steps} aria-label={t("خطوات العرض", "Steps of the quote")}>
        {stepWords.map((words, n) => <li key={words[1]} data-state={n + 1 < step ? "past" : n + 1 === step ? "now" : undefined} aria-current={n + 1 === step ? "step" : undefined}><b>{n + 1}</b><span>{t(...words)}</span></li>)}
      </ol>

      {/* While an answer is missing nothing may be changed: the same request has to go out again. */}
      <fieldset className={css.fields} disabled={locked}>
        <legend className="spoken">{t(...stepWords[step - 1]!)}</legend>
        <div className={css.columns}>
          <section className={css.card} aria-labelledby="step-title">
            <div className={css.cardHead}><h2 id="step-title" ref={heading} tabIndex={-1}>{step === 2 ? t("المنتجات المطلوبة", "Products the trader asked for") : t(...stepWords[2]!)}</h2>
              <p>{step === 2 ? t("حدد الكميات والأسعار", "Set the quantities and prices") : t("حدد شروط العرض والمعلومات الأساسية", "Set the terms of the quote")}</p></div>
            {step === 2 ? <>
              <div className={shared.panel + " " + css.table}><table className={shared.list + " " + css.products} role="table" aria-label={t("منتجات العرض", "Products of the quote")}>
                <thead role="rowgroup"><tr role="row">{[t("المنتج", "Product"), t("السعر (للوحدة)", "Price (each)"), t("المخزون", "Stock"), t("الحد الأدنى للطلب", "Minimum order"), t("الكمية", "Quantity"), t("الإجمالي", "Line total")]
                  .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
                <tbody role="rowgroup">{lines.map(({ line, n, name, option, whole, amount, count, lacks }) => {
                  const at = `lines.${n}.`;
                  return (
                    <tr role="row" key={lineKey(line)}>
                      <td role="cell" className={css.goods}><Picture store={store} id={line.pictureId} /><span><bdi>{name}</bdi>{option && <small><bdi>{option}</bdi></small>}{error(at + "productId")}{error(at + "optionId")}
                        {/* Only what can no longer be offered may go: products are not chosen here. */}
                        {(errors[at + "productId"] || errors[at + "optionId"]) && lines.length > 1 && <button type="button" className={css.remove} aria-label={t("حذف من العرض: ", "Remove from the quote: ") + whole}
                          onClick={() => { edit({ lines: form.lines.filter((_, i) => i !== n) }); moved(); heading.current?.focus({ preventScroll: true }); }}><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" /><span>{t("حذف", "Remove")}</span></button>}</span></td>
                      <td role="cell" data-l={t("السعر (للوحدة)", "Price (each)")}><span className={css.cell}><span className={css.price}><input inputMode="decimal" autoComplete="off" maxLength={14} value={line.price} aria-label={t("سعر الوحدة: ", "Price each: ") + whole} {...wrong(at + "unitPriceMinor")}
                        onChange={event => editLine(n, { price: event.target.value }, "unitPriceMinor")} /><span aria-hidden="true">{t("ر.س", "SAR")}</span></span>{error(at + "unitPriceMinor")}</span></td>
                      <td role="cell" data-l={t("المخزون", "Stock")}>{line.available == null ? <span className={shared.unknown}>{t("غير معروف", "Unknown")}</span>
                        : <span data-short={count !== null && count > line.available || undefined} className={css.stock}>{line.available === 0 ? t("نفد", "None left") : countPieces(line.available, lang)}</span>}</td>
                      <td role="cell" data-l={t("الحد الأدنى للطلب", "Minimum order")}>{line.minimum === undefined ? "-" : countPieces(line.minimum, lang)}</td>
                      <td role="cell" data-l={t("الكمية", "Quantity")}><span className={css.cell}><span className={css.amount}>
                        <button type="button" aria-label={t("إنقاص الكمية: ", "Fewer: ") + whole} aria-disabled={count === 1 || undefined} onClick={() => { if (count !== null && count > 1) editLine(n, { quantity: String(count - 1) }, "quantity"); }}><Minus size={16} aria-hidden="true" /></button>
                        <input inputMode="numeric" autoComplete="off" maxLength={9} value={line.quantity} aria-label={t("الكمية: ", "Quantity: ") + whole} {...wrong(at + "quantity")} onChange={event => editLine(n, { quantity: event.target.value }, "quantity")} />
                        <button type="button" aria-label={t("زيادة الكمية: ", "More: ") + whole} onClick={() => { if ((count ?? 0) < 1_000_000) editLine(n, { quantity: String((count ?? 0) + 1) }, "quantity"); }}><Plus size={16} aria-hidden="true" /></button></span>{error(at + "quantity")}</span></td>
                      <td role="cell" data-l={t("الإجمالي", "Line total")} className={css.lineTotal}>{amount === null ? <span className={css.nothing}>{lackWords[lacks!]}</span> : <bdi>{money(amount, lang)}</bdi>}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              {error("lines")}
            </> : null}
            {/* Kept in the page while the products show: only the browser knows a half-typed day. */}
            <div className={css.terms} hidden={step === 2}>
              <div><label htmlFor="until">{t("آخر يوم لصلاحية العرض", "Last day of the quote")}</label>
                <span className={css.box}><input id="until" ref={day} type="date" min={today()} max="2999-12-31" value={form.terms.validUntil} aria-describedby={over ? "over" : undefined} {...wrong("validUntil")} onChange={event => term("validUntil", event.target.value, "validUntil")} /><CalendarDays size={20} strokeWidth={1.5} aria-hidden="true" /></span>{error("validUntil")}{over && <p id="over" className={css.warning}>{errorWords("validUntil", "in_past", lang)}</p>}</div>
              <div><p className={css.label}>{t("العملة", "Currency")}</p><p className={css.box + " " + css.fixed}>{t("ريال سعودي (SAR)", "Saudi riyal (SAR)")}</p></div>
              <div><label htmlFor="days">{t("مدة التسليم", "Delivery time")}</label>
                <span className={css.box}><select id="days" value={form.terms.days} {...wrong(errors.deliveryDaysMin ? "deliveryDaysMin" : "deliveryDaysMax")}
                  onChange={event => { term("days", event.target.value, "deliveryDaysMin"); setErrors(({ deliveryDaysMax: _, ...rest }) => rest); }}>
                  <option value="">{t("اختر المدة", "Choose")}</option>
                  {[...new Set([...dayChoices, ...(form.terms.days ? [form.terms.days] : [])])].map(one => { const [min, max] = one.split("-").map(Number) as [number, number]; return <option key={one} value={one}>{daysWords(min, max, lang)}</option>; })}
                </select><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></span>{error("deliveryDaysMin") || error("deliveryDaysMax")}</div>
              <Amount lang={lang} id="shipping" label={t("تكلفة الشحن", "Shipping cost")} value={form.terms.shipping} wrong={wrong("shippingMinor")} error={error("shippingMinor")} change={value => term("shipping", value, "shippingMinor")} />
              <Amount lang={lang} id="discount" label={t("خصم على العرض كله (اختياري)", "Discount on the whole quote (optional)")} value={form.terms.discount} wrong={wrong("discountMinor")} error={error("discountMinor")} change={value => term("discount", value, "discountMinor")} />
              <div className={css.wide}><label htmlFor="notes">{t("ملاحظات (اختياري)", "Notes (optional)")}</label>
                <textarea id="notes" rows={4} maxLength={2000} value={form.terms.notes} {...wrong("notes")} placeholder={t("أضف أي معلومات يحتاج التاجر إلى معرفتها", "Add anything the trader should know")} onChange={event => term("notes", event.target.value, "notes")} />{error("notes")}</div>
            </div>
          </section>
          <div className={css.beside}>
            <section className={css.trader} aria-labelledby="trader-title">
              <h2 id="trader-title">{t("التاجر", "Trader")}</h2>
              <span className={css.shop}><Store size={36} strokeWidth={1.5} aria-hidden="true" /></span>
              <p><bdi>{quote.partner?.name[lang]}</bdi></p>
            </section>
            <section className={css.card} aria-labelledby="sum-title">
              <h2 id="sum-title">{t("ملخص العرض", "Quote summary")}</h2>
              <dl className={css.sum}>
                <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countProducts(form.lines.length, lang)})</dt><dd>{sum.subtotal === null ? "-" : <bdi>{money(sum.subtotal, lang)}</bdi>}</dd></div>
                {sum.discount !== 0 && <div data-good={sum.discount === null ? undefined : ""}><dt>{t("التوفير", "Savings")}</dt><dd>{sum.discount === null ? lackWords.wrong : <bdi>-{money(sum.discount, lang)}</bdi>}</dd></div>}
                <div data-good={sum.shipping === 0 ? "" : undefined}><dt>{t("الشحن", "Shipping")}</dt><dd>{sum.shipping === null ? form.terms.shipping.trim() ? lackWords.wrong : t("لم يُحدد بعد", "Not set yet") : sum.shipping ? <bdi>{money(sum.shipping, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
                <div className={css.total}><dt>{t("الإجمالي المقدر", "Estimated total")}</dt><dd>{sum.total === null ? none : <bdi>{money(sum.total, lang)}</bdi>}</dd></div>
              </dl>
              <div role="status" id="lacking">{lacking.map(({ words, names }) => <p key={words} className={css.lacking}>{words} {names.map((name, n) => <span key={n}>{n > 0 && t("، ", ", ")}<bdi>{name}</bdi></span>)}</p>)}</div>
            </section>
          </div>
        </div>
      </fieldset>

      <div className={css.foot}>
        <p ref={alert} tabIndex={-1} className={css.said} data-bad={said?.refusal ? "" : undefined} role={said?.refusal ? "alert" : "status"}>{said?.text}
          {said?.refusal === "signed_out" && <> <a target="_blank" href={"/sign-in?next=" + encodeURIComponent(list) + "&ended=1"}>{t("تسجيل الدخول في نافذة جديدة", "Sign in, in a new window")}</a></>}
          {/* Opened anew, the form starts from what is stored now. */}
          {said?.refusal === "stale" && <> <a href={formAddress(store, quote.id)}>{t("افتح العرض كما هو الآن", "Open the quote as it is now")}</a></>}
          {(said?.refusal === "closed" || said?.refusal === "missing") && <> <a href={list + "&quote=" + quote.id}>{t("افتح العرض كما هو الآن", "Open the quote as it is now")}</a></>}</p>
        <div className={css.buttons}>
          {open ? <button type="button" className={quotes.main} aria-disabled={saving || undefined} onClick={() => void save()}>{saving ? t("جارٍ الحفظ…", "Saving…") : t("أعد المحاولة", "Try again")}</button> : <>
            {step === 2 ? <a className={quotes.line} href={list}>{t("إلغاء", "Cancel")}</a>
              : <button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => { if (locked) return; setSaid(null); setErrors({}); setStep(2); }}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة", "Back")}</span></button>}
            <button type="button" className={step === 2 ? quotes.second : quotes.main} aria-disabled={locked || undefined} onClick={() => void save()}><Bookmark size={20} strokeWidth={1.5} aria-hidden="true" /><span>{saving ? t("جارٍ الحفظ…", "Saving…") : t("حفظ كمسودة", "Save as a draft")}</span></button>
            {step === 2 && <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => { if (!locked) next(); }}><span>{t("التالي", "Next")}</span><On size={20} strokeWidth={1.5} aria-hidden="true" /></button>}
          </>}
        </div>
      </div>
    </div>
  );
}

function Amount({ lang, id, label, value, wrong, error, change }: { lang: Locale; id: string; label: string; value: string; wrong: object; error: React.ReactNode; change: (value: string) => void }) {
  return (
    <div><label htmlFor={id}>{label}</label>
      <span className={css.box}><input id={id} inputMode="decimal" autoComplete="off" maxLength={14} value={value} {...wrong} onChange={event => change(event.target.value)}
        onBlur={() => { const minor = minorOf(value); if (minor !== null && amountText(minor) !== value) change(amountText(minor)); }} /><span className={css.unit}>{lang === "ar" ? "ر.س" : "SAR"}</span></span>{error}</div>
  );
}

function Picture({ store, id }: { store: string; id?: string | null }) {
  return <span className={shared.picture}>{id ? <img src={`/api/files/${id}?as=${store}`} alt="" loading="lazy" /> : <ImageOff size={20} strokeWidth={1.5} aria-hidden="true" />}</span>;
}
