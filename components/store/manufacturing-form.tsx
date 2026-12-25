"use client";
import { ArrowLeft, ArrowRight, Bookmark, Box, CalendarDays, CircleCheck, FileText, Gift, ImagePlus, Package, Search, Send, Trash2, Upload as UploadSign, X, Zap, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { shown, type Partners } from "../../lib/factories";
import { checkForm, deleteFile, errorsOf, errorWords, fieldsOf, fileAddress, fileProblem, filesAddress, fileWords, findFactories, formAddress, formOf, formTitle as title, isPicture, mayRepeat, mostFactories, packagingWords, readFiles, refusalWords, requestAddress, requestsAddress, saveRequest, sizeWords, speedWords, stepOf, typeWords, upload,
  type Attempt, type Errors, type Factory, type Files, type Form, type Packaging, type Saved, type Speed } from "../../lib/manufacturing";
import type { SupplierRequest } from "../../lib/server/manufacturing";
import type { Document } from "../../lib/vendor-documents";
import { changed, moved } from "./question";
import { SupplierNotice } from "./supplier-frame";
import shared from "./products.module.css";
import quotes from "./supplier-quotes.module.css";
import css from "./manufacturing-form.module.css";

const stepWords: (readonly [string, string])[] = [["نوع المنتج", "Product type"], ["الملفات والتصاميم", "Files and designs"], ["الشحن والتفاصيل", "Shipping and details"]];
/** A file on its way. With a problem it stands still until the person repeats it or takes it away. */
type Sending = { key: string; file: File; picture: boolean; percent: number; problem?: string };

/** S016 to S018 on one address. Saving a draft changes the address, so that loading the page again goes on with it. */
export function RequestForm({ lang, owner, store, draft, factories, lost, maySend, mayRead }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  draft: SupplierRequest | null;
  factories: Factory[];
  /** The factory in the address is not listed now. */
  lost: boolean;
  maySend: boolean; mayRead: boolean;
}) {
  const before = draft?.specification ?? null;
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(() => formOf(before, factories, lang));
  const [request, setRequest] = useState(draft && { id: draft.id, revision: draft.revision });
  const [errors, setErrors] = useState<Errors>(lost ? { factories: "unavailable" } : {});
  const [said, setSaid] = useState<{ text: string; bad?: string } | null>(null);
  const [working, setWorking] = useState<Attempt["wanted"] | null>(null);
  // No answer came back: until it is known what was saved, only the very same request may go out again.
  const [open, setOpen] = useState<Attempt | null>(null);
  const [sent, setSent] = useState<Saved | null>(null);
  const [other, setOther] = useState(false);
  const [rules, setRules] = useState<Files | "loading" | "failed">("loading");
  const [docs, setDocs] = useState<Document[]>([]);
  const [sending, setSending] = useState<Sending[]>([]);
  const busy = useRef(false), dirty = useRef(false), started = useRef(false), looks = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null), alert = useRef<HTMLParagraphElement>(null);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const toOther = () => { dirty.current = false; setOther(true); dispatchEvent(new Event("focus")); };
  async function look() {
    setRules("loading");
    const answer = await readFiles(owner, store, request?.id ?? null);
    if (!answer.ok) return answer.code === "other_account" ? toOther() : setRules("failed");
    setRules(answer.value);
    // Without a request the server names files that were left from another visit. They are not part of this one.
    if (request) setDocs(answer.value.files);
  }
  useEffect(() => { void look(); }, []);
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
  // A new file is checked for viruses first, and cannot be shown until then.
  useEffect(() => {
    if (looks.current >= 20 || !docs.some(({ scan }) => scan === "waiting")) return;
    const timer = setTimeout(async () => {
      looks.current++;
      const answer = await readFiles(owner, store, request?.id ?? null);
      if (answer.ok) setDocs(now => now.map(doc => answer.value.files.find(({ id }) => id === doc.id) ?? doc));
    }, 3000);
    return () => clearTimeout(timer);
  }, [docs]);

  function edit(change: Partial<Form>, field: string) {
    dirty.current = true;
    setForm(now => ({ ...now, ...change }));
    setSaid(null);
    setErrors(({ [field]: _, ...rest }) => rest);
  }

  function show(found: Errors, bad = "invalid") {
    setErrors(found);
    const to = Math.min(...Object.keys(found).map(name => stepOf(name) ?? Infinity));
    if (Number.isFinite(to)) setStep(to);
    setSaid({ text: refusalWords(bad, lang), bad });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>("main [aria-invalid=true]");
      (first?.matches("fieldset") ? first.querySelector("input") : first ?? alert.current)?.focus();
    }));
  }
  function next() {
    const found = Object.fromEntries(Object.entries(checkForm(form, true)).filter(([name]) => stepOf(name) === step));
    if (Object.keys(found).length) { show(found); return setSaid({ text: t("صحّح الحقول المحددة أولًا.", "Correct the marked fields first."), bad: "invalid" }); }
    setSaid(null);
    setErrors({});
    setStep(step + 1);
  }

  async function run(wanted: Attempt["wanted"]) {
    if (busy.current) return;
    if (!open) {
      if (sending.some(({ problem }) => !problem)) return setSaid({ text: t("انتظر حتى ينتهي رفع الملفات.", "Wait until the files are uploaded."), bad: "busy" });
      const wrong = checkForm(form, wanted === "send");
      if (Object.keys(wrong).length) return show(wrong);
    }
    busy.current = true;
    setWorking(wanted);
    setSaid(null);
    let attempt = open, now = request, last: Saved | null = null;
    const end = () => { busy.current = false; setWorking(null); changed(); };
    for (;;) {
      const key = crypto.randomUUID();
      // First what is not saved yet, then the sending. Each has a key of its own, and the same one again after a lost answer.
      attempt ??= !now || dirty.current
        ? { id: now?.id ?? null, wanted, body: { key, ...(now && { action: "edit", revision: now.revision }), ...fieldsOf(form, docs.map(({ id }) => id), before, lang) } }
        : wanted === "send" ? { id: now.id, wanted, body: { key, action: "send", revision: now.revision } } : null;
      if (!attempt) break;
      const answer = await saveRequest(owner, store, attempt);
      if (!answer.ok) {
        setOpen(answer.code === "unconfirmed" || open && answer.code === "signed_out" ? attempt : null);
        end();
        if (answer.code === "other_account") return toOther();
        const found = errorsOf(answer.fields);
        if (answer.code === "invalid" && Object.keys(found).length) return show(found);
        setSaid({ text: refusalWords(answer.code === "invalid" ? "failed" : answer.code, lang), bad: answer.code });
        return alert.current?.focus();
      }
      attempt = null;
      last = answer.value;
      now = { id: last.id, revision: last.revision };
      dirty.current = false;
      setOpen(null);
      setRequest(now);
      setErrors({});
      if (last.status !== "draft") {
        if (mayRead) return location.assign(requestAddress(store, last.id));
        end();
        return setSent(last);
      }
      history.replaceState(history.state, "", formAddress(store, { request: last.id }));
    }
    end();
    setSaid({ text: t("حُفظت المسودة. لا يراها المصنع قبل أن ترسلها.", "The draft is saved. The factory cannot see it before you send it.") });
    alert.current?.focus();
  }

  const change = (key: string, now: Partial<Sending>) => setSending(all => all.map(one => one.key === key ? { ...one, ...now } : one));
  async function put(one: Sending) {
    change(one.key, { percent: 0, problem: undefined });
    const answer = await upload(owner, filesAddress(store, request?.id ?? null), one.file, one.key, percent => change(one.key, { percent }));
    if (!answer.ok) return answer.code === "other_account" ? toOther() : change(one.key, { problem: answer.code });
    looks.current = 0;
    setSending(all => all.filter(({ key }) => key !== one.key));
    setDocs(all => [...all.filter(({ id }) => id !== answer.value.id), answer.value]);
    edit(one.picture ? { picture: answer.value.id } : {}, one.picture ? "picture" : "files");
  }
  async function add(list: FileList | null, picture: boolean) {
    if (typeof rules === "string" || !rules.open) return;
    const chosen = [...list ?? []].map((file, n): Sending => ({ key: crypto.randomUUID(), file, picture, percent: 0,
      problem: (picture && !isPicture({ mediaType: file.type }) ? "type" : fileProblem(file, rules.limits, docs.length + sending.length + n)) ?? undefined }));
    setSending(all => [...all, ...chosen]);
    // One after the other: many large files at once would all be slow.
    for (const one of chosen) if (!one.problem) await put(one);
  }
  async function remove(doc: Document) {
    if (busy.current) return;
    const answer = await deleteFile(owner, store, doc);
    if (!answer.ok && answer.code === "other_account") return toOther();
    if (!answer.ok && answer.code !== "missing") return setSaid({ text: t("لم يُحذف الملف. أعد المحاولة.", "The file was not removed. Try again."), bad: "failed" });
    setDocs(all => all.filter(({ id }) => id !== doc.id));
    moved();
    edit(form.picture === doc.id ? { picture: null } : {}, "files");
    heading.current?.focus({ preventScroll: true });
  }

  if (other) return <SupplierNotice lang={lang} kind="other" title={title} />;
  if (sent) return (
    <div className={shared.page}><h1>{title[lang]}</h1>
      <div className={shared.notice} role="status"><p>{t("أُرسل الطلب إلى المصنع. رقم الطلب:", "The request is sent to the factory. Its number:")} <bdi>{sent.number}</bdi></p>
        <a href={"/supplier/factories?" + new URLSearchParams({ store })}>{t("العودة إلى المصانع", "Back to factories")}</a></div></div>
  );
  const [Back, On] = lang === "ar" ? [ArrowRight, ArrowLeft] : [ArrowLeft, ArrowRight];
  const locked = !!open || !!working, limits = typeof rules === "string" ? null : rules.limits, closed = typeof rules !== "string" && !rules.open;
  const wrong = (field: string) => errors[field] ? { "aria-invalid": true, "aria-describedby": "error-" + field } : {};
  const error = (field: string) => errors[field] && <p id={"error-" + field} className={quotes.error}>{errorWords(field, errors[field]!, lang)}</p>;
  const box = (name: "category" | "productType" | "quantity" | "color" | "sizes" | "print" | "fabric", ar: string, en: string, wide = false) => (
    <div className={wide ? quotes.wide : undefined}><label htmlFor={name}>{t(ar, en)}</label>
      <span className={quotes.box}><input id={name} autoComplete="off" inputMode={name === "quantity" ? "numeric" : undefined} maxLength={name === "quantity" ? 14 : 120} value={form[name]} {...wrong(name)}
        onChange={event => edit({ [name]: event.target.value }, name)} />{name === "quantity" && <span className={quotes.unit}>{t("قطعة", "pieces")}</span>}</span>{error(name)}</div>
  );
  const words = (name: "notes" | "requirements", label: string, about: string) => (
    <section className={quotes.card}>
      <div className={quotes.cardHead}><div><h2>{label}</h2><p id={"about-" + name}>{about}</p></div></div>
      <textarea id={name} className={css.words} rows={5} maxLength={2000} aria-label={label} value={form[name]} placeholder={t("اكتب ملاحظاتك هنا…", "Write your notes here…")}
        {...wrong(name)} aria-describedby={errors[name] ? "error-" + name : "about-" + name} onChange={event => edit({ [name]: event.target.value }, name)} />{error(name)}
    </section>
  );
  const state = rules === "failed" ? <p className={quotes.hint}>{t("تعذّر تحميل الملفات.", "The files could not be loaded.")} <button type="button" className={css.again} onClick={() => void look()}>{t("أعد المحاولة", "Try again")}</button></p>
    : closed && <p className={quotes.hint}>{t("رفع الملفات مغلق الآن. يمكنك إرسال الطلب من دونها.", "Files cannot be uploaded at the moment. You can send the request without them.")}</p>;
  const under = (picture: boolean) => <OnTheWay lang={lang} list={sending.filter(one => one.picture === picture)} limits={limits} again={one => void put(one)} drop={({ key }) => setSending(all => all.filter(one => one.key !== key))} />;
  return (
    <div className={shared.page}>
      <div className={quotes.top}>
        <h1>{title[lang]}</h1>
        <nav aria-label={t("مسار الصفحة", "Breadcrumb")}><a href={"/supplier/factories?" + new URLSearchParams({ store })}>{t("المصانع", "Factories")}</a><span aria-hidden="true">/</span><span aria-current="page">{title[lang]}</span></nav>
        <p className={css.lead}>{t("اكتب تفاصيل ما تريد تصنيعه، وسيراجع المصنع طلبك ويرسل عرض السعر.", "Enter the details below. The factory will review your request and send a quote.")}</p>
      </div>

      <ol className={quotes.steps} aria-label={t("خطوات الطلب", "Request steps")}>
        {stepWords.map((name, n) => <li key={name[1]} data-state={n + 1 < step ? "past" : n + 1 === step ? "now" : undefined} aria-current={n + 1 === step ? "step" : undefined}><b>{n + 1}</b><span>{t(...name)}</span></li>)}
      </ol>

      {/* While an answer is missing nothing may be changed: the same request has to go out again. */}
      <fieldset className={quotes.fields + " " + css.parts} disabled={locked}>
        <legend className="spoken">{t("الخطوة", "Step")} {step}</legend>
        {step === 1 && <>
          <Chosen lang={lang} owner={owner} store={store} chosen={form.factories} wrong={wrong("factories")} error={error("factories")} other={toOther} change={factories => edit({ factories }, "factories")} />
          <section className={quotes.card}>
            <div className={quotes.cardHead}><div><h2 ref={heading} tabIndex={-1}>{t(...stepWords[0]!)}</h2><p>{t("اكتب نوع المنتج الذي ترغب في تصنيعه", "Say what type of product you want to manufacture")}</p></div></div>
            <div className={quotes.terms}>{box("category", "فئة المنتج", "Product category")}{box("productType", "نوع المنتج", "Product type")}
              <fieldset className={quotes.wide + " " + css.photos}>
                <legend>{t("صورة المنتج (اختياري)", "Product picture (optional)")}</legend>
                <p className={quotes.hint}>{t("ارفع صورة توضح شكل المنتج الذي ترغب في تصنيعه", "Upload a picture that shows the product you want to manufacture")}</p>
                <div className={css.tiles}>
                  {docs.filter(isPicture).map(doc => <label key={doc.id} className={css.tile}><input type="radio" name="picture" checked={form.picture === doc.id} onChange={() => edit({ picture: doc.id }, "picture")} />
                    {doc.scan === "clean" ? <img src={fileAddress(store, doc.id)} alt={doc.name} /> : <span><FileText size={24} strokeWidth={1.5} aria-hidden="true" /><bdi>{doc.name}</bdi></span>}</label>)}
                  <label className={css.add} data-off={typeof rules === "string" || closed || undefined}><input type="file" className="spoken" accept={limits?.mediaTypes.filter(mediaType => isPicture({ mediaType })).join()} disabled={typeof rules === "string" || closed}
                    onChange={event => { void add(event.target.files, true); event.target.value = ""; }} /><ImagePlus size={24} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة صورة", "Add a picture")}</span></label>
                </div>
                {under(true)}{state}{error("picture")}
              </fieldset></div>
          </section>
          <section className={quotes.card}>
            <div className={quotes.cardHead}><div><h2>{t("المواصفات", "Specifications")}</h2><p>{t("حدد المواصفات المطلوبة للمنتج", "Set the specifications the product needs")}</p></div></div>
            <div className={quotes.terms}>{box("quantity", "الكمية المطلوبة", "Quantity needed", true)}{box("color", "اللون (اختياري)", "Colour (optional)")}{box("sizes", "المقاس (اختياري)", "Size (optional)")}
              {box("print", "الطباعة / التطريز (اختياري)", "Printing / embroidery (optional)")}{box("fabric", "القماش (اختياري)", "Fabric (optional)")}</div>
          </section>
        </>}

        {step === 2 && <>
          <section className={quotes.card}>
            <div className={quotes.cardHead}><div><h2 ref={heading} tabIndex={-1}>{t(...stepWords[1]!)}</h2><p>{t("ارفع أي ملفات تساعد المصنع على فهم طلبك بشكل أفضل", "Upload any files that help the factory understand your request")}</p></div></div>
            <label className={css.drop} data-off={typeof rules === "string" || closed || undefined} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!locked) void add(event.dataTransfer.files, false); }}>
              <input type="file" multiple className="spoken" accept={limits?.mediaTypes.join()} disabled={typeof rules === "string" || closed} {...wrong("files")} onChange={event => { void add(event.target.files, false); event.target.value = ""; }} />
              <UploadSign size={24} strokeWidth={1.5} aria-hidden="true" /><strong>{t("رفع ملفات التصميم", "Upload design files")}</strong>
              {limits && !closed && <span>{typeWords(limits.mediaTypes)} - {t("حد أقصى لكل ملف", "up to")} <bdi>{sizeWords(limits.maxBytes, lang)}</bdi>{t("", " per file")}</span>}
              <span>{t("يمكنك رفع الشعارات، ملفات الطباعة، صور المنتج، والتغليف دفعة واحدة.", "You can upload logos, print files, product pictures and packaging at once.")}</span>
            </label>
            {state}{error("files")}{under(false)}
            {docs.length > 0 && <ul className={css.files} aria-label={t("الملفات المرفقة", "Attached files")}>{docs.map(doc => (
              <li key={doc.id}><FileText size={24} strokeWidth={1.5} aria-hidden="true" /><div><p><bdi>{doc.name}</bdi></p>
                <p className={quotes.hint}>{sizeWords(doc.bytes, lang)}{doc.id === form.picture && " · " + t("صورة المنتج", "Product picture")}{doc.scan === "waiting" && " · " + t("يُفحص الآن", "Being checked")}</p>
                {doc.scan === "refused" && <p className={quotes.error}>{t("رُفض الملف في الفحص. احذفه.", "The check refused this file. Remove it.")}</p>}</div>
                {doc.scan === "clean" && <a className={shared.act} href={fileAddress(store, doc.id)} target="_blank" aria-label={t("فتح: ", "Open: ") + doc.name}>{t("فتح", "Open")}</a>}
                <button type="button" className={shared.act} aria-label={t("حذف: ", "Remove: ") + doc.name} onClick={() => void remove(doc)}><Trash2 size={18} strokeWidth={1.5} aria-hidden="true" /></button></li>))}</ul>}
          </section>
          {words("notes", t("ملاحظات إضافية", "Additional notes"), t("اكتب أي ملاحظات أو تفاصيل إضافية تريد أن يعرفها المصنع عن مشروعك", "Write any other notes or details you want the factory to know about your project"))}
        </>}

        {step === 3 && <>
          <section className={quotes.card}>
            <div className={quotes.cardHead}><div><h2 ref={heading} tabIndex={-1}>{t(...stepWords[2]!)}</h2><p>{t("حدد مدة التسليم المطلوبة. يحدد المصنع السعر في عرضه.", "Choose the delivery time you need. The factory sets the price in its quote.")}</p></div></div>
            <Choices lang={lang} name="speed" legend={t("مدة التسليم", "Delivery time")} value={form.speed} wrong={wrong("speed")} choose={speed => edit({ speed }, "speed")}
              options={([["economy", CircleCheck], ["normal", CalendarDays], ["fast", Zap]] as [Speed, LucideIcon][]).map(([key, Sign]) => ({ key, Sign, name: speedWords[key].name, about: speedWords[key].days }))} />{error("speed")}
          </section>
          <section className={quotes.card}>
            <div className={quotes.cardHead}><div><h2>{t("تغليف وتعبئة", "Packaging")}</h2><p>{t("اختر نوع التغليف المطلوب لمنتجاتك", "Choose the packaging your products need")}</p></div></div>
            <Choices lang={lang} name="packaging" legend={t("نوع التغليف", "Packaging type")} value={form.packaging} wrong={wrong("packaging")} choose={packaging => edit({ packaging }, "packaging")}
              options={([["none", Package], ["custom", Gift], ["basic", Box]] as [Packaging, LucideIcon][]).map(([key, Sign]) => ({ key, Sign, name: packagingWords[key].name, about: packagingWords[key].about }))} />{error("packaging")}
          </section>
          {words("requirements", t("ملاحظات ومطالب خاصة (اختياري)", "Notes and special requirements (optional)"), t("أي متطلبات خاصة مثل جودة معينة أو فحص قبل الشحن أو شهادات مطلوبة", "Any special requirement, such as a quality level, checks before shipping or certificates"))}
        </>}
      </fieldset>

      <div className={quotes.foot}>
        <p ref={alert} tabIndex={-1} className={quotes.said} data-bad={said?.bad ? "" : undefined} role={said?.bad ? "alert" : "status"}>{said?.text}
          {said?.bad === "signed_out" && <> <a target="_blank" href={"/sign-in?next=" + encodeURIComponent(requestsAddress(store)) + "&ended=1"}>{t("تسجيل الدخول في نافذة جديدة", "Sign in, in a new window")}</a></>}
          {request && ["stale", "status", "missing"].includes(said?.bad ?? "") && <> <a href={formAddress(store, { request: request.id })}>{t("افتح الطلب كما هو الآن", "Open the request as it is now")}</a></>}</p>
        <div className={quotes.buttons}>
          {open ? <button type="button" className={quotes.main} aria-disabled={!!working || undefined} onClick={() => void run(open.wanted)}>{working ? t("جارٍ الحفظ…", "Saving…") : t("أعد المحاولة", "Try again")}</button> : <>
            <button type="button" className={quotes.second} aria-disabled={locked || undefined} onClick={() => void run("draft")}><Bookmark size={20} strokeWidth={1.5} aria-hidden="true" /><span>{working === "draft" ? t("جارٍ الحفظ…", "Saving…") : t("حفظ كمسودة", "Save as draft")}</span></button>
            {step > 1 && <button type="button" className={quotes.line} aria-disabled={locked || undefined} onClick={() => { if (locked) return; setSaid(null); setErrors({}); setStep(step - 1); }}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة", "Back")}</span></button>}
            {step < 3 ? <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => { if (!locked) next(); }}><span>{t("التالي", "Next")}</span><On size={20} strokeWidth={1.5} aria-hidden="true" /></button>
              : maySend && <button type="button" className={quotes.main} aria-disabled={locked || undefined} onClick={() => void run("send")}><Send size={20} strokeWidth={1.5} aria-hidden="true" /><span>{working === "send" ? t("جارٍ الإرسال…", "Sending…") : t("إرسال الطلب", "Send the request")}</span></button>}
          </>}
        </div>
        {step === 3 && !maySend && <p className={quotes.hint}>{t("ليست لديك صلاحية لإرسال الطلبات. احفظ مسودة ليرسلها زميلك.", "You do not have the right to send requests. Save a draft, so that a colleague can send it.")}</p>}
      </div>
    </div>
  );
}

/** Large choices, one of them chosen. */
function Choices<T extends string>({ lang, name, legend, options, value, wrong, choose }: {
  lang: Locale; name: string; legend: string; options: { key: T; Sign: LucideIcon; name: readonly [string, string]; about: readonly [string, string] }[]; value: T | null; wrong: object; choose: (key: T) => void;
}) {
  const n = lang === "ar" ? 0 : 1;
  return (
    <fieldset className={css.choices} role="radiogroup" {...wrong}><legend className="spoken">{legend}</legend>
      {options.map(({ key, Sign, name: words, about }) => <label key={key} className={css.choice}><input type="radio" name={name} value={key} checked={value === key} onChange={() => choose(key)} />
        <Sign size={28} strokeWidth={1.5} aria-hidden="true" /><strong>{words[n]}</strong><span>{about[n]}</span></label>)}</fieldset>
  );
}

function OnTheWay({ lang, list, limits, again, drop }: { lang: Locale; list: Sending[]; limits: Files["limits"] | null; again: (one: Sending) => void; drop: (one: Sending) => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return list.length > 0 && <ul className={css.files} aria-label={t("ملفات تُرفع", "Files being uploaded")}>{list.map(one => (
    <li key={one.key}><FileText size={24} strokeWidth={1.5} aria-hidden="true" /><div><p><bdi>{one.file.name}</bdi> · <bdi>{sizeWords(one.file.size, lang)}</bdi></p>
      {one.problem ? <p className={quotes.error} role="alert">{fileWords(one.problem, limits, lang)}</p> : <p className={css.way}><progress max={100} value={one.percent} aria-label={t("تقدم الرفع: ", "Upload progress: ") + one.file.name} /><bdi>{one.percent}%</bdi></p>}</div>
      {one.problem && mayRepeat(one.problem) && <button type="button" className={css.again} onClick={() => again(one)}>{t("أعد المحاولة", "Try again")}</button>}
      {one.problem && <button type="button" className={shared.act} aria-label={t("حذف: ", "Remove: ") + one.file.name} onClick={() => drop(one)}><X size={18} strokeWidth={1.5} aria-hidden="true" /></button>}</li>))}</ul>;
}

/** Who gets the request. The list of factories also leads here without one, so they can be looked for here too. */
function Chosen({ lang, owner, store, chosen, wrong, error, change, other }: {
  lang: Locale; owner: string; store: string; chosen: Factory[]; wrong: object; error: React.ReactNode; change: (factories: Factory[]) => void; other: () => void;
}) {
  const [search, setSearch] = useState(""), [found, setFound] = useState<Partners | "loading" | "denied" | "failed" | null>(null);
  const field = useRef<HTMLInputElement>(null), head = useRef<HTMLHeadingElement>(null), turn = useRef(0);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  async function look() {
    const mine = ++turn.current;
    setFound("loading");
    const answer = await findFactories(owner, store, search.trim().slice(0, 100));
    // An older answer that comes late says nothing about the newest words.
    if (mine !== turn.current) return;
    if (!answer.ok && answer.code === "other_account") return other();
    setFound(answer.ok ? answer.value : answer.code === "denied" ? "denied" : "failed");
  }
  // The rows below move up or down, and the second press of a double click must not reach another factory.
  const swap = (factories: Factory[]) => { change(factories); moved(); };
  const rest = found && typeof found !== "string" ? found.items.filter(({ id }) => !chosen.some(one => one.id === id)) : [];
  const said = found === "loading" ? t("جارٍ البحث…", "Searching…") : found === "denied" ? t("ليست لديك صلاحية لرؤية المصانع.", "You do not have the right to see the factories.")
    : found === "failed" ? t("تعذّر البحث. أعد المحاولة.", "The search did not work. Try again.") : found && !rest.length ? t("لا نتائج أخرى لهذا البحث.", "Nothing else was found.") : "";
  return (
    <section className={quotes.card}>
      <div className={quotes.cardHead}><div><h2 ref={head} tabIndex={-1}>{t("المصنع", "Factory")}</h2><p>{t("يصل الطلب إلى كل مصنع تختاره، ولا يعرف أي مصنع من سألت غيره.", "Every factory you choose gets the request. No factory learns who else was asked.")}</p></div></div>
      {chosen.length > 0 && <ul className={css.files} aria-label={t("المصانع المختارة", "Chosen factories")}>{chosen.map(one => {
        const name = shown(one.name, lang) || t("مصنع غير معروف", "Unknown factory");
        return <li key={one.id}><div><p><bdi>{name}</bdi></p>{shown(one.city, lang) && <p className={quotes.hint}><bdi>{shown(one.city, lang)}</bdi></p>}
          {!one.available && <p className={quotes.error}>{t("لم يعد في القائمة.", "Not in the list any more.")}</p>}</div>
          <button type="button" className={shared.act} aria-label={t("إزالة: ", "Remove: ") + name} onClick={() => { swap(chosen.filter(({ id }) => id !== one.id)); head.current?.focus({ preventScroll: true }); }}><Trash2 size={18} strokeWidth={1.5} aria-hidden="true" /></button></li>;
      })}</ul>}
      {chosen.length < mostFactories && <div className={css.finder} role="search">
        <label className="spoken" htmlFor="find-factory">{t("ابحث عن مصنع", "Search for a factory")}</label>
        <span className={quotes.box}><input ref={field} id="find-factory" type="search" autoComplete="off" maxLength={100} value={search} placeholder={t("ابحث عن مصنع…", "Search for a factory…")} {...wrong}
          onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void look(); } }} /></span>
        <button type="button" className={quotes.line} onClick={() => void look()}><Search size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("بحث", "Search")}</span></button>
      </div>}
      {error}
      <p className={quotes.hint} role="status">{said}</p>
      {rest.length > 0 && chosen.length < mostFactories && <ul className={css.files} aria-label={t("نتائج البحث", "Search results")}>{rest.map(({ id, name, city }) => (
        <li key={id}><div><p><bdi>{shown(name, lang)}</bdi></p><p className={quotes.hint}><bdi>{shown(city, lang)}</bdi></p></div>
          <button type="button" className={css.again} aria-label={t("اختيار: ", "Choose: ") + shown(name, lang)} onClick={() => { swap([...chosen, { id, name, city, available: true }]); field.current?.focus({ preventScroll: true }); }}>{t("اختيار", "Choose")}</button></li>))}</ul>}
    </section>
  );
}

/** Deleted, or never this store's: the server does not say which. */
export function RequestMissing({ lang, store }: { lang: Locale; store: string }) {
  return (
    <div className={shared.page}><h1>{lang === "ar" ? "طلب التصنيع" : "Manufacturing request"}</h1>
      <div className={shared.notice}><p>{lang === "ar" ? "هذا الطلب غير موجود في متجرك." : "This request is not in your store."}</p>
        <a href={requestsAddress(store)}>{lang === "ar" ? "عرض كل الطلبات" : "See all requests"}</a></div></div>
  );
}
