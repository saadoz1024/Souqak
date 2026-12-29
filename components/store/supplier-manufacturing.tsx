"use client";
import { ArrowLeft, ArrowRight, Bookmark, CircleCheck, PencilLine } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale, Text } from "../../lib/catalog";
import type { FieldError, SupplierRequest } from "../../lib/server/manufacturing";
import { askAccess, behind, checkDraft, draftAddress, draftInput, errorWords, factoriesAddress, formOf, lossOf, refusalWords, saveDraft, stepOf, steps as allSteps, unsettled,
  type Attempt, type DraftErrors, type DraftFactory, type DraftForm, type Loss, type Refusal, type Saved, type Step } from "../../lib/supplier-manufacturing-draft";
import { today } from "../../lib/supplier-quotes";
import { changed } from "./question";
import { DeliveryReview, DeliveryStep, deliveryOpen } from "./supplier-manufacturing-delivery";
import { NeedsReview, NeedsStep } from "./supplier-manufacturing-needs";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import base from "./supplier-quote-form.module.css";
import css from "./supplier-manufacturing.module.css";

const title = { ar: "مسودة طلب تصنيع", en: "Manufacturing request draft" };
const steps = allSteps.filter(step => step !== "delivery" || deliveryOpen);
const stepWords: Record<Step, readonly [ar: string, en: string]> = {
  needs: ["المنتج والمواصفات", "Product and specifications"],
  delivery: ["التسليم والتغليف", "Delivery and packaging"],
  review: ["المراجعة", "Review"],
};

/** One state for all steps, so going to and fro and changing the language lose nothing. Nothing is stored before "Save as a draft",
 * and nothing on this page sends a request, asks a price or promises a day. */
export function SupplierManufacturing({ lang, owner, store, storeName, saved: given, factory, now }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  storeName: Text;
  saved: SupplierRequest | null;
  /** The checked factory that a new draft begins with (SUP-016). */
  factory: DraftFactory | null;
  /** The server's clock when it drew this page, in milliseconds. */
  now: number;
}) {
  const [saved, setSaved] = useState(given);
  const [form, setForm] = useState<DraftForm>(() => formOf(given, factory));
  const [step, setStep] = useState<Step>("needs");
  const [errors, setErrors] = useState<DraftErrors>({});
  const [said, setSaid] = useState<{ refusal?: Refusal; more?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // No answer came back: until it is known what was saved, only the very same request may go out again.
  const [open, setOpen] = useState<Attempt | null>(null);
  /** Something half-typed that the form itself cannot hold. */
  const [partial, setPartial] = useState(false);
  const [lost, setLost] = useState<Loss | null>(null);
  const busy = useRef(false), dirty = useRef(false), started = useRef(false), reported = useRef<DraftErrors>({});
  const heading = useRef<HTMLHeadingElement>(null), alert = useRef<HTMLParagraphElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  // The page may stay open past midnight in Riyadh, and the clock of this device may be wrong: only the time that passed is taken from it.
  const [drawn] = useState(() => Date.now());
  const dayNow = () => ({ today: today(now + Math.max(0, Date.now() - drawn)), savedWish: saved?.specification.wishedOn ?? null });
  const day = dayNow(), beginning = saved ? null : factory?.id ?? null;

  /** What was typed and loaded goes, on the screen and in memory. */
  function drop(loss: Loss) {
    dirty.current = false;
    reported.current = {};
    setPartial(false);
    setLost(loss);
    setSaved(null);
    setForm(formOf(null));
    setErrors({});
    setSaid(null);
    setOpen(null);
  }

  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
  useEffect(() => {
    if (lost) return;
    let gone = false, asking = false;
    const back = async () => {
      if (asking || document.visibilityState === "hidden") return;
      asking = true;
      const loss = await askAccess(owner, store, beginning);
      asking = false;
      if (loss && !gone) drop(loss);
    };
    const kept = (event: PageTransitionEvent) => { if (event.persisted) void back(); };
    addEventListener("focus", back);
    addEventListener("pageshow", kept);
    document.addEventListener("visibilitychange", back);
    return () => { gone = true; removeEventListener("focus", back); removeEventListener("pageshow", kept); document.removeEventListener("visibilitychange", back); };
  }, [lost, owner, store, beginning]);
  // "Next" and "Save" stand near each other, so a double click must not do both.
  useLayoutEffect(() => {
    if (!started.current) { started.current = true; return; }
    changed();
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("main")?.scrollIntoView({ block: "start" });
  }, [step]);

  function edit(change: Partial<DraftForm>, ...fields: string[]) {
    dirty.current = true;
    setForm(now => ({ ...now, ...change }));
    setSaid(null);
    setErrors(now => Object.fromEntries(Object.entries(now).filter(([name]) => !fields.includes(name))));
  }
  function report(field: string, code: FieldError | null) {
    if (code) { reported.current[field] = code; dirty.current = true; } else delete reported.current[field];
    setPartial(Object.keys(reported.current).length > 0);
  }
  const check = () => ({ ...checkDraft(form, dayNow()), ...reported.current });

  function show(found: DraftErrors) {
    const names = Object.keys(found), first = steps.find(one => names.some(name => stepOf(name) === one));
    // An error without a field on this page is said beside the buttons.
    const more = Object.entries(found).filter(([name]) => { const at = stepOf(name); return !at || !steps.includes(at); }).map(([name, code]) => errorWords(name, code, lang));
    setErrors(found);
    if (first) setStep(first);
    setSaid({ refusal: "invalid", more: [...new Set(more)].join(" ") });
    requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector<HTMLElement>("main section:not([hidden]) [aria-invalid=true]") ?? alert.current)?.focus()));
  }
  function go(to: Step) {
    if (steps.indexOf(to) > steps.indexOf(step)) {
      const wrong = Object.fromEntries(Object.entries(check()).filter(([name]) => to === "review" || stepOf(name) === step));
      if (Object.keys(wrong).length) return show(wrong);
    }
    setSaid(null);
    setErrors({});
    setStep(to);
  }

  async function save() {
    if (busy.current) return;
    let attempt = open;
    if (!attempt) {
      const wrong = check();
      if (Object.keys(wrong).length) return show(wrong);
      const input = draftInput(form, saved);
      if (!input) { setSaid({ refusal: "files_hidden" }); return alert.current?.focus(); }
      attempt = { id: saved?.id ?? null, input, key: crypto.randomUUID(), ...(saved && { revision: saved.revision }) };
    }
    busy.current = true;
    setSaving(true);
    setSaid(null);
    // Saving asks no right to see the factories, so a new draft that began with one asks here.
    const gone = beginning && await askAccess(owner, store, beginning);
    const answer: Saved = gone ? { ok: false, refusal: gone } : await saveDraft(owner, store, attempt);
    busy.current = false;
    setSaving(false);
    changed();
    if (!answer.ok) {
      const loss = lossOf(answer.refusal);
      if (loss) return drop(loss);
      const still = unsettled(answer.refusal, !!open);
      setOpen(still ? attempt : null);
      if (answer.now && !saved) {
        setSaved(behind(answer.now));
        history.replaceState(history.state, "", draftAddress(store, { draft: answer.now.id }));
      }
      if (answer.refusal === "invalid" && answer.fields && Object.keys(answer.fields).length) return show(answer.fields);
      setSaid({ refusal: still ?? answer.refusal });
      return alert.current?.focus();
    }
    setOpen(null);
    dirty.current = false;
    setErrors({});
    setSaved(answer.request);
    setForm(formOf(answer.request));
    // Loading again now opens this draft and starts no second one.
    history.replaceState(history.state, "", draftAddress(store, { draft: answer.request.id }));
    setSaid({});
    alert.current?.focus();
  }

  if (lost) return <DraftNotice lang={lang} store={store} kind={lost} />;
  const Back = lang === "ar" ? ArrowRight : ArrowLeft, On = lang === "ar" ? ArrowLeft : ArrowRight;
  const locked = !!open || saving, at = steps.indexOf(step), before = steps[at - 1], after = steps[at + 1];
  // Typed and taken back again is no change.
  const unsaved = partial || JSON.stringify(form) !== JSON.stringify(formOf(saved, factory));
  const unsent = t("هذه المسودة لم تُرسل، ولا يراها أي مصنع.", "This draft is not sent, and no factory sees it.");
  const props = { lang, form, errors, day, edit, report };
  const known = new Map<string, Partial<DraftFactory> & { id: string; available?: boolean }>([...(factory ? [factory] : []), ...(saved?.factories ?? [])].map(one => [one.id, one]));
  const chosen = form.factories.map(id => known.get(id) ?? { id });
  return (
    <div className={shared.page} data-draft={saved?.id ?? "new"}>
      <div className={base.top}>
        <h1>{title[lang]}</h1>
        <nav aria-label={t("مسار الصفحة", "Breadcrumb")}><a href={draftAddress(store)}>{t("مسودات التصنيع", "Manufacturing drafts")}</a><span aria-hidden="true">/</span>
          <span aria-current="page">{saved ? <bdi>#{saved.number}</bdi> : t("مسودة جديدة", "New draft")}</span></nav>
      </div>
      {/* While an answer is missing nobody knows whether it is saved, so this says neither. */}
      <p className={css.unsent} data-saved={open || !saved ? undefined : unsaved ? "changed" : "whole"}>
        {!open && saved && (unsaved ? <PencilLine size={20} strokeWidth={1.5} aria-hidden="true" /> : <CircleCheck size={20} strokeWidth={1.5} aria-hidden="true" />)}
        <span>{!open && saved && <><b>{unsaved ? t("لديك تعديلات لم تُحفظ بعد.", "You have changes that are not saved yet.") : t("المسودة محفوظة.", "The draft is saved.")}</b> </>}
          {unsent}{!open && !saved && " " + t("لا يُحفظ شيء قبل أن تضغط «حفظ كمسودة».", "Nothing is stored until you press “Save as a draft”.")}</span></p>

      <ol className={base.steps} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label={t("خطوات المسودة", "Steps of the draft")}>
        {steps.map((one, n) => <li key={one} data-state={n < at ? "past" : n === at ? "now" : undefined} aria-current={n === at ? "step" : undefined}><b>{n + 1}</b><span>{t(...stepWords[one])}</span></li>)}
      </ol>

      {/* While an answer is missing nothing may be changed: the same request has to go out again. */}
      <fieldset className={base.fields} disabled={locked}>
        <legend className="spoken">{t(...stepWords[step])}</legend>
        <div className={base.columns}>
          <div>
            {/* Every step stays in the page: only the browser knows a half-typed day. */}
            {steps.map(one => (
              <section key={one} className={base.card} hidden={one !== step} aria-labelledby={"step-" + one}>
                <div className={base.cardHead}><h2 id={"step-" + one} ref={one === step ? heading : undefined} tabIndex={-1}>{t(...stepWords[one])}</h2>
                  {one === "review" && <p>{!saved ? t("راجع ما كتبته قبل الحفظ.", "Check what you wrote before you save it.")
                    : unsaved ? t("راجع تعديلاتك قبل حفظها.", "Check your changes before you save them.") : t("هذا هو المحفوظ في المسودة.", "This is what the draft holds.")}</p>}</div>
                {one === "needs" ? <NeedsStep {...props} /> : one === "delivery" ? <DeliveryStep {...props} />
                  : <dl className={css.review}><NeedsReview lang={lang} form={form} />{deliveryOpen && <DeliveryReview {...props} />}</dl>}
              </section>
            ))}
          </div>
          <aside className={base.card} aria-labelledby="factory-title">
            <h2 id="factory-title">{t("المصنع المختار", "Chosen factory")}</h2>
            <ul className={css.side}>{chosen.length ? chosen.map(one => (
              <li key={one.id} data-factory={one.id}><b><bdi>{one.name?.[lang] ?? one.id}</bdi></b>{one.city && <small> <bdi>{one.city[lang]}</bdi></small>}
                {one.available === false && <p className={base.warning}>{t("لم يعد هذا المصنع متاحًا.", "This factory is no longer available.")}</p>}</li>
            )) : <li className={css.none}>{t("لم يُختر مصنع بعد", "No factory chosen yet")}</li>}</ul>
            <p className={css.side}><small>{t("المتجر:", "Store:")} <bdi>{storeName[lang]}</bdi></small></p>
          </aside>
        </div>
      </fieldset>

      <div className={base.foot}>
        <p ref={alert} tabIndex={-1} className={base.said + " " + css.said} data-bad={said?.refusal ? "" : undefined} role={said?.refusal ? "alert" : "status"}>
          {said && (said.refusal ? refusalWords(said.refusal, lang) : t("تم حفظ المسودة.", "Draft saved."))}{said?.more && " " + said.more}
          {/* In a new window, so that what was typed here can be compared. */}
          {saved && (said?.refusal === "stale" || said?.refusal === "status" || said?.more) && <> <a target="_blank" href={draftAddress(store, { draft: saved.id })}>{t("افتح المسودة كما هي الآن في نافذة جديدة", "Open the draft as it is now, in a new window")}</a></>}</p>
        <div className={base.buttons}>
          {open && said?.refusal === "reused" ? <a className={quotes.main} target="_blank" href={draftAddress(store)}>{t("افتح المسودات في نافذة جديدة", "Open the drafts in a new window")}</a>
            : open ? <button type="button" className={quotes.main} aria-disabled={saving || undefined} onClick={() => void save()}>{saving ? t("جارٍ الحفظ…", "Saving…") : t("أعد المحاولة", "Try again")}</button> : <>
            {before ? <button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => { if (!locked) go(before); }}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة", "Back")}</span></button>
              : <a className={quotes.line} href={factory && !saved ? factoriesAddress(store, factory.id) : draftAddress(store)}>{t("إلغاء", "Cancel")}</a>}
            <button type="button" className={after ? quotes.second : quotes.main} aria-disabled={locked || undefined} onClick={() => void save()}><Bookmark size={20} strokeWidth={1.5} aria-hidden="true" /><span>{saving ? t("جارٍ الحفظ…", "Saving…") : t("حفظ كمسودة", "Save as a draft")}</span></button>
            {after && <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => { if (!locked) go(after); }}><span>{t("التالي", "Next")}</span><On size={20} strokeWidth={1.5} aria-hidden="true" /></button>}
          </>}
        </div>
      </div>
    </div>
  );
}

/** In place of a draft that cannot be shown, or not any more. */
export function DraftNotice({ lang, store, kind }: { lang: Locale; store: string; kind: Loss | "missing" | "status" | "factory" }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const lost = lossOf(kind === "factory" ? "failed" : kind);
  const words = kind === "missing" ? t("لم نجد هذه المسودة في متجرك.", "We could not find this draft in your store.")
    : kind === "factory" ? t("هذا المصنع غير متاح لمتجرك الآن. لم يُنشأ شيء.", "This factory is not available to your store now. Nothing was created.")
    : refusalWords(kind, lang);
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{title[lang]}</h1></div>
      <div className={shared.notice}>
        <p role="alert">{words}{lost && " " + t("أُزيل ما كان في هذه الصفحة. المسودات المحفوظة باقية في المتجر.", "What stood on this page was removed. Saved drafts stay in the store.")}</p>
        {kind === "signed_out" ? <a href={"/sign-in?next=" + encodeURIComponent(draftAddress(store)) + "&ended=1"}>{t("تسجيل الدخول", "Sign in")}</a>
          : kind === "other_account" ? <a href="" onClick={event => { event.preventDefault(); location.reload(); }}>{t("حمّل الصفحة من جديد", "Load the page again")}</a>
          : kind === "denied" ? <a href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</a>
          : kind === "factory" ? <a href={factoriesAddress(store)}>{t("اختر مصنعًا آخر", "Choose another factory")}</a>
          : <a href={draftAddress(store)}>{t("مسودات التصنيع", "Manufacturing drafts")}</a>}
      </div>
    </div>
  );
}
