"use client";
// The commission that a vendor offers to marketers, and a discount code to give them. The server counts no marketer, no order
// and no sale of theirs yet and pays nothing, so the four figures of the picture are one sentence.
import { useEffect, useRef, useState } from "react";
import { makeCoupon, noCoupon, readCoupon, readProgram, readRate, saveRate, startCoupon, type Coupon, type CouponErrors, type CouponText, type Program } from "../../lib/affiliate";
import { today } from "../../lib/bookings";
import type { Locale } from "../../lib/catalog";
import { failureWords, servicesPage, servicesTitle } from "../../lib/services";
import { ServicesHead, ServiceSign } from "./services";
import base from "./services.module.css";
import css from "./affiliate.module.css";

const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;
const main = base.button + " " + base.main, edge = base.button + " " + base.edge;

export function Affiliate({ lang, account, store, program, canSave, canCode, canStart }: {
  lang: Locale; account: string; store: string; program: Program;
  /** Whether this person may change the commission, write a discount code, and start one. */
  canSave: boolean; canCode: boolean; canStart: boolean;
}) {
  const t = say(lang);
  return (
    <div className={base.page}>
      <ServicesHead lang={lang} title={t("التسويق بالعمولة", "Affiliate marketing")} trail={[{ title: servicesTitle, href: servicesPage(store) }]}
        text={t("العمولة التي يعرضها متجرك على من يسوّق لمنتجاته.", "The commission your store offers to people who market its products.")} />
      <p className={css.note}><strong>{t("لا يُحسب شيء بعد.", "Nothing is counted yet.")}</strong> {t("لا يسجّل سوقك المسوّقين ولا طلباتهم ومبيعاتهم حتى الآن، ولا تُستحق أو تُدفع أي عمولة. يمكنك تحديد النسبة من الآن.",
        "Souqak does not record marketers, their orders or their sales so far, and no commission is owed or paid. You can already set the percentage.")}</p>
      <div className={canCode ? css.two : undefined}>
        <Rate lang={lang} account={account} store={store} first={program} write={canSave} />
        {canCode && <Code lang={lang} account={account} store={store} canStart={canStart} />}
      </div>
      <section className={base.card + " " + css.box} aria-labelledby="link">
        <h2 id="link"><ServiceSign name="link" />{t("رابط الإحالة", "Referral link")}</h2>
        <p className={css.hint}>{t("لا يوجد رابط بعد: لا يحسب سوقك زيارات الروابط ولا مبيعاتها حتى الآن. سيظهر هنا عندما يعمل.", "There is no link yet: Souqak does not count visits or sales of links so far. It will stand here once it works.")}</p>
      </section>
    </div>
  );
}

function Rate({ lang, account, store, first, write }: { lang: Locale; account: string; store: string; first: Program; write: boolean }) {
  const t = say(lang), field = useRef<HTMLInputElement>(null), working = useRef(false);
  const [saved, setSaved] = useState(first), [text, setText] = useState(first.rate === null ? "" : String(first.rate));
  const [wrong, setWrong] = useState(false), [trouble, setTrouble] = useState(""), [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  const { least, most, rate } = saved, typed = readRate(text, saved), changed = typed === null ? text.trim() !== "" : typed !== rate;
  useEffect(() => {
    if (!changed) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [changed]);
  const type = (value: string) => { setText(value); setWrong(false); setSaid(""); };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (working.current) return;
    setTrouble(""); setSaid("");
    if (typed === null) { setWrong(true); return field.current?.focus(); }
    if (typed === rate) return setSaid(t("هذه النسبة محفوظة بالفعل.", "This percentage is already saved."));
    working.current = true; setBusy(true);
    let answer = await saveRate(account, store, typed, saved.revision);
    if (answer.ok) { setSaved(answer.value); setText(String(answer.value.rate)); setSaid(t("حُفظت نسبة العمولة.", "The commission is saved.")); }
    else {
      setTrouble(failureWords(answer.code, lang));
      // The typed number stays, beside the one that is kept now.
      if (answer.code === "stale" && (answer = await readProgram(account, store)).ok) setSaved(answer.value);
    }
    working.current = false; setBusy(false);
  }
  return (
    <form className={base.card + " " + css.box} onSubmit={save} noValidate aria-labelledby="rate-title">
      <h2 id="rate-title"><ServiceSign name="affiliate" />{t("نسبة العمولة", "Commission rate")}</h2>
      {write && <>
        <label htmlFor="rate">{t(`النسبة للمسوّقين، من ${least} إلى ${most}%`, `Percentage for marketers, ${least} to ${most}%`)}</label>
        <span className={css.unit}><input ref={field} id="rate" inputMode="numeric" autoComplete="off" maxLength={6} value={text} onChange={event => type(event.target.value)} aria-invalid={wrong || undefined} aria-describedby={wrong ? "rate-wrong" : undefined} /><span aria-hidden="true">%</span></span>
        {wrong && <p id="rate-wrong" className={css.wrong}>{t(`اكتب رقماً كاملاً من ${least} إلى ${most}.`, `Write a whole number from ${least} to ${most}.`)}</p>}
        <input className={css.slider} type="range" min={least} max={most} step={1} value={typed ?? rate ?? least} onChange={event => type(event.target.value)}
          aria-label={t("نسبة العمولة", "Commission rate")} aria-valuetext={typed === null && rate === null ? t("لم تُحدد بعد", "Not set yet") : `${typed ?? rate}%`}
          style={{ "--part": `${((typed ?? rate ?? least) - least) / (most - least) * 100}%` } as React.CSSProperties} />
        <span className={css.ends} aria-hidden="true"><span>{least}%</span><span>{most}%</span></span>
      </>}
      <p className={rate === null ? css.hint : css.now}>{rate === null ? t("لم تُحفظ أي نسبة بعد.", "No percentage is saved yet.")
        : <><strong>{t(`النسبة المحفوظة: ${rate}%`, `Saved percentage: ${rate}%`)}</strong> {t(`أي ${rate} ريال من كل 100 ريال مبيعات.`, `That is ${rate} riyals of every 100 riyals sold.`)}</>}</p>
      {trouble && <p className={css.trouble} role="alert">{trouble}</p>}
      <p className={css.said} role="status">{said}</p>
      {write ? <button className={main} disabled={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ نسبة العمولة", "Save the commission")}</button>
        : <p className={css.hint}>{t("يمكنك رؤية النسبة فقط.", "You can only look at the percentage.")}</p>}
    </form>
  );
}

function Code({ lang, account, store, canStart }: { lang: Locale; account: string; store: string; canStart: boolean }) {
  const t = say(lang), form = useRef<HTMLFormElement>(null), working = useRef(false), key = useRef("");
  const [text, setText] = useState<CouponText>(noCoupon), [errors, setErrors] = useState<CouponErrors>({});
  const [trouble, setTrouble] = useState(""), [busy, setBusy] = useState(false), [made, setMade] = useState<Coupon | null>(null);
  useEffect(() => { if (Object.keys(errors).length) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [errors]);
  // Another content is another coupon, so it gets another key. The same content keeps its key, also after a lost answer.
  const set = (name: keyof CouponText, value: string) => { key.current = ""; setText(now => ({ ...now, [name]: value })); setErrors(({ [name]: _, ...rest }) => rest); };

  async function run(work: () => ReturnType<typeof makeCoupon>) {
    if (working.current) return;
    working.current = true; setBusy(true); setTrouble("");
    const answer = await work();
    if (answer.ok) setMade(answer.value.coupon);
    else {
      const { code, ...fields } = answer.fields;
      const known = Object.fromEntries(Object.entries({ ...fields, ...(code && { code }) }).filter(([name]) => name in noCoupon)) as CouponErrors;
      setErrors(answer.code === "taken" ? { code: "taken" } : known);
      setTrouble(answer.code === "taken" ? "" : failureWords(answer.code, lang));
    }
    working.current = false; setBusy(false);
  }
  function make(event: React.FormEvent) {
    event.preventDefault();
    const found = readCoupon(text);
    if ("errors" in found) { setTrouble(""); return setErrors(found.errors); }
    key.current ||= crypto.randomUUID();
    void run(() => makeCoupon(account, store, key.current, found.coupon));
  }
  const words: Record<string, string> = {
    required: t("هذه الخانة مطلوبة.", "This field is required."), invalid: t("القيمة غير صحيحة.", "This value is not right."), too_long: t("النص طويل جداً.", "This is too long."),
    taken: t("لدى متجرك كود بهذا الاسم. اختر غيره.", "Your store already has this code. Choose another one."),
    before_start: t("تاريخ الانتهاء قبل تاريخ البداية.", "The end is before the start."), past: t("هذا التاريخ مضى.", "This day is over."),
  };
  const field = (name: Exclude<keyof CouponText, "kind">, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}, hint = "") => {
    const wrong = errors[name], about = [hint && `coupon-${name}-hint`, wrong && `coupon-${name}-wrong`].filter(Boolean).join(" ");
    return (
      <div>
        <label htmlFor={"coupon-" + name}>{label}</label>
        <input id={"coupon-" + name} value={text[name]} onChange={event => set(name, event.target.value)} autoComplete="off" aria-invalid={wrong ? true : undefined} aria-describedby={about || undefined} {...more} />
        {hint && <p id={`coupon-${name}-hint`} className={css.hint}>{hint}</p>}
        {wrong && <p id={`coupon-${name}-wrong`} className={css.wrong}>{words[wrong] ?? words.invalid}</p>}
      </div>
    );
  };
  if (made) {
    const draft = made.status === "draft";
    return (
      <section className={base.card + " " + css.box} aria-labelledby="code-title">
        <h2 id="code-title">{t("كود الخصم", "Discount code")}</h2>
        <p className={draft ? css.note : css.now} role="status"><strong><bdi>{made.code}</bdi></strong> {draft ? t("محفوظ كمسودة. لا يمكن للمتسوقين استخدامه قبل تشغيله.", "is saved as a draft. Shoppers cannot use it before it is started.")
          : t("مشغّل، ويعمل في الأيام التي حددتها.", "is started and works on the days you chose.")}</p>
        {draft && !canStart && <p className={css.hint}>{t("ليس لحسابك إذن لتشغيل الأكواد في هذا المتجر.", "Your account does not have permission to start codes in this store.")}</p>}
        {trouble && <p className={css.trouble} role="alert">{trouble}</p>}
        {draft && canStart && <button type="button" className={main} disabled={busy} onClick={() => void run(() => startCoupon(account, store, made))}>{busy ? t("جارٍ التشغيل…", "Starting…") : t("تشغيل الكود", "Start the code")}</button>}
        <button type="button" className={edge} disabled={busy} onClick={() => { key.current = ""; setText(noCoupon); setErrors({}); setTrouble(""); setMade(null); }}>{t("إنشاء كود آخر", "Create another code")}</button>
      </section>
    );
  }
  return (
    <form ref={form} className={base.card + " " + css.box} onSubmit={make} noValidate aria-labelledby="code-title">
      <h2 id="code-title">{t("إنشاء كود خصم", "Create a discount code")}</h2>
      <p className={css.hint}>{t("يعطي الكود المتسوق خصماً في متجرك. لا يرتبط بمسوّق ولا يحسب عمولة.", "The code gives shoppers a discount in your store. It belongs to no marketer and counts no commission.")}</p>
      {field("name", t("اسم الكود لمتجرك", "Name of the code, for your store"), { maxLength: 100 })}
      {field("code", t("كود الخصم", "Discount code"), { maxLength: 100, dir: "ltr" }, t("مثال: SOUQAK20", "Example: SOUQAK20"))}
      <fieldset className={css.kinds}>
        <legend>{t("نوع الخصم", "Kind of discount")}</legend>
        {(["percent", "amount"] as const).map(kind => <label key={kind}><input type="radio" name="coupon-kind" checked={text.kind === kind} onChange={() => set("kind", kind)} />{kind === "percent" ? t("نسبة مئوية", "Percentage") : t("مبلغ ثابت", "Fixed amount")}</label>)}
      </fieldset>
      <div className={css.pair}>
        {field("value", text.kind === "percent" ? t("نسبة الخصم (%)", "Discount (%)") : t("مبلغ الخصم (ريال)", "Discount (SAR)"), { inputMode: "decimal", maxLength: 12 })}
        {field("useLimit", t("أقصى عدد للاستخدام (اختياري)", "Most uses (optional)"), { inputMode: "numeric", maxLength: 9 })}
        {field("startsOn", t("تاريخ البداية", "First day"), { type: "date" })}
        {field("endsOn", t("تاريخ الانتهاء", "Last day"), { type: "date", min: text.startsOn || today() })}
      </div>
      {trouble && <p className={css.trouble} role="alert">{trouble}</p>}
      <button className={main} disabled={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("إنشاء كود الخصم", "Create the discount code")}</button>
    </form>
  );
}
