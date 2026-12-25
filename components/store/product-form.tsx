"use client";
import { ArrowLeft, ArrowRight, Bookmark, Boxes, ChevronDown, CircleCheck, CirclePlus, Eye, Globe, Info, Layers, Package, Plus, SaudiRiyal, Tag, Trash2, Truck, Weight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { checkForm, countInAll, createOption, errorWords, formOf, hiddenWords, keyOf, oneLine, optionLimit, pathName, readPictures, refusalWords, save, savedWords, shownPrice, stepOf, termBody, termErrors, termName,
  withOptions, withoutRow, withPrice, withRow, type Errors, type Form, type Option, type Picture, type PictureBox, type Refusal, type Rights, type Size, type SpecLine, type Step, type Stored, type Unit } from "../../lib/product-form";
import type { Product } from "../../lib/server/products";
import type { Term } from "../../lib/server/taxonomy";
import { countPieces, money } from "../../lib/supplier-orders";
import { ProductPicture, ProductPictures } from "./product-pictures";
import { Notice } from "./products";
import { changed, moved, openForm, openQuestion } from "./question";
import shared from "./products.module.css";
import css from "./product-form.module.css";

export type Terms = { categories: Term[]; brands: Term[]; attributes: Term[] };
const titles = { new: { ar: "إضافة منتج جديد", en: "Add a new product" }, edit: { ar: "تعديل المنتج", en: "Edit product" } };
const stepWords: (readonly [string, string])[] = [["المعلومات الأساسية", "Basic information"], ["الصور", "Images"], ["السعر والمخزون", "Price and stock"], ["الشحن والنشر", "Shipping and publishing"]];
const sizeWords: Record<Size, readonly [string, string]> = { length: ["الطول", "Length"], width: ["العرض", "Width"], height: ["الارتفاع", "Height"], weight: ["الوزن", "Weight"] };
const unitWords: Record<Unit, readonly [string, string]> = { cm: ["سم", "cm"], m: ["م", "m"], mm: ["مم", "mm"], kg: ["كجم", "kg"], g: ["جم", "g"] };
const lengths: Unit[] = ["cm", "m", "mm"], weights: Unit[] = ["kg", "g"];
/** So many attributes are drawn at first. */
const chips = 12;
const words = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;
const listOf = (base: string, store: string) => `${base}?` + new URLSearchParams({ store });
const formAddress = (base: string, store: string, id = "new") => `${base}/${id}?` + new URLSearchParams({ store });
const isLive = (stored: Stored | null) => stored?.product.status === "published" || stored?.product.status === "waiting";

/** What every part of the form works with. */
type Tools = {
  lang: Locale; form: Form;
  /** Traders buy from a supplier, customers from a vendor. */
  supplier: boolean;
  /** `fields`: the boxes, or whole lists of boxes, whose errors are answered by this change. */
  edit: (change: Partial<Form>, ...fields: string[]) => void;
  /** `hint`: the id of a line that explains the box. */
  wrong: (field: string, hint?: string | false | null) => { "aria-invalid"?: true; "aria-describedby"?: string };
  error: (field: string) => React.ReactNode;
};

/** The vendor's product form in four steps, V057 V058 V061 V059, the window for a new option V062 and the confirmation V060. */
export function ProductForm({ lang, owner, store, stored: given, terms, rights, base = "/vendor/products" }: {
  lang: Locale;
  /** The account that this page was drawn for. */
  owner: string;
  store: string;
  /** Null for a new product. */
  stored: Stored | null;
  /** Null when this person may not see the store's categories and options. */
  terms: Terms | null;
  rights: Rights;
  /** The address of the list: the vendor's, or the supplier's. */
  base?: string;
}) {
  const [stored, setStored] = useState(given);
  const [form, setForm] = useState<Form>(() => formOf(given, lang));
  const [attributes, setAttributes] = useState(terms?.attributes ?? []);
  const [step, setStep] = useState(1);
  const [reached, setReached] = useState(1);
  const [errors, setErrors] = useState<Errors>({});
  /** What the last save came to: a refusal, or the product's state now and whether it was in the shop before. */
  const [said, setSaid] = useState<{ refusal: Refusal } | { refusal: null; saved: Product["status"]; was: boolean } | null>(null);
  const [sending, setSending] = useState<"first" | "main" | null>(null);
  // No answer came back: until it is known what was saved, only the very same request may go out again.
  const [open, setOpen] = useState<{ step: Step; publish: boolean } | null>(null);
  const [box, setBox] = useState<PictureBox | "loading" | "failed">("loading");
  /** Pictures that this person uploaded before and never saved. They wait until step 2 shows them, so that none is saved unseen. */
  const [older, setOlder] = useState<{ waiting: Picture[]; shown: string[] }>({ waiting: [], shown: [] });
  const [uploading, setUploading] = useState(0);
  const [creating, setCreating] = useState(false);
  const [done, setDone] = useState<Product | null>(null);
  const [other, setOther] = useState(false);
  const busy = useRef(false), dirty = useRef(false), started = useRef(false), key = useRef<string>(undefined);
  /** The pictures that were read while a save was running: they are put into the form after it. */
  const arrived = useRef<(() => void) | null>(null);
  const root = useRef<HTMLDivElement>(null), alert = useRef<HTMLParagraphElement>(null), confirm = useRef<HTMLDialogElement>(null);
  const t = words(lang), list = listOf(base, store), supplier = base !== "/vendor/products", live = isLive(stored), publish = rights.publish ? form.published : live;
  // The database refuses every change of what shoppers see without this right. The number in stock and the minimum order have their own.
  const closed = live && !rights.publish, some = supplier || rights.stock && !!stored?.details.stock;
  const leave = () => { dirty.current = false; setOther(true); dispatchEvent(new Event("focus")); };

  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, []);
  useEffect(() => { void load(); }, []);
  // "Next" and "Publish" stand at the same place, so a double click must not do both.
  useLayoutEffect(() => {
    if (!started.current) { started.current = true; return; }
    changed();
    root.current?.querySelector<HTMLElement>(`[data-step="${step}"] h2`)?.focus({ preventScroll: true });
    root.current?.closest("main")?.scrollIntoView({ block: "start" });
  }, [step]);
  useEffect(() => { if (done) openQuestion(confirm.current!); }, [done]);
  useEffect(() => {
    const { waiting } = older;
    if (step !== 2 || !waiting.length) return;
    setForm(now => ({ ...now, pictures: [...now.pictures ?? [], ...waiting.filter(({ id }) => !now.pictures?.some(one => one.id === id))] }));
    setOlder({ waiting: [], shown: waiting.map(({ id }) => id) });
  }, [step, older]);

  async function load() {
    setBox("loading");
    const answer = await readPictures(owner, store, given?.product.id ?? null);
    const put = () => {
      if (!answer.ok) return answer.code === "other_account" ? leave() : setBox("failed");
      const { files } = answer.value;
      setBox(answer.value);
      setForm(now => ({ ...now, pictures: given ? files : [] }));
      if (!given) setOlder({ waiting: files, shown: [] });
      // The pictures of a new product become its own only when it is saved.
      setStored(now => now && { ...now, pictures: given ? files : [] });
    };
    if (busy.current) arrived.current = put; else put();
  }

  function edit(change: Partial<Form> | ((now: Form) => Partial<Form>), ...fields: string[]) {
    dirty.current = true;
    setForm(now => ({ ...now, ...typeof change === "function" ? change(now) : change }));
    setSaid(null);
    setErrors(now => Object.fromEntries(Object.entries(now).filter(([name]) => !fields.some(field => name === field || name.startsWith(field + ".")))));
  }
  function show(found: Errors, refusal: Refusal = "invalid") {
    setErrors(found);
    setSaid({ refusal });
    const to = Math.min(...Object.keys(found).map(stepOf));
    if (Number.isFinite(to)) { setStep(to); setReached(now => Math.max(now, to)); }
    requestAnimationFrame(() => requestAnimationFrame(() => (root.current?.querySelector<HTMLElement>("[data-step]:not([hidden]) :is([aria-invalid=true], [data-wrong])") ?? alert.current)?.focus()));
  }
  function go(to: number) {
    setSaid(null);
    setStep(to);
    setReached(now => Math.max(now, to));
  }
  /** What is wrong in the boxes that this person can change. */
  const check = () => Object.fromEntries(Object.entries(checkForm(form, stored)).filter(([name]) => !closed || name === "count" || name === "minimum"));
  function next() {
    const found = Object.fromEntries(Object.entries(check()).filter(([name]) => stepOf(name) === step));
    if (Object.keys(found).length) return show(found);
    go(step + 1);
  }

  async function send(which: "first" | "main", wanted: boolean) {
    if (busy.current || uploading) return;
    const found = open ? {} : check();
    if (Object.keys(found).length) return show(found);
    busy.current = true;
    key.current ??= crypto.randomUUID();
    setSending(which);
    setSaid(null);
    const to = open ? open.publish : wanted;
    const answer = await save({ account: owner, store, key: key.current, page: lang, may: rights, publish: to, supplier }, form, stored, open?.step ?? null);
    busy.current = false;
    setSending(null);
    // Also after a refusal: a part may be saved, and somebody else may have changed the product.
    setForm(answer.form);
    setStored(answer.stored);
    setOpen(!answer.ok && answer.lost ? { step: answer.lost, publish: to } : null);
    arrived.current?.();
    arrived.current = null;
    // Loading the page again goes on with this product and does not start another one.
    if (answer.stored && !stored) history.replaceState(history.state, "", formAddress(base, store, answer.stored.product.id));
    changed();
    if (!answer.ok) {
      if (answer.refusal === "other_account") return leave();
      if (Object.keys(answer.fields).length) return show(answer.fields, answer.refusal);
      setErrors({});
      setSaid({ refusal: answer.refusal });
      return alert.current?.focus();
    }
    dirty.current = false;
    setErrors({});
    const { product } = answer.stored!;
    if (!live && isLive(answer.stored)) return setDone(product);
    setSaid({ refusal: null, saved: product.status, was: live });
    alert.current?.focus();
  }

  if (other) return <Notice lang={lang} kind="other" title={titles[given ? "edit" : "new"]} />;
  const [Back, On] = lang === "ar" ? [ArrowRight, ArrowLeft] : [ArrowLeft, ArrowRight];
  const locked = !!open || !!sending, waits = locked || uploading > 0 || closed && !some;
  const wrong: Tools["wrong"] = (field, hint) => {
    const by = [hint, errors[field] && "error-" + field].filter(Boolean).join(" ");
    return { ...(errors[field] && { "aria-invalid": true }), ...(by && { "aria-describedby": by }) };
  };
  const error: Tools["error"] = field => errors[field] && <p id={"error-" + field} className={css.error}>{errorWords(field, errors[field]!, lang, nowOf(field, form, stored), supplier)}</p>;
  const tools: Tools = { lang, form, supplier, edit, wrong, error }, title = titles[stored ? "edit" : "new"][lang];
  const heading = (n: number, name: string, about: string) => <div className={css.cardHead}><h2 id={"step-title-" + n} tabIndex={-1}>{name}</h2><p>{about}</p></div>;
  const main = live ? t("حفظ التغييرات", "Save changes") : publish ? t("نشر المنتج", "Publish product") : t("حفظ", "Save");

  return (
    <div className={shared.page} ref={root}>
      <div className={css.columns}>
        <div className={css.editor}>
          <div className={css.top}>
            <h1>{title}</h1>
            <nav aria-label={t("مسار الصفحة", "Breadcrumb")}><a href={list}>{t("المنتجات", "Products")}</a><span aria-hidden="true">/</span><span aria-current="page">{title}</span></nav>
          </div>
          {stored?.product.refusal && <p className={css.refused}><Info size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("لم يوافق سوقك على هذا المنتج: ", "Souqak did not approve this product: ")}<bdi>{stored.product.refusal}</bdi></span></p>}
          {closed && <p className={css.tip} id="closed"><Info size={20} strokeWidth={1.5} aria-hidden="true" /><span>{stored!.product.status === "waiting" ? t("يراجع سوقك هذا المنتج الآن، وليست لديك صلاحية النشر، فلا يمكنك تعديله.", "Souqak is checking this product now. You do not have the right to publish, so you cannot change it.")
            : t("هذا المنتج منشور، وليست لديك صلاحية النشر، فلا يمكنك تعديله.", "This product is published. You do not have the right to publish, so you cannot change it.")} {some ? t("تبقى الحقول المفتوحة في خطوة «السعر والمخزون» متاحة لك.", "The open boxes in the step “Price and stock” are still yours to change.") : t("اطلب التعديل من زميل لديه هذه الصلاحية.", "Ask a colleague who has this right.")}</span></p>}

          <ol className={css.steps} aria-label={t("خطوات المنتج", "Steps of the product")}>
            {stepWords.map((name, i) => {
              const n = i + 1, inside = <><b>{n}</b><span>{t(...name)}</span></>;
              return <li key={n} data-state={n < step ? "past" : n === step ? "now" : undefined}>
                {n !== step && (stored || n <= reached) ? <button type="button" aria-disabled={locked || undefined} onClick={() => { if (!locked) go(n); }}>{inside}</button>
                  : <span aria-current={n === step ? "step" : undefined}>{inside}</span>}</li>;
            })}
          </ol>

          {/* While an answer is missing nothing may be changed: the same request has to go out again. */}
          <fieldset className={css.fields} disabled={locked || closed && !(step === 3 && some)}>
            <legend className="spoken">{t(...stepWords[step - 1]!)}</legend>
            {step === 1 && <div data-step="1">
              <section className={css.card} aria-labelledby="step-title-1">
                {heading(1, t("المعلومات الأساسية", "Basic information"), t("أضف التفاصيل الأساسية لمنتجك", "Add the main details of your product"))}
                <Basics {...tools} product={stored?.product ?? null} terms={terms} />
              </section>
              <Specs {...tools} attributes={attributes} />
            </div>}
            {/* It stays while another step is open, so that no upload is lost. */}
            <div data-step="2" hidden={step !== 2}>
              {older.shown.some(id => form.pictures?.some(one => one.id === id) && !stored?.pictures?.some(one => one.id === id)) && <p className={css.tip}><Info size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("هنا صور رفعتها من قبل ولم تُحفظ مع أي منتج. احذف ما لا يخص هذا المنتج.", "Some of these images were uploaded earlier and never saved with a product. Remove those that do not belong to this one.")}</span></p>}
              <ProductPictures lang={lang} owner={owner} store={store} box={box} files={form.pictures} kept={stored?.pictures ?? []} locked={locked || closed} leave={leave} again={() => void load()} busy={setUploading}
                change={next => edit(now => ({ pictures: next(now.pictures ?? []) }), "pictures")} error={errors.pictures && (errors.pictures === "refused" ? t("لم تجتز إحدى الصور الفحص. احذفها ثم حاول مرة أخرى.", "One of the images did not pass the check. Remove it, then try again.") : t("راجع الصور ثم حاول مرة أخرى.", "Look through the images, then try again."))} />
            </div>
            {step === 3 && <div data-step="3">
              <fieldset className={css.fields} role="presentation" disabled={closed}><section className={css.card} aria-labelledby="step-title-3">
                {heading(3, t("السعر", "Price"), t("حدد سعر البيع", "Set the selling price"))}
                <div className={css.pair}>
                  <Amount {...tools} field="price" label={t("سعر البيع", "Selling price")} hint={form.hasOptions && t("تتبعه كل تركيبة لم تكتب لها سعرًا آخر.", "Every combination follows it, unless you write another price for it.")} />
                  <Amount {...tools} field="original" label={t("السعر قبل الخصم (اختياري)", "Price before discount (optional)")} hint={t("اتركه فارغًا إذا لم يكن هناك خصم.", "Leave it empty if there is no discount.")} />
                </div>
              </section></fieldset>
              <Stock {...tools} details={stored?.details ?? null} may={rights.stock} closed={closed} />
              {(terms || form.hasOptions) && <fieldset className={css.fields} role="presentation" disabled={closed}><Options {...tools} attributes={attributes} choose={!!terms} rights={rights} counted={stored?.details.stockPerOption ?? true} tooMany={() => setErrors(now => ({ ...now, options: "too_many" }))} create={() => setCreating(true)} /></fieldset>}
            </div>}
            {step === 4 && <div data-step="4">
              <section className={css.card} aria-labelledby="step-title-4">
                {heading(4, t("معلومات الشحن", "Shipping information"), t("أضف مقاسات المنتج ووزنه مع التغليف", "Add the size and weight of the product with its packaging"))}
                <div className={css.inner} role="group" aria-labelledby="sizes-title"><h3 id="sizes-title">{t("الأبعاد", "Dimensions")}</h3>
                  <div className={css.three}>{(["length", "width", "height"] as const).map(size => <Measure key={size} {...tools} size={size} choices={lengths} />)}</div></div>
                <Measure {...tools} size="weight" choices={weights} />
                <p className={css.tip}><Truck size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("طريقة الشحن وتكلفته تُحددان للمتجر كله، وليس لكل منتج.", "The shipping method and its cost are set for the whole store, not for each product.")}</span></p>
              </section>
              <Visibility {...tools} may={rights.publish} live={live} />
            </div>}
          </fieldset>

          <div className={css.foot}>
            <p ref={alert} tabIndex={-1} className={css.said} data-bad={said?.refusal ? "" : undefined} role={said?.refusal ? "alert" : "status"}>{said && (said.refusal ? refusalWords(said.refusal, lang) : savedWords(said.saved, said.was, supplier, lang))}
              {said?.refusal === "signed_out" && <> <a target="_blank" href={"/sign-in?next=" + encodeURIComponent(list) + "&ended=1"}>{t("تسجيل الدخول في نافذة جديدة", "Sign in, in a new window")}</a></>}
              {(said?.refusal === "missing" || said?.refusal === "archived" || said?.refusal === "used") && <> <a href={list}>{t("افتح قائمة المنتجات", "Open the list of products")}</a></>}</p>
            {uploading > 0 && <p className={css.hint}>{t("تتغيّر الصور الآن. يمكنك الحفظ بعد أن تنتهي.", "The images are still changing. You can save when that is done.")}</p>}
            <div className={css.buttons}>
              {open ? <button type="button" className={css.main} aria-disabled={!!sending || undefined} onClick={() => void send("main", open.publish)}>{sending ? t("جارٍ التحقق…", "Checking…") : t("تحقق وأكمل", "Check and go on")}</button> : <>
                {(live ? step < 4 : step < 4 || publish) && <button type="button" className={css.second} data-first="" aria-disabled={waits || undefined} onClick={() => void send("first", live && publish)}>
                  <Bookmark size={20} strokeWidth={1.5} aria-hidden="true" /><span>{sending === "first" ? t("جارٍ الحفظ…", "Saving…") : live ? t("حفظ التغييرات", "Save changes") : t("حفظ كمسودة", "Save as draft")}</span></button>}
                {step > 1 && <button type="button" className={css.line} aria-disabled={locked || undefined} onClick={() => { if (!locked) go(step - 1); }}><Back size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("العودة", "Back")}</span></button>}
                {step < 4 ? <button type="button" className={css.main} aria-disabled={locked || undefined} onClick={() => { if (!locked) next(); }}><span>{t("التالي", "Next")}</span><On size={20} strokeWidth={1.5} aria-hidden="true" /></button>
                  : <button type="button" className={css.main} aria-disabled={waits || undefined} onClick={() => void send("main", publish)}>{sending === "main" ? !live && publish ? t("جارٍ النشر…", "Publishing…") : t("جارٍ الحفظ…", "Saving…") : main}</button>}
              </>}
            </div>
          </div>
        </div>
        <Preview lang={lang} store={store} form={form} terms={terms} />
      </div>

      {creating && <NewOption lang={lang} owner={owner} store={store} leave={() => { setCreating(false); leave(); }} close={term => {
        setCreating(false);
        changed();
        if (term) {
          setAttributes(now => [...now, term]);
          const grown = withOptions({ ...form, hasOptions: true }, [...form.options, { id: term.id, valueIds: term.values.map(({ id }) => id) }]);
          // The option is made in any case. With too many combinations its values are chosen by hand.
          edit(grown ?? { options: [...form.options, { id: term.id, valueIds: [] }] }, "options", "rows");
          if (!grown) setErrors(now => ({ ...now, options: "too_many" }));
        }
        requestAnimationFrame(() => document.getElementById("new-option")?.focus({ preventScroll: true }));
      }} />}

      {done && <dialog ref={confirm} className={css.done} aria-labelledby="done-title" aria-describedby="done-text" onClose={() => setDone(null)}>
        <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} onClick={() => confirm.current?.close()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button>
        <span className={css.big}><CircleCheck size={64} strokeWidth={1.25} aria-hidden="true" /></span>
        {done.status === "waiting" ? <>
          <h2 id="done-title">{t("أُرسل المنتج إلى سوقك", "The product is sent to Souqak")}</h2>
          <p id="done-text">{supplier ? t("يراجعه فريق سوقك أولًا، ثم يظهر للتجار.", "The Souqak team checks it first. After that traders see it.") : t("يراجعه فريق سوقك أولًا، ثم يظهر للعملاء.", "The Souqak team checks it first. After that customers see it.")}</p>
        </> : <>
          <h2 id="done-title">{t("تم نشر المنتج بنجاح", "Product published successfully")} <span aria-hidden="true">🎉</span></h2>
          <p id="done-text">{supplier ? t("المنتج متاح الآن للتجار.", "Traders can see the product now.") : t("المنتج متاح الآن للعملاء في متجرك.", "The product is now available to customers in your store.")}</p>
        </>}
        {done.status === "waiting" || supplier ? <a data-safe="" className={css.main} href={list}>{t("العودة إلى المنتجات", "Back to the products")}</a>
          : <a data-safe="" className={css.main} href={"/product/" + encodeURIComponent(done.slug)}>{t("عرض المنتج", "View product")}</a>}
        <a className={css.second} href={formAddress(base, store)}>{t("إضافة منتج آخر", "Add another product")}</a>
      </dialog>}
    </div>
  );
}

/** The number in stock now, for the words after a sale. */
function nowOf(field: string, form: Form, stored: Stored | null): number | null {
  const row = form.rows[Number(/^rows\.(\d+)\.count$/.exec(field)?.[1] ?? -1)];
  return (row ? stored?.details.combinations.find(one => keyOf(one.valueIds) === keyOf(row.valueIds))?.onHand : stored?.details.stock?.onHand) ?? null;
}

/** A product that cannot be changed: it is gone, it is in the archive, or this person may only look at products. */
export function ProductGone({ lang, store, why, base = "/vendor/products" }: { lang: Locale; store: string; why: "missing" | "archived" | "denied"; base?: string }) {
  const t = words(lang);
  return (
    <div className={shared.page}>
      <div className={shared.head}><h1>{titles.edit[lang]}</h1></div>
      <div className={shared.notice}><p>{refusalWords(why, lang)}</p><a href={listOf(base, store)}>{t("افتح قائمة المنتجات", "Open the list of products")}</a></div>
    </div>
  );
}

// ---------------------------------------------------------------- Step 1

/** What a box for words shows in the language that the person writes, on a page of any language. */
const written = (text: string) => text ? { dir: "auto" } : {};

function Basics({ lang, form, supplier, edit, wrong, error, product, terms }: Tools & { product: Product | null; terms: Terms | null }) {
  const t = words(lang);
  const name = hiddenWords(form.name, { ar: product?.nameAr ?? null, en: product?.nameEn ?? null }, lang);
  const about = hiddenWords(form.description, { ar: product?.descriptionAr ?? null, en: product?.descriptionEn ?? null }, lang);
  const select = (field: "brandId" | "categoryId", label: string, choices: [string, string][]) => (
    <div className={css.field}><label htmlFor={field}>{label}</label>
      <span className={css.box}><select id={field} value={form[field]} {...wrong(field)} onChange={event => edit({ [field]: event.target.value }, field)}>
        <option value="">{t("اختر", "Choose")}</option>
        {form[field] && !choices.some(([id]) => id === form[field]) && <option value={form[field]}>{t("الاختيار المحفوظ", "The saved choice")}</option>}
        {choices.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></span>{error(field)}</div>
  );
  return (
    <div className={css.body}>
      <div className={css.field}><label htmlFor="name">{t("اسم المنتج", "Product name")}</label>
        <input id="name" className={css.input} autoComplete="off" maxLength={200} value={form.name} {...written(form.name)} {...wrong("name", name && "name-stays")} placeholder={t("مثال: ساعة رجالية جلد", "For example: leather watch for men")}
          onChange={event => edit({ name: event.target.value }, "name")} />
        {name && <p id="name-stays" className={css.hint}>{name.lang === "ar" ? t("الاسم العربي يبقى كما هو: ", "The Arabic name stays: ") : t("الاسم الإنجليزي يبقى كما هو: ", "The English name stays: ")}<bdi>{name.words}</bdi></p>}{error("name")}</div>
      <div className={css.about}>
        <div className={css.field}><label htmlFor="description">{t("الوصف الكامل", "Full description")}</label>
          <textarea id="description" className={css.input} rows={4} maxLength={5000} value={form.description} {...written(form.description)} {...wrong("description", about && "description-stays")} placeholder={t("اكتب وصف المنتج", "Describe the product")}
            onChange={event => edit({ description: oneLine(event.target.value) }, "description")} />
          {about && <p id="description-stays" className={css.hint}>{about.lang === "ar" ? t("الوصف العربي يبقى كما هو.", "The Arabic description stays as it is.") : t("الوصف الإنجليزي يبقى كما هو.", "The English description stays as it is.")}</p>}{error("description")}</div>
        <div className={css.advice}><span><Info size={16} aria-hidden="true" /></span><div><h3>{t("نصيحة", "Tip")}</h3><p>{supplier ? t("اكتب وصفًا يوضح فوائد المنتج ليسهل على التاجر الشراء.", "Describe what the product is good for, so that it is easy for traders to buy.") : t("اكتب وصفًا يوضح فوائد المنتج ليسهل على العميل الشراء.", "Describe what the product is good for, so that it is easy to buy.")}</p></div></div>
      </div>
      {terms && <div className={css.pair}>
        {select("brandId", t("العلامة التجارية (اختياري)", "Brand (optional)"), terms.brands.map(one => [one.id, termName(one, lang)]))}
        {select("categoryId", t("التصنيف", "Category"), terms.categories.map(one => [one.id, pathName(one, lang)]))}
      </div>}
    </div>
  );
}

function Specs({ lang, form, edit, wrong, error, attributes }: Tools & { attributes: Term[] }) {
  const t = words(lang), [all, setAll] = useState(false), title = useRef<HTMLHeadingElement>(null);
  const first = (id: string) => form.specs.findIndex(line => line.attributeId === id);
  const usable = attributes.filter(one => one.values.length), shown = usable.filter((one, n) => all || n < chips || first(one.id) >= 0);
  const set = (specs: SpecLine[]) => edit({ specs }, "specs");
  const change = (n: number, more: Partial<SpecLine>) => edit({ specs: form.specs.map((line, i) => i === n ? { ...line, ...more } : line) }, "specs." + n);
  const choose = (id: string, valueId: string) => {
    const at = first(id);
    set(!valueId ? form.specs.filter((_, n) => n !== at) : at < 0 ? [...form.specs, { stored: null, attributeId: id, valueId, label: "", text: "" }]
      : form.specs.map((line, n) => n === at ? { ...line, valueId } : line));
  };
  const drop = (n: number) => { set(form.specs.filter((_, i) => i !== n)); moved(); title.current?.focus({ preventScroll: true }); };
  /** The words of a line that was chosen from a list, or that says only yes or no. */
  const fixed = ({ stored, attributeId, valueId, label }: SpecLine) => {
    const attribute = attributes.find(({ id }) => id === attributeId), value = attribute?.values.find(({ id }) => id === valueId);
    if (attributeId) return { name: attribute ? termName(attribute, lang) : t("مواصفة محفوظة", "Saved specification"), value: value ? termName(value, lang) : "-" };
    return stored?.yes == null ? null : { name: label, value: stored.yes ? t("نعم", "Yes") : t("لا", "No") };
  };
  const chosen = usable.flatMap(one => { const line = form.specs[first(one.id)]; return line ? [fixed(line)!] : []; });
  return (
    <section className={css.card} aria-labelledby="specs-title">
      <div className={css.cardHead}><h2 id="specs-title" ref={title} tabIndex={-1}>{t("مواصفات سريعة (اختياري)", "Quick specifications (optional)")}</h2><p>{t("أضف أهم مواصفات المنتج لعرضها في صفحة المنتج", "Add the most important ones, to show them on the product's page")}</p></div>
      <div className={css.body}>
        <div className={css.chips}>
          {shown.map(one => {
            const at = first(one.id), value = form.specs[at]?.valueId ?? "", name = termName(one, lang);
            return <span key={one.id} className={css.chip} data-on={value ? "" : undefined}><select aria-label={name} value={value} {...wrong("specs." + at)} onChange={event => choose(one.id, event.target.value)}>
              <option value="">{name}</option>
              {value && !one.values.some(({ id }) => id === value) && <option value={value}>{t("القيمة المحفوظة", "The saved value")}</option>}
              {one.values.map(item => <option key={item.id} value={item.id}>{termName(item, lang)}</option>)}
            </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span>;
          })}
          {usable.length > shown.length && <button type="button" className={css.chip} onClick={() => { setAll(true); moved(); }}>{t("عرض المزيد", "Show more")}</button>}
          <button type="button" className={css.chip} data-add="" onClick={() => {
            set([...form.specs, { stored: null, attributeId: null, valueId: "", label: "", text: "" }]);
            moved();
            requestAnimationFrame(() => document.getElementById("spec-" + form.specs.length)?.focus());
          }}><CirclePlus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة مواصفة", "Add specification")}</span></button>
        </div>
        {chosen.length > 0 && <p className={css.hint}>{chosen.map(({ name, value }, n) => <span key={n}>{n > 0 && " · "}<bdi>{name}</bdi>: <bdi>{value}</bdi></span>)}</p>}
        {usable.map(one => { const text = error("specs." + first(one.id)); return text && <div key={one.id}>{text}</div>; })}
        {form.specs.map((line, n) => {
          const known = fixed(line);
          if (line.attributeId && first(line.attributeId) === n && usable.some(({ id }) => id === line.attributeId)) return null;
          const name = known?.name ?? line.label;
          return (
            <div key={n} className={css.spec} role="group" aria-label={t("مواصفة ", "Specification ") + (name || n + 1)}>
              {known ? <p className={css.known}><bdi>{known.name}</bdi>: <bdi>{known.value}</bdi></p> : <>
                <div className={css.field}><label htmlFor={"spec-" + n}>{t("اسم المواصفة", "Name")}</label><input id={"spec-" + n} className={css.input} autoComplete="off" maxLength={200} value={line.label} {...written(line.label)} {...wrong("specs." + n)}
                  placeholder={t("مثال: الخامة", "For example: material")} onChange={event => change(n, { label: event.target.value })} /></div>
                <div className={css.field}><label htmlFor={"spec-text-" + n}>{t("القيمة", "Value")}</label><input id={"spec-text-" + n} className={css.input} autoComplete="off" maxLength={500} value={line.text} {...written(line.text)} {...wrong("specs." + n)}
                  placeholder={t("مثال: جلد طبيعي", "For example: leather")} onChange={event => change(n, { text: event.target.value })} /></div></>}
              <button type="button" className={css.remove} aria-label={t("حذف المواصفة ", "Remove the specification ") + (name || n + 1)} onClick={() => drop(n)}><Trash2 size={20} strokeWidth={1.5} aria-hidden="true" /></button>
              {error("specs." + n)}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Step 3

function Amount({ lang, form, edit, wrong, error, field, label, hint }: Tools & { field: "price" | "original"; label: string; hint?: string | false }) {
  return (
    <div className={css.field}><label htmlFor={field}>{label}<span className="spoken">{lang === "ar" ? "، بالريال السعودي" : ", in Saudi riyals"}</span></label>
      <span className={css.box} data-money=""><span className={css.riyal}><SaudiRiyal size={20} strokeWidth={1.5} aria-hidden="true" /></span>
        <input id={field} inputMode="decimal" autoComplete="off" maxLength={14} value={form[field]} {...wrong(field, hint && field + "-hint")} placeholder="0.00"
          onChange={event => edit(withPrice(form, field, event.target.value), "price", "original", "rows")} /></span>
      {hint && <p id={field + "-hint"} className={css.hint}>{hint}</p>}{error(field)}</div>
  );
}

function Stock({ lang, form, supplier, edit, wrong, error, details, may, closed }: Tools & { details: Stored["details"] | null; may: boolean; closed: boolean }) {
  const t = words(lang), sum = countInAll(form), counted = form.hasOptions && form.rows.length > 0 && (details?.stockPerOption ?? true);
  const held = details?.stock?.held ?? 0;
  return (
    <section className={css.card} aria-labelledby="stock-title">
      <div className={css.cardHead}><h2 id="stock-title">{t("المخزون", "Stock")}</h2><p>{t("الكمية المتاحة للبيع", "The quantity that you can sell")}</p></div>
      <div className={css.body}><div className={css.pair}>
        {counted || !may ? <div className={css.field}><p className={css.label}>{t("الكمية المتاحة", "Available quantity")}</p><p className={css.fixed}>{sum ?? "-"}</p>
          <p className={css.hint}>{!may ? t("ليست لديك صلاحية لتغيير الكمية.", "You do not have the right to change the quantity.") : t("مجموع كل التركيبات. اكتب كمية كل تركيبة في الجدول.", "The sum of all combinations. Write the quantity of each one in the table.")}</p></div>
          : <div className={css.field}><label htmlFor="count">{t("الكمية المتاحة", "Available quantity")}</label>
            <input id="count" className={css.input} inputMode="numeric" autoComplete="off" maxLength={9} value={form.count} {...wrong("count")} placeholder={t("مثال: 25", "For example: 25")} onChange={event => edit({ count: event.target.value }, "count")} />
            {held > 0 && <p className={css.hint}>{supplier ? t(`منها ${countPieces(held, lang)} محجوزة لطلبات التجار.`, `Traders have reserved ${countPieces(held, lang)} of them.`) : t(`منها ${countPieces(held, lang)} محجوزة لطلبات العملاء.`, `Customers have reserved ${countPieces(held, lang)} of them.`)}</p>}{error("count")}</div>}
        <div className={css.field}><label htmlFor="sku">{t("رمز المنتج SKU (اختياري)", "Product code, SKU (optional)")}</label>
          <input id="sku" className={css.input + " " + css.code} dir="ltr" autoComplete="off" spellCheck={false} maxLength={64} value={form.sku} disabled={closed} {...wrong("sku")} onChange={event => edit({ sku: event.target.value }, "sku")} />{error("sku")}</div>
        {supplier && <div className={css.field}><label htmlFor="minimum">{t("الحد الأدنى للطلب (اختياري)", "Minimum order (optional)")}</label>
          <input id="minimum" className={css.input} inputMode="numeric" autoComplete="off" maxLength={9} value={form.minimum} {...wrong("minimum", "minimum-hint")} placeholder={t("مثال: 20", "For example: 20")} onChange={event => edit({ minimum: event.target.value }, "minimum")} />
          <p id="minimum-hint" className={css.hint}>{t("أقل عدد من القطع يمكن للتاجر طلبه. اتركه فارغًا إذا لم يكن هناك حد أدنى.", "The fewest pieces that a trader can order. Leave it empty if there is no minimum.")}</p>{error("minimum")}</div>}
      </div></div>
    </section>
  );
}

function Options({ lang, form, edit, wrong, error, attributes, choose, rights, counted, tooMany, create }: Tools & {
  attributes: Term[];
  /** False without the right to see the store's options: what is there can be read, priced and counted. */
  choose: boolean;
  rights: Rights;
  /** Whether each combination has a number of its own. */
  counted: boolean;
  tooMany: () => void; create: () => void;
}) {
  const t = words(lang), [open, setOpen] = useState<string | null>(null), title = useRef<HTMLHeadingElement>(null);
  const known = new Map(attributes.flatMap(one => one.values.map(value => [value.id, value] as const)));
  const named = (id: string) => { const one = attributes.find(term => term.id === id); return one ? termName(one, lang) : t("خيار محفوظ", "Saved option"); };
  const valued = (id: string) => { const one = known.get(id); return one ? termName(one, lang) : t("قيمة محفوظة", "Saved value"); };
  const free = attributes.filter(one => one.forOptions && one.values.length && !form.options.some(({ id }) => id === one.id));
  const set = (options: Option[]) => { const next = withOptions(form, options); if (next) edit(next, "options", "rows"); else tooMany(); };
  const tick = (option: Option, id: string, on: boolean) => set(form.options.map(one => one.id !== option.id ? one : { ...one, valueIds: on ? [...one.valueIds, id] : one.valueIds.filter(value => value !== id) }));
  const now = form.options.find(({ id }) => id === open), values = now && [...new Set([...(attributes.find(({ id }) => id === now.id)?.values ?? []).map(({ id }) => id), ...now.valueIds])];
  const row = (n: number, more: Parameters<typeof withRow>[2], field: string) => edit(withRow(form, n, more), `rows.${n}.${field}`);
  /** Drawn when a combination has its own price before the discount, and then it stays, also while somebody empties that box. */
  const discounts = useRef(false);
  discounts.current ||= form.rows.some(one => one.own.original);
  const away = () => { moved(); title.current?.focus({ preventScroll: true }); };
  const cell = (n: number, field: "sku" | "price" | "original" | "count", label: string, input: React.ReactNode) => <td role="cell" data-l={label}><span className={css.cell}>{input}{error(`rows.${n}.${field}`)}</span></td>;
  const columns = [t("التركيبة", "Combination"), "SKU", t("السعر", "Price"), ...(discounts.current ? [t("قبل الخصم", "Before discount")] : []), ...(counted ? [t("الكمية", "Quantity")] : []), t("إجراءات", "Actions")];
  return (
    <section className={css.card} aria-labelledby="options-title">
      <div className={css.cardHead} data-line={form.hasOptions ? "" : undefined}>
        <label className={css.switch}><input type="checkbox" role="switch" checked={form.hasOptions} disabled={!choose} aria-describedby="options-about" onChange={event => { edit({ hasOptions: event.target.checked }, "options", "rows", "price", "count"); moved(); }} />
          <span id="options-title">{t("هل للمنتج خيارات (مثل اللون والمقاس)؟", "Does the product have options (such as colour and size)?")}</span></label>
        <p id="options-about">{t("يمكنك إضافة اللون أو المقاس أو أي خيار آخر، حتى 3 خيارات.", "You can add colour, size or any other option, up to 3 of them.")}</p>
      </div>
      {form.hasOptions && <div className={css.body}>
        {choose && <div className={css.chips}>
          {form.options.map((option, n) => <span key={option.id} className={css.option} data-open={open === option.id ? "" : undefined} data-bad={wrong("options." + n)["aria-invalid"] ? "" : undefined}>
            <button type="button" aria-label={t("حذف الخيار ", "Remove the option ") + named(option.id)} onClick={() => { set(form.options.filter(one => one !== option)); if (open === option.id) setOpen(null); away(); }}><X size={16} strokeWidth={2} aria-hidden="true" /></button>
            <button type="button" aria-expanded={open === option.id} aria-controls="option-values" onClick={() => { setOpen(open === option.id ? null : option.id); moved(); }}><span><bdi>{named(option.id)}</bdi> <small>({option.valueIds.length})</small></span><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </span>)}
          {form.options.length < optionLimit && free.length > 0 && <span className={css.chip}><select aria-label={t("إضافة خيار", "Add an option")} value="" onChange={event => { const { value } = event.target; set([...form.options, { id: value, valueIds: [] }]); setOpen(value); moved(); }}>
            <option value="">{t("إضافة خيار", "Add an option")}</option>{free.map(one => <option key={one.id} value={one.id}>{termName(one, lang)}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span>}
          {rights.terms && form.options.length < optionLimit && <button type="button" id="new-option" className={css.chip} data-add="" onClick={create}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إنشاء سمة جديدة", "Create a new option")}</span></button>}
        </div>}
        <div id="option-values" hidden={!now}>{now && values && <fieldset className={css.values}><legend>{t("قيم ", "Values of ")}<bdi>{named(now.id)}</bdi></legend>
          {values.map(id => <label key={id}><input type="checkbox" checked={now.valueIds.includes(id)} onChange={event => tick(now, id, event.target.checked)} />{known.get(id)?.colour && <i style={{ background: known.get(id)!.colour! }} />}<bdi>{valued(id)}</bdi></label>)}</fieldset>}</div>
        {form.options.map((option, n) => wrong("options." + n)["aria-invalid"] && <div key={option.id} data-wrong="" tabIndex={-1} className={css.wrong}><b><bdi>{named(option.id)}</bdi></b> {error("options." + n)}</div>)}
        {wrong("options")["aria-invalid"] && <div data-wrong="" tabIndex={-1} className={css.wrong}>{error("options")}</div>}
        <h3 ref={title} tabIndex={-1} className={css.tableTitle}>{t("سمات المنتج", "Product options")}</h3>
        {form.rows.length ? <div className={css.frame}><table className={css.table} role="table" aria-label={t("تركيبات المنتج", "Combinations of the product")}>
          <thead role="rowgroup"><tr role="row">{columns.map(name => <th role="columnheader" scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody role="rowgroup">{form.rows.map((one, n) => {
            const name = one.valueIds.map(valued).join(" / ");
            return (
              <tr role="row" key={one.valueIds.join("/")}>
                <td role="cell" data-l={columns[0]}><span className={css.cell}><span className={css.combination}>{one.valueIds.map(id => known.get(id)?.colour).filter(Boolean).map(colour => <i key={colour} style={{ background: colour! }} />)}<bdi>{name}</bdi></span>{error("rows." + n)}</span></td>
                {cell(n, "sku", "SKU", <input className={css.code} dir="ltr" autoComplete="off" spellCheck={false} maxLength={64} value={one.sku} aria-label={"SKU: " + name} {...wrong(`rows.${n}.sku`)} onChange={event => row(n, { sku: event.target.value }, "sku")} />)}
                {cell(n, "price", columns[2]!, <input inputMode="decimal" autoComplete="off" maxLength={14} value={one.price} aria-label={t("السعر بالريال: ", "Price in riyals: ") + name} {...wrong(`rows.${n}.price`)} onChange={event => row(n, { price: event.target.value }, "price")} />)}
                {discounts.current && cell(n, "original", columns[3]!, <input inputMode="decimal" autoComplete="off" maxLength={14} value={one.original} aria-label={t("السعر قبل الخصم بالريال: ", "Price before discount in riyals: ") + name} {...wrong(`rows.${n}.original`)} onChange={event => row(n, { original: event.target.value }, "original")} />)}
                {counted && cell(n, "count", t("الكمية", "Quantity"), rights.stock ? <input inputMode="numeric" autoComplete="off" maxLength={9} value={one.count} aria-label={t("الكمية: ", "Quantity: ") + name} {...wrong(`rows.${n}.count`)} onChange={event => row(n, { count: event.target.value }, "count")} /> : <span>{one.count || "-"}</span>)}
                <td role="cell" data-l={t("إجراءات", "Actions")}><button type="button" className={css.remove} aria-label={t("حذف التركيبة: ", "Remove the combination: ") + name} onClick={() => { edit(withoutRow(form, one), "rows", "options"); away(); }}><Trash2 size={20} strokeWidth={1.5} aria-hidden="true" /></button></td>
              </tr>
            );
          })}</tbody>
        </table></div> : <p className={css.none}>{choose && !form.options.length && !free.length && !rights.terms ? t("ليست في متجرك خيارات بعد. اطلب إضافتها ممن يدير الفئات والسمات.", "Your store has no options yet. Ask the person who manages its categories and options to add them.") : form.options.length ? t("اختر قيم الخيارات لتظهر التركيبات هنا.", "Choose the values of the options, and the combinations appear here.") : t("أضف خيارًا لتظهر التركيبات هنا.", "Add an option, and the combinations appear here.")}</p>}
      </div>}
    </section>
  );
}

/** V062. The new option is the store's own, and this product uses it at once. */
function NewOption({ lang, owner, store, close, leave }: { lang: Locale; owner: string; store: string; close: (made?: Term) => void; leave: () => void }) {
  const t = words(lang), [name, setName] = useState(""), [value, setValue] = useState(""), [values, setValues] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({}), [said, setSaid] = useState(""), [sending, setSending] = useState(false), [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null), busy = useRef(false), key = useRef<string>(undefined), box = useRef<HTMLInputElement>(null);
  useEffect(() => { openForm(dialog.current!); }, []);
  const same = (one: string, two: string) => one.trim().toLowerCase() === two.trim().toLowerCase();
  const withValue = () => !value.trim() || values.some(one => same(one, value)) ? values : [...values, value.trim()];
  function add() {
    if (!value.trim()) return box.current?.focus();
    setErrors(({ values: _, ...rest }) => rest);
    setValues(withValue());
    setValue("");
    box.current?.focus();
  }
  const focus = () => requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  async function make() {
    if (busy.current) return;
    // A value that was written but not added yet is meant too.
    const all = withValue(), found: Errors = { ...(!name.trim() && { name: "required" }), ...(!all.length && { values: "required" }) };
    setErrors(found);
    setSaid("");
    if (Object.keys(found).length) return focus();
    busy.current = true;
    setValues(all);
    setValue("");
    setSending(true);
    key.current ??= crypto.randomUUID();
    const answer = await createOption(owner, store, key.current, termBody(name, all, lang));
    busy.current = false;
    setSending(false);
    // Without an answer the same key asks again, and it must ask for the same option.
    setOpen(!answer.ok && answer.code === "unconfirmed");
    if (answer.ok) return close(answer.value);
    if (answer.code === "other_account") return leave();
    if (answer.code !== "unconfirmed") key.current = undefined;
    if (answer.code === "invalid" && Object.keys(answer.fields).length) { setErrors(termErrors(answer.fields)); return focus(); }
    setSaid(answer.code === "unconfirmed" ? t("انقطع الاتصال، وقد تكون السمة حُفظت. حاول مرة أخرى، ولن تُحفظ مرتين.", "The connection broke, so the option may have been saved. Try again. It is never saved twice.")
      : answer.code === "denied" || answer.code === "signed_out" ? refusalWords(answer.code, lang) : t("تعذّر حفظ السمة الآن. حاول مرة أخرى.", "The option could not be saved just now. Try again."));
  }
  const say = (field: string, code: string) => code === "other_language" ? errorWords(field, code, lang) : field === "name" ? code === "required" ? t("اكتب اسم السمة.", "Write the name of the option.") : t("لا يمكن حفظ هذا الاسم. اكتب اسمًا آخر.", "This name cannot be saved. Write another one.")
    : code === "required" ? t("أضف قيمة واحدة على الأقل.", "Add at least one value.") : t("لا يمكن حفظ إحدى القيم. احذفها أو اكتبها بشكل آخر.", "One of the values cannot be saved. Remove it or write it in another way.");
  const wrongValue = Object.keys(errors).find(field => field.startsWith("values"));
  return (
    <dialog ref={dialog} className={css.window} aria-labelledby="new-option-title" onClose={() => close()} onCancel={event => { if (busy.current) event.preventDefault(); }}>
      <div className={css.windowHead}><h2 id="new-option-title">{t("إنشاء سمة جديدة", "Create a new option")}</h2>
        <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} aria-disabled={sending || undefined} onClick={() => { if (!sending) dialog.current?.close(); }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
      <fieldset className={css.fields} disabled={sending || open}><legend className="spoken">{t("السمة وقيمها", "The option and its values")}</legend><div className={css.windowBody}>
        <div className={css.field}><label htmlFor="option-name">{t("اسم السمة", "Name of the option")}</label>
          <input id="option-name" data-safe="" className={css.input} autoComplete="off" maxLength={200} value={name} {...written(name)} placeholder={t("مثال: الخامة", "For example: material")} aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name && "option-name-error"}
            onChange={event => { setName(event.target.value); setErrors(({ name: _, ...rest }) => rest); }} />{errors.name && <p id="option-name-error" className={css.error}>{say("name", errors.name)}</p>}</div>
        <div className={css.field}><label htmlFor="option-value">{t("القيم", "Values")}</label>
          <span className={css.adding}><input id="option-value" ref={box} className={css.input} autoComplete="off" maxLength={200} value={value} {...written(value)} placeholder={t("أدخل قيمة (مثال: حرير)", "Write a value (for example: silk)")} aria-invalid={wrongValue ? true : undefined} aria-describedby={wrongValue && "option-value-error"}
            onChange={event => setValue(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
            <button type="button" className={css.tinted} onClick={add}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /><span>{t("إضافة", "Add")}</span></button></span>
          {wrongValue && <p id="option-value-error" className={css.error}>{say("values", errors[wrongValue]!)}</p>}</div>
        {values.length > 0 && <ul className={css.made} aria-label={t("القيم المضافة", "Values you added")}>{values.map((one, n) => <li key={one} data-bad={errors["values." + n] ? "" : undefined}><bdi>{one}</bdi>
          <button type="button" aria-label={t("حذف القيمة ", "Remove the value ") + one} onClick={() => { setValues(values.filter(item => item !== one)); setErrors(({ name: kept }): Errors => kept ? { name: kept } : {}); moved(); box.current?.focus(); }}><X size={16} strokeWidth={2} aria-hidden="true" /></button></li>)}</ul>}
      </div></fieldset>
      <p className={css.error} role="alert">{said}</p>
      <div className={css.windowFoot}>
        <button type="button" className={css.main} aria-disabled={sending || undefined} onClick={() => void make()}>{sending ? t("جارٍ الإنشاء…", "Creating…") : open ? t("حاول مرة أخرى", "Try again") : t("إنشاء الخيارات", "Create the options")}</button>
        <button type="button" className={css.second} aria-disabled={sending || undefined} onClick={() => { if (!sending) dialog.current?.close(); }}>{t("إلغاء", "Cancel")}</button>
      </div>
    </dialog>
  );
}

// ---------------------------------------------------------------- Step 4

function Measure({ lang, form, edit, wrong, error, size, choices }: Tools & { size: Size; choices: Unit[] }) {
  const t = words(lang), { text, unit } = form.sizes[size], label = t(...sizeWords[size]);
  const set = (more: Partial<Form["sizes"][Size]>) => edit({ sizes: { ...form.sizes, [size]: { ...form.sizes[size], ...more } } }, size);
  return (
    <div className={css.field}><label htmlFor={size}>{label}</label>
      <span className={css.box} data-unit=""><input id={size} inputMode="decimal" autoComplete="off" maxLength={12} value={text} {...wrong(size)} placeholder={t("مثال: 0.25", "e.g. 0.25")} onChange={event => set({ text: event.target.value })} />
        <span className={css.unit}><select aria-label={t("وحدة ", "Unit of ") + label} value={unit} onChange={event => set({ unit: event.target.value as Unit })}>{choices.map(one => <option key={one} value={one}>{t(...unitWords[one])}</option>)}</select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span></span>{error(size)}</div>
  );
}

function Visibility({ lang, form, supplier, edit, may, live }: Tools & { may: boolean; live: boolean }) {
  const t = words(lang);
  const card = (published: boolean, Icon: typeof Globe, name: string, about: string) => (
    <label className={css.choice}><span className={css.round}><Icon size={20} strokeWidth={1.5} aria-hidden="true" /></span><span><b>{name}</b><small>{about}</small></span>
      <input type="radio" name="published" checked={form.published === published} onChange={() => edit({ published })} /></label>
  );
  return (
    <section className={css.card} aria-labelledby="visible-title">
      <div className={css.cardHead}><h2 id="visible-title">{t("رؤية المنتج", "Product visibility")}</h2><p>{supplier ? t("حدد هل يظهر المنتج للتجار", "Choose whether traders see the product") : t("حدد حالة ظهور المنتج في متجرك", "Choose whether customers see the product in your store")}</p></div>
      <div className={css.body}>{may ? <div className={css.choices} role="radiogroup" aria-labelledby="visible-title">
        {card(true, Globe, t("منشور", "Published"), t("يظهر المنتج في متجرك بعد الحفظ", "The product appears in your store after you save"))}
        {card(false, Bookmark, t("مسودة", "Draft"), live ? t("يختفي المنتج من متجرك بعد الحفظ", "The product leaves your store after you save") : supplier ? t("يُحفظ كمسودة ولا يظهر للتجار", "It is saved as a draft, and traders do not see it") : t("يُحفظ كمسودة ولا يظهر للعملاء", "It is saved as a draft, and customers do not see it"))}
      </div> : <p className={css.none}>{live ? t("المنتج منشور. ليست لديك صلاحية لإخفائه.", "The product is published. You do not have the right to hide it.") : t("ليست لديك صلاحية للنشر. احفظ مسودة لينشرها زميلك.", "You do not have the right to publish. Save a draft, so that a colleague can publish it.")}</p>}</div>
    </section>
  );
}

// ---------------------------------------------------------------- Beside every step

/** Only what is written in the form. What is empty says so. */
function Preview({ lang, store, form, terms }: { lang: Locale; store: string; form: Form; terms: Terms | null }) {
  const t = words(lang), price = shownPrice(form), count = countInAll(form), { text, unit } = form.sizes.weight;
  const category = terms?.categories.find(({ id }) => id === form.categoryId), brand = terms?.brands.find(({ id }) => id === form.brandId);
  const picture: Picture | undefined = form.pictures?.[0];
  const rows: [typeof Tag, string, string][] = [
    ...(terms ? [[Boxes, t("التصنيف", "Category"), category ? termName(category, lang) : ""], [Tag, t("العلامة التجارية", "Brand"), brand ? termName(brand, lang) : ""]] as [typeof Tag, string, string][] : []),
    [Package, "SKU", form.sku.trim()], [Layers, t("الكمية المتاحة", "Available quantity"), count === null ? "" : countPieces(count, lang)], [Weight, t("وزن المنتج", "Product weight"), text.trim() && `${text.trim()} ${t(...unitWords[unit])}`]];
  return (
    <aside className={css.preview} aria-labelledby="preview-title">
      <h2 id="preview-title"><Eye size={20} strokeWidth={1.5} aria-hidden="true" />{t("معاينة المنتج", "Product preview")}</h2>
      <ProductPicture lang={lang} store={store} picture={picture} className={css.photo} />
      <p className={css.price}>{price ? <><bdi>{money(price.price, lang)}</bdi>{price.original > price.price && <> <s><span className="spoken">{t("قبل الخصم: ", "Before the discount: ")}</span><bdi>{money(price.original, lang)}</bdi></s></>}</> : "-"}</p>
      <p className={css.named}><bdi>{form.name.trim() || t("اسم المنتج", "Product name")}</bdi></p>
      <p className={css.described}><bdi>{form.description.trim() || t("يظهر الوصف هنا.", "The description appears here.")}</bdi></p>
      <dl>{rows.map(([Icon, name, value]) => <div key={name}><dt><Icon size={16} strokeWidth={1.5} aria-hidden="true" />{name}</dt><dd><bdi>{value || "-"}</bdi></dd></div>)}</dl>
    </aside>
  );
}
