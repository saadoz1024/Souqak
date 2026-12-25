"use client";
import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, ChevronDown, CircleCheck, ImageOff, Minus, Plus, Search, Send, Store, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { countProducts } from "../../lib/count";
import { countPieces, money } from "../../lib/supplier-orders";
import { amountText, changeQuote, checkForm, countOf, dayChoices, errorWords, formAddress, formOf, lineKey, lineLimit, lineOf, minorOf, offerOf, readProducts, readTraders, refusalWords, today, totals,
  type Attempt, type Errors, type Form, type FormLine, type Product, type ProductPage, type Quote, type Refusal, type Terms, type Trader, type TraderPage } from "../../lib/supplier-quotes";
import { categoryName } from "../../lib/vendor-products";
import { changed, moved, openQuestion } from "./question";
import { SupplierNotice } from "./supplier-frame";
import { daysWords } from "./supplier-quotes";
import shared from "./products.module.css";
import css from "./supplier-quotes.module.css";

const title = { ar: "إنشاء عرض سعر", en: "Create a quote" };
const stepWords: (readonly [string, string])[] = [["اختيار التاجر", "Choose the trader"], ["إضافة المنتجات", "Add the products"], ["تفاصيل العرض", "Quote details"]];
/** The step that holds a field. */
const stepOf = (field: string) => field === "traderId" ? 1 : field.startsWith("lines") ? 2 : 3;

/** A new quote in three steps, S003 to S005, the product window S007 and the confirmation S006. */
export function SupplierQuoteForm({ lang, owner, store, traders, quote: given, products, maySend }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  /** The first traders, null when a quote is continued: its trader stays. */
  traders: TraderPage | null;
  quote: Quote | null;
  /** The store's own products that the quote names. */
  products: Product[];
  maySend: boolean;
}) {
  const [quote, setQuote] = useState(given);
  const [trader, setTrader] = useState<Trader | null>(given?.partner ?? null);
  const [step, setStep] = useState(given ? 2 : 1);
  const [form, setForm] = useState<Form>(() => formOf(given, products));
  const [errors, setErrors] = useState<Errors>({});
  const [said, setSaid] = useState<{ text: string; refusal?: Refusal } | null>(null);
  const [sending, setSending] = useState<"draft" | "send" | null>(null);
  // No answer came back: until it is known what was saved, only the very same request may go out again.
  const [open, setOpen] = useState<Attempt | null>(null);
  const [picking, setPicking] = useState(false);
  const [done, setDone] = useState<Quote | null>(null);
  const [other, setOther] = useState(false);
  const busy = useRef(false), dirty = useRef(false), started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null), alert = useRef<HTMLParagraphElement>(null), confirm = useRef<HTMLDialogElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const list = "/supplier/quotes?" + new URLSearchParams({ store }), sum = totals(form);

  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
  // "Next" and "Send" stand at the same place, so a double click must not do both.
  useLayoutEffect(() => {
    if (!started.current) { started.current = true; return; }
    changed();
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("main")?.scrollIntoView({ block: "start" });
  }, [step]);
  useEffect(() => { if (done) openQuestion(confirm.current!); }, [done]);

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

  function show(found: Errors, refusal?: Refusal) {
    setErrors(found);
    const to = Math.min(...Object.keys(found).map(stepOf));
    if (Number.isFinite(to)) setStep(to);
    setSaid({ text: refusalWords(refusal ?? "invalid", lang), refusal: refusal ?? "invalid" });
    requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector<HTMLElement>("main [aria-invalid=true]") ?? alert.current)?.focus()));
  }
  function next() {
    if (step === 1 && !trader) return setSaid({ text: t("اختر التاجر أولًا.", "Choose the trader first."), refusal: "invalid" });
    if (step === 2) {
      const found = Object.fromEntries(Object.entries(checkForm(form, true)).filter(([name]) => stepOf(name) === 2));
      if (Object.keys(found).length) { show(found); return setSaid({ text: t("صحّح المنتجات المحددة أولًا.", "Correct the marked products first."), refusal: "invalid" }); }
    }
    setSaid(null);
    setErrors({});
    setStep(step + 1);
  }

  async function save(action: "draft" | "send") {
    if (busy.current || !trader) return;
    const wrong = open ? {} : checkForm(form, action === "send");
    if (Object.keys(wrong).length) return show(wrong);
    busy.current = true;
    const attempt: Attempt = open ?? { id: quote?.id ?? null, body: { action, key: crypto.randomUUID(), ...(quote ? { revision: quote.revision } : { traderId: trader.id }), offer: offerOf(form) } };
    setSending(attempt.body.action as "draft" | "send");
    setSaid(null);
    const answer = await changeQuote(owner, store, attempt);
    busy.current = false;
    setSending(null);
    setOpen(!answer.ok && (answer.refusal === "unconfirmed" || open && answer.refusal === "signed_out") ? attempt : null);
    changed();
    if (!answer.ok) {
      if (answer.refusal === "other_account") { dirty.current = false; setOther(true); dispatchEvent(new Event("focus")); return; }
      if (answer.refusal === "invalid" && answer.fields && Object.keys(answer.fields).length) return show(answer.fields);
      setSaid({ text: refusalWords(answer.refusal, lang), refusal: answer.refusal });
      return alert.current?.focus();
    }
    dirty.current = false;
    setErrors({});
    if (!answer.quote) return;
    setQuote(answer.quote);
    // Loading the page again goes on with this quote and does not start another one.
    history.replaceState(history.state, "", formAddress(store, answer.quote.id));
    if (attempt.body.action === "send") return setDone(answer.quote);
    setSaid({ text: t("حُفظت المسودة. لا يراها التاجر قبل أن ترسلها.", "The draft is saved. The trader cannot see it before you send it.") });
    alert.current?.focus();
  }

  if (other) return <SupplierNotice lang={lang} kind="other" title={title} />;
  const [Back, On] = lang === "ar" ? [ArrowRight, ArrowLeft] : [ArrowLeft, ArrowRight];
  const locked = !!open || !!sending;
  const wrong = (field: string) => errors[field] ? { "aria-invalid": true, "aria-describedby": "error-" + field } : {};
  const error = (field: string) => errors[field] && <p id={"error-" + field} className={css.error}>{errorWords(field, errors[field]!, lang)}</p>;
  return (
    <div className={shared.page}>
      <div className={css.top}>
        <h1>{t(title.ar, title.en)}</h1>
        <nav aria-label={t("مسار الصفحة", "Breadcrumb")}><a href={list}>{t("عروض الأسعار", "Quotes")}</a><span aria-hidden="true">/</span><span aria-current="page">{quote ? <bdi>{quote.number}</bdi> : title[lang]}</span></nav>
      </div>

      <ol className={css.steps} aria-label={t("خطوات العرض", "Steps of the quote")}>
        {stepWords.map((words, n) => <li key={words[1]} data-state={n + 1 < step ? "past" : n + 1 === step ? "now" : undefined} aria-current={n + 1 === step ? "step" : undefined}><b>{n + 1}</b><span>{t(...words)}</span></li>)}
      </ol>

      {/* While an answer is missing nothing may be changed: the same request has to go out again. */}
      <fieldset className={css.fields} disabled={locked}>
        <legend className="spoken">{t(...stepWords[step - 1]!)}</legend>
        {step === 1 && traders ? <Traders lang={lang} owner={owner} store={store} first={traders} chosen={trader} heading={heading} other={() => { setOther(true); dispatchEvent(new Event("focus")); }}
          choose={one => { dirty.current = true; setSaid(null); setErrors({}); setTrader(one); }} /> : (
          <div className={css.columns}>
            <section className={css.card} aria-labelledby="step-title">
              <div className={css.cardHead}>
                <div><h2 id="step-title" ref={heading} tabIndex={-1}>{t(...stepWords[step - 1]!)}</h2>
                  <p>{step === 2 ? t("أضف المنتجات والكميات والأسعار", "Add the products, quantities and prices") : t("حدد شروط العرض والمعلومات الأساسية", "Set the terms of the quote")}</p></div>
                {step === 2 && <button type="button" id="add-product" className={css.line} onClick={() => setPicking(true)}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة منتج", "Add a product")}</span></button>}
              </div>
              {step === 2 ? <>
                {form.lines.length ? <div className={shared.panel + " " + css.table}><table className={shared.list + " " + css.products} role="table" aria-label={t("منتجات العرض", "Products of the quote")}>
                  <thead role="rowgroup"><tr role="row">{[t("المنتج", "Product"), t("السعر (للوحدة)", "Price (each)"), t("المخزون", "Stock"), t("الحد الأدنى للطلب", "Minimum order"), t("الكمية", "Quantity"), t("حذف", "Remove")]
                    .map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
                  <tbody role="rowgroup">{form.lines.map((line, n) => {
                    const name = lang === "ar" ? line.nameAr : line.nameEn, option = lang === "ar" ? line.optionAr : line.optionEn, count = countOf(line.quantity);
                    const whole = option ? `${name} (${option})` : name, at = `lines.${n}.`;
                    return (
                      <tr role="row" key={lineKey(line)}>
                        <td role="cell" className={css.goods}><Picture store={store} id={line.pictureId} /><span><bdi>{name}</bdi>{option && <small><bdi>{option}</bdi></small>}{error(at + "productId")}{error(at + "optionId")}</span></td>
                        <td role="cell" data-l={t("السعر (للوحدة)", "Price (each)")}><span className={css.cell}><span className={css.price}><input inputMode="decimal" autoComplete="off" maxLength={14} value={line.price} aria-label={t("سعر الوحدة: ", "Price each: ") + whole} {...wrong(at + "unitPriceMinor")}
                          onChange={event => editLine(n, { price: event.target.value }, "unitPriceMinor")} /><span aria-hidden="true">{t("ر.س", "SAR")}</span></span>{error(at + "unitPriceMinor")}</span></td>
                        <td role="cell" data-l={t("المخزون", "Stock")}>{line.available == null ? <span className={shared.unknown}>{t("غير معروف", "Unknown")}</span>
                          : <span data-short={count !== null && count > line.available || undefined} className={css.stock}>{line.available === 0 ? t("نفد", "None left") : countPieces(line.available, lang)}</span>}</td>
                        <td role="cell" data-l={t("الحد الأدنى للطلب", "Minimum order")}>{line.minimum === undefined ? "-" : countPieces(line.minimum, lang)}</td>
                        <td role="cell" data-l={t("الكمية", "Quantity")}><span className={css.cell}><span className={css.amount}>
                          <button type="button" aria-label={t("إنقاص الكمية: ", "Fewer: ") + whole} aria-disabled={count === 1 || undefined} onClick={() => { if (count !== null && count > 1) editLine(n, { quantity: String(count - 1) }, "quantity"); }}><Minus size={16} aria-hidden="true" /></button>
                          <input inputMode="numeric" autoComplete="off" maxLength={9} value={line.quantity} aria-label={t("الكمية: ", "Quantity: ") + whole} {...wrong(at + "quantity")} onChange={event => editLine(n, { quantity: event.target.value }, "quantity")} />
                          <button type="button" aria-label={t("زيادة الكمية: ", "More: ") + whole} onClick={() => { if ((count ?? 0) < 1_000_000) editLine(n, { quantity: String((count ?? 0) + 1) }, "quantity"); }}><Plus size={16} aria-hidden="true" /></button></span>{error(at + "quantity")}</span></td>
                        <td role="cell" data-l={t("حذف", "Remove")}><button type="button" className={shared.act + " " + css.remove} aria-label={t("حذف من العرض: ", "Remove from the quote: ") + whole}
                          onClick={() => { edit({ lines: form.lines.filter((_, i) => i !== n) }); moved(); heading.current?.focus({ preventScroll: true }); }}><Trash2 size={18} strokeWidth={1.5} aria-hidden="true" /></button></td>
                      </tr>
                    );
                  })}</tbody>
                </table></div> : <p className={css.none}>{t("لا منتجات في العرض بعد. أضف أول منتج.", "The quote has no products yet. Add the first one.")}</p>}
                {error("lines")}
              </> : (
                <div className={css.terms}>
                  <div><label htmlFor="until">{t("آخر يوم لصلاحية العرض", "Last day of the quote")}</label>
                    <span className={css.box}><input id="until" type="date" min={today()} max="2999-12-31" value={form.terms.validUntil} {...wrong("validUntil")} onChange={event => term("validUntil", event.target.value, "validUntil")} /><CalendarDays size={20} strokeWidth={1.5} aria-hidden="true" /></span>{error("validUntil")}</div>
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
              )}
            </section>
            <div className={css.beside}>
              <section className={css.trader} aria-labelledby="trader-title">
                <h2 id="trader-title">{t("التاجر المختار", "Chosen trader")}</h2>
                <span className={css.shop}><Store size={36} strokeWidth={1.5} aria-hidden="true" /></span>
                <p><bdi>{trader?.name[lang]}</bdi></p>
                {!quote && <button type="button" className={css.line} onClick={() => { setSaid(null); setErrors({}); setStep(1); }}>{t("تغيير التاجر", "Change the trader")}</button>}
              </section>
              <section className={css.card} aria-labelledby="sum-title">
                <h2 id="sum-title">{t("ملخص العرض", "Quote summary")}</h2>
                <dl className={css.sum}>
                  <div><dt>{t("المجموع الفرعي", "Subtotal")} ({countProducts(form.lines.length, lang)})</dt><dd><bdi>{money(sum.subtotal, lang)}</bdi></dd></div>
                  {sum.discount > 0 && <div data-good=""><dt>{t("التوفير", "Savings")}</dt><dd><bdi>-{money(sum.discount, lang)}</bdi></dd></div>}
                  <div data-good={sum.shipping === 0 ? "" : undefined}><dt>{t("الشحن", "Shipping")}</dt><dd>{sum.shipping === null ? t("لم يُحدد بعد", "Not set yet") : sum.shipping ? <bdi>{money(sum.shipping, lang)}</bdi> : t("مجاني", "Free")}</dd></div>
                  <div className={css.total}><dt>{t("الإجمالي المقدر", "Estimated total")}</dt><dd><bdi>{money(sum.total, lang)}</bdi></dd></div>
                </dl>
                {sum.open && <p className={css.hint}>{t("منتجات بلا سعر أو كمية صحيحة ليست في المجموع.", "Products without a right price or quantity are not in the total.")}</p>}
              </section>
            </div>
          </div>
        )}
      </fieldset>

      <div className={css.foot}>
        <p ref={alert} tabIndex={-1} className={css.said} data-bad={said?.refusal ? "" : undefined} role={said?.refusal ? "alert" : "status"}>{said?.text}
          {said?.refusal === "signed_out" && <> <a target="_blank" href={"/sign-in?next=" + encodeURIComponent(list) + "&ended=1"}>{t("تسجيل الدخول في نافذة جديدة", "Sign in, in a new window")}</a></>}
          {(said?.refusal === "stale" || said?.refusal === "closed" || said?.refusal === "missing") && <> <a href={quote ? list + "&quote=" + quote.id : list}>{t("افتح العرض كما هو الآن", "Open the quote as it is now")}</a></>}</p>
        <div className={css.buttons}>
          {open ? <button type="button" className={css.main} aria-disabled={!!sending || undefined} onClick={() => void save("draft")}>{sending ? t("جارٍ الحفظ…", "Saving…") : t("أعد المحاولة", "Try again")}</button> : <>
            {step > 1 && <button type="button" className={css.second} aria-disabled={locked || undefined} onClick={() => void save("draft")}><Bookmark size={20} strokeWidth={1.5} aria-hidden="true" /><span>{sending === "draft" ? t("جارٍ الحفظ…", "Saving…") : t("حفظ كمسودة", "Save as a draft")}</span></button>}
            {step === 1 || step === 2 && quote ? <a className={css.line} href={list}>{t("إلغاء", "Cancel")}</a>
              : <button type="button" className={css.line} aria-disabled={locked || undefined} onClick={() => { if (locked) return; setSaid(null); setErrors({}); setStep(step - 1); }}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة", "Back")}</span></button>}
            {step < 3 ? <button type="button" className={css.main} aria-disabled={locked || undefined} onClick={() => { if (!locked) next(); }}><span>{t("التالي", "Next")}</span><On size={20} strokeWidth={1.5} aria-hidden="true" /></button>
              : maySend && <button type="button" className={css.main} aria-disabled={locked || undefined} onClick={() => void save("send")}><Send size={20} strokeWidth={1.5} aria-hidden="true" /><span>{sending === "send" ? t("جارٍ الإرسال…", "Sending…") : t("إرسال العرض للتاجر", "Send the quote")}</span></button>}
          </>}
        </div>
        {step === 3 && !maySend && <p className={css.hint}>{t("ليست لديك صلاحية لإرسال العروض. احفظ مسودة ليرسلها زميلك.", "You do not have the right to send quotes. Save a draft, so that a colleague can send it.")}</p>}
      </div>

      {picking && <Picker lang={lang} owner={owner} store={store} there={form.lines} other={() => { setPicking(false); setOther(true); dispatchEvent(new Event("focus")); }}
        close={added => { setPicking(false); if (added.length) edit({ lines: [...form.lines, ...added] }); changed(); requestAnimationFrame(() => document.getElementById("add-product")?.focus({ preventScroll: true })); }} />}

      {done && <dialog ref={confirm} className={css.done} aria-labelledby="done-title" aria-describedby="done-text" onCancel={event => { event.preventDefault(); location.assign(list + "&tab=progress"); }}>
        <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} onClick={() => location.assign(list + "&tab=progress")}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
        <span className={css.big}><CircleCheck size={64} strokeWidth={1.25} aria-hidden="true" /></span>
        <h2 id="done-title">{t("أُرسل عرض السعر", "The quote is sent")}</h2>
        <p id="done-text">{t("وصل العرض إلى التاجر، ويمكنه الآن أن يقبله أو يرفضه.", "The trader has the quote now, and can accept or decline it.")}</p>
        <p className={css.number}>{t("رقم العرض:", "Quote number:")} <bdi>{done.number}</bdi></p>
        <button type="button" data-safe className={css.main} onClick={() => location.assign(list + "&tab=progress")}>{t("العودة للعروض", "Back to the quotes")}</button>
        <button type="button" className={css.second} onClick={() => location.assign(formAddress(store))}>{t("إنشاء عرض جديد", "Create another quote")}</button>
      </dialog>}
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

type Loaded<T> = T | "loading" | "failed";
/** A list that is read as the person types. Pages after the first are put behind it. */
function useFound<T extends { page: number }>(first: Loaded<T>, ask: (page: number) => Promise<T | "signed_out" | "other_account" | null>, join: (before: T, more: T) => T, other: () => void) {
  const [found, setFound] = useState<Loaded<T>>(first);
  const [more, setMore] = useState<"loading" | "failed" | null>(null);
  const turn = useRef(0);
  useEffect(() => () => { turn.current++; }, []);
  async function load(page = 1) {
    const mine = ++turn.current;
    if (page === 1) { setFound("loading"); setMore(null); } else setMore("loading");
    const answer = await ask(page);
    if (mine !== turn.current) return;
    if (answer === "other_account") return other();
    if (answer === null || answer === "signed_out") return page === 1 ? setFound("failed") : setMore("failed");
    setMore(null);
    setFound(now => page === 1 || typeof now === "string" ? answer : join(now, answer));
  }
  return { found, more, load };
}

const without = <T extends { id: string }>(before: T[], more: T[]) => [...before, ...more.filter(({ id }) => !before.some(one => one.id === id))];

/** S003. Only stores that asked this supplier before: the server knows no others. */
function Traders({ lang, owner, store, first, chosen, heading, choose, other }: {
  lang: Locale; owner: string; store: string; first: TraderPage; chosen: Trader | null; heading: React.RefObject<HTMLHeadingElement | null>; choose: (trader: Trader) => void; other: () => void;
}) {
  const [words, setWords] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), asked = useRef("");
  const { found, more, load } = useFound<TraderPage>(first, page => readTraders(owner, store, asked.current, page), (before, next) => ({ ...next, traders: without(before.traders, next.traders) }), other);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (value: string) => { asked.current = value.trim().slice(0, 100); void load(); };
  return (
    <section className={css.card} aria-labelledby="step-title">
      <div className={css.cardHead}><div><h2 id="step-title" ref={heading} tabIndex={-1}>{t("ابحث عن تاجر", "Find a trader")}</h2>
        <p>{t("يمكنك إرسال عرض إلى التجار الذين طلبوا منك عرض سعر من قبل", "You can send a quote to traders who asked you for one before")}</p></div></div>
      {first.total > 0 && <label className={shared.find + " " + css.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" />
        <input type="search" value={words} maxLength={100} aria-label={t("ابحث باسم التاجر", "Search by the trader's name")} placeholder={t("ابحث باسم التاجر", "Search by the trader's name")}
          onChange={event => { const { value } = event.target; setWords(value); clearTimeout(timer.current); timer.current = setTimeout(() => look(value), 400); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); clearTimeout(timer.current); look(words); } }} /></label>}
      <Answer lang={lang} found={found} again={() => void load()} empty={!first.total ? t("لم يطلب منك أي تاجر عرض سعر بعد. عندما يصلك أول طلب تجده في عروض الأسعار.", "No trader has asked you for a quote yet. The first request will appear under Quotes.")
        : t("لا يوجد تاجر بهذا الاسم.", "No trader has this name.")} count={typeof found === "string" ? 0 : found.traders.length} />
      {typeof found !== "string" && found.traders.length > 0 && <>
        <div className={css.traders} role="radiogroup" aria-labelledby="step-title">
          {found.traders.map(one => <label key={one.id}><input type="radio" name="trader" checked={one.id === chosen?.id} onChange={() => choose(one)} />
            <span className={css.logo}><Store size={24} strokeWidth={1.5} aria-hidden="true" /></span><bdi>{one.name[lang]}</bdi></label>)}
        </div>
        <More lang={lang} state={more} left={found.total > found.traders.length} words={t("عرض المزيد من التجار", "Show more traders")} go={() => void load(found.page + 1)} />
      </>}
    </section>
  );
}

function Answer({ lang, found, count, empty, again }: { lang: Locale; found: unknown; count: number; empty: string; again: () => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (found === "failed") return <div className={css.none} role="alert"><p>{t("تعذّر تحميل القائمة.", "The list could not be loaded.")}</p><button type="button" className={css.line} onClick={again}>{t("حاول مرة أخرى", "Try again")}</button></div>;
  return <p className={found === "loading" || !count ? css.none : "spoken"} role="status">{found === "loading" ? t("جارٍ التحميل…", "Loading…") : count ? t(`${count} في القائمة`, `${count} in the list`) : empty}</p>;
}
function More({ lang, state, left, words, go }: { lang: Locale; state: "loading" | "failed" | null; left: boolean; words: string; go: () => void }) {
  if (!left) return null;
  return <div className={css.more}>{state === "failed" && <p role="alert">{lang === "ar" ? "تعذّر تحميل المزيد." : "More could not be loaded."}</p>}
    <button type="button" className={css.second} aria-disabled={state === "loading" || undefined} onClick={() => { if (state !== "loading") go(); }}><span>{state === "loading" ? lang === "ar" ? "جارٍ التحميل…" : "Loading…" : words}</span><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>;
}

/** S007. What is chosen here joins the quote only with the button at the bottom. */
function Picker({ lang, owner, store, there, close, other }: { lang: Locale; owner: string; store: string; there: FormLine[]; close: (added: FormLine[]) => void; other: () => void }) {
  const [words, setWords] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [picked, setPicked] = useState<FormLine[]>([]);
  const [options, setOptions] = useState<Readonly<Record<string, string>>>({});
  const box = useRef<HTMLDialogElement>(null), search = useRef<HTMLInputElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef({ words: "", category: "" }), ended = useRef(false);
  const { found, more, load } = useFound<ProductPage>("loading", page => readProducts(owner, store, asked.current.words, asked.current.category, page), (before, next) => ({ ...next, products: without(before.products, next.products) }), other);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const full = there.length + picked.length >= lineLimit;
  useLayoutEffect(() => { box.current!.showModal(); search.current?.focus(); changed(); void load(); return () => clearTimeout(timer.current); }, []);
  useEffect(() => { if (typeof found !== "string") setCategories(found.categories); }, [found]);
  function look(change: Partial<typeof asked.current>) { clearTimeout(timer.current); asked.current = { ...asked.current, ...change }; void load(); }
  function end(added: FormLine[]) { if (ended.current) return; ended.current = true; box.current?.close(); close(added); }

  return (
    <dialog ref={box} className={css.picker} aria-labelledby="picker-title" onCancel={event => { event.preventDefault(); end([]); }} onClose={() => end([])}>
      <header><div><h2 id="picker-title">{t("إضافة منتج جديد", "Add a product")}</h2><p>{t("ابحث عن منتج وأضفه إلى عرض السعر", "Find a product and add it to the quote")}</p></div>
        <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} onClick={() => end([])}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></header>
      <div className={css.pickFilters}>
        <label className={shared.pick}><span>{t("التصنيف:", "Category:")}</span><select value={category} onChange={event => { setCategory(event.target.value); look({ category: event.target.value }); }}>
          <option value="">{t("الكل", "All")}</option>{categories.map(one => <option key={one} value={one}>{categoryName(one, lang)}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>
        <label className={shared.find}><Search size={20} strokeWidth={1.5} aria-hidden="true" /><input ref={search} type="search" value={words} maxLength={100} aria-label={t("ابحث باسم المنتج", "Search by the product's name")} placeholder={t("ابحث باسم المنتج", "Search by the product's name")}
          onChange={event => { const { value } = event.target; setWords(value); clearTimeout(timer.current); timer.current = setTimeout(() => look({ words: value.trim() }), 400); }} /></label>
      </div>
      <div className={css.pickBody} tabIndex={0} role="group" aria-label={t("المنتجات", "Products")}>
        <Answer lang={lang} found={found} again={() => void load()} count={typeof found === "string" ? 0 : found.products.length}
          empty={words || category ? t("لا يوجد منتج مطابق. غيّر البحث أو التصنيف.", "No product matches. Change the search or the category.") : t("لا منتجات في متجرك بعد.", "Your store has no products yet.")} />
        {typeof found !== "string" && found.products.length > 0 && <>
          <ul className={css.goodsGrid}>{found.products.map(product => {
            const option = product.options?.find(({ id }) => id === options[product.id]) ?? product.options?.[0];
            const line = lineOf(product, option), key = lineKey(line), name = lang === "ar" ? product.nameAr : product.nameEn;
            const inside = there.some(one => lineKey(one) === key), chosen = picked.some(one => lineKey(one) === key);
            const none = !!product.options && !option;
            return (
              <li key={product.id} data-on={chosen || undefined}>
                <Picture store={store} id={product.pictureId} />
                <h3><bdi>{name}</bdi></h3>
                {option && <label className={shared.pick}><span className="spoken">{t("الخيار: ", "Option: ") + name}</span><select value={option.id} onChange={event => setOptions(now => ({ ...now, [product.id]: event.target.value }))}>
                  {product.options!.map(one => <option key={one.id} value={one.id}>{lang === "ar" ? one.labelAr : one.labelEn}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></label>}
                <b><bdi>{money((option ?? product).unitPriceMinor, lang)}</bdi></b>
                <p>{t("المخزون: ", "Stock: ")}{line.available == null ? t("غير معروف", "unknown") : countPieces(line.available, lang)}</p>
                {inside ? <p className={css.inside}>{t("في العرض", "In the quote")}</p> : none ? <p className={css.inside}>{t("لا خيارات متاحة", "No options available")}</p>
                  : <button type="button" className={css.line} aria-pressed={chosen} aria-disabled={!chosen && full || undefined} aria-label={(chosen ? t("تمت الإضافة: ", "Added: ") : t("إضافة: ", "Add: ")) + name}
                    onClick={() => { if (chosen) setPicked(picked.filter(one => lineKey(one) !== key)); else if (!full) setPicked([...picked, line]); }}>{chosen && <Check size={20} strokeWidth={1.5} aria-hidden="true" />}<span>{chosen ? t("تمت الإضافة", "Added") : t("إضافة", "Add")}</span></button>}
              </li>
            );
          })}</ul>
          <More lang={lang} state={more} left={found.total > found.products.length} words={t("عرض المزيد من المنتجات", "Show more products")} go={() => void load(found.page + 1)} />
        </>}
      </div>
      <footer><p role="status">{full ? t(`يتسع العرض لـ ${lineLimit} منتج فقط.`, `A quote holds ${lineLimit} products at most.`) : picked.length ? t(`المحدد: ${countProducts(picked.length, lang)}`, `Chosen: ${countProducts(picked.length, lang)}`) : t("لم تحدد منتجًا بعد", "Nothing chosen yet")}</p>
        <button type="button" className={css.line} onClick={() => end([])}>{t("إلغاء", "Cancel")}</button>
        <button type="button" className={css.main} aria-disabled={!picked.length || undefined} onClick={() => { if (picked.length) end(picked); }}>{t("إضافة المنتجات المحددة", "Add the chosen products")}</button></footer>
    </dialog>
  );
}
