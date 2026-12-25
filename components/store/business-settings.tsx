"use client";
// What a supplier or a factory shows to others, and the owner's yes to be listed: /supplier/settings and /factory/settings. From the
// drawings supplier-3 and factory-4, with only the fields that the server keeps. The drawn switch is a button here: the yes counts for
// one saved version, so every later change asks for it again.
import { Bell, Box as BoxIcon, Eye, Factory, Info, Plus, ShieldCheck, Store, UserRound, X } from "lucide-react";
import { useRef, useState } from "react";
import {
  added, agreeToList, categories, cities, firstWrong, formOf, mostLetters, needed, readForm, saveProfile, separates, stopListing, wrongOf,
  type Box, type BusinessProfile, type Form, type Label, type Need, type Party, type Side, type Wrong,
} from "../../lib/business-settings";
import type { Locale } from "../../lib/catalog";
import { shownIn } from "../../lib/settings";
import { changed, moved } from "./question";
import { about, Card, Field, goTo, Head, Refused, SaveBar, useSaving } from "./settings";
import css from "./business-settings.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
const sides: Record<Side, Record<"title" | "sub" | "nameAr" | "nameEn" | "products" | "productsHint" | "unit" | "minimumHint" | "minimumWrong" | "rule" | "hidden" | "stopped" | "listed" | "stopping" | "unlisted" | "agreeing" | "reading" | "owner", Words>> = {
  factory: {
    title: { ar: "إعدادات المصنع", en: "Factory settings" },
    sub: { ar: "البيانات التي يراها الموردون في قائمة المصانع", en: "What suppliers see in the list of factories" },
    nameAr: { ar: "اسم المصنع بالعربية", en: "Factory name in Arabic" }, nameEn: { ar: "اسم المصنع بالإنجليزية", en: "Factory name in English" },
    products: { ar: "المنتجات القابلة للتصنيع", en: "Products it can make" },
    productsHint: { ar: "مثل: حقائب قماشية، علب كرتون. اختياري.", en: "Such as cloth bags, cardboard boxes. Optional." },
    unit: { ar: "قطعة", en: "pieces" },
    minimumHint: { ar: "أقل عدد قطع تقبله في الطلب الواحد.", en: "The fewest pieces you accept in one request." },
    minimumWrong: { ar: "اكتب عددًا صحيحًا من 1 إلى 10,000,000.", en: "Enter a whole number from 1 to 10,000,000." },
    rule: { ar: "مصنعك ظاهر في الدليل. أي تعديل تحفظه يخفيه منه حتى توافق على الظهور من جديد.", en: "Your factory is in the list. Any change you save takes it out until you agree to be listed again." },
    hidden: { ar: "حُفظت التعديلات، ولم يعد مصنعك يظهر في الدليل. راجعها ثم وافق على الظهور من جديد.", en: "Your changes are saved and your factory is no longer in the list. Check them, then agree to be listed again." },
    stopped: { ar: "أوقفت سوقك ظهور مصنعك في الدليل، ولا يمكنك إظهاره الآن. ما زال بإمكانك تعديل البيانات.", en: "Souqak has stopped showing your factory in the list, so you cannot list it now. You can still change the details." },
    listed: { ar: "مصنعك ظاهر الآن في الدليل، ويستطيع الموردون أن يجدوه.", en: "Your factory is in the list now, and suppliers can find it." },
    stopping: { ar: "عند الإيقاف لا يجدك الموردون الجدد، وتبقى طلباتك الحالية كما هي.", en: "If you stop, new suppliers cannot find you. Your current requests stay as they are." },
    unlisted: { ar: "مصنعك لا يظهر في الدليل الآن.", en: "Your factory is not in the list now." },
    agreeing: { ar: "عندما توافق يرى الموردون كل ما في هذه الصفحة: الاسم والمدينة والمنتجات والقدرات ومدة الإنتاج والحد الأدنى للطلب. يمكنك إيقاف ذلك في أي وقت.", en: "When you agree, suppliers see everything on this page: name, city, products, capabilities, production time and minimum order. You can stop at any time." },
    reading: { ar: "يمكنك القراءة فقط. اطلب صلاحية التعديل من مالك المصنع.", en: "You can only read this. Ask the factory's owner for the right to change it." },
    owner: { ar: "الموافقة على الظهور لمالك المصنع، أو لمن يعطيه صلاحيتها.", en: "Only the factory's owner, or someone they give the right to, can agree to be listed." },
  },
  supplier: {
    title: { ar: "إعدادات المتجر", en: "Store settings" },
    sub: { ar: "البيانات التي يراها التجار في قائمة الموردين", en: "What traders see in the list of suppliers" },
    nameAr: { ar: "اسم المتجر بالعربية", en: "Store name in Arabic" }, nameEn: { ar: "اسم المتجر بالإنجليزية", en: "Store name in English" },
    products: { ar: "المنتجات", en: "Products" },
    productsHint: { ar: "أهم ما توفره، ليجدك التاجر عند البحث. اختياري.", en: "The main things you supply, so that traders find you when they search. Optional." },
    unit: { ar: "ر.س", en: "SAR" },
    minimumHint: { ar: "يراها التاجر قبل أن يطلب عرض سعر. اكتب 0 إن لم يكن لديك حد.", en: "Traders see it before they ask for a quote. Enter 0 if you have none." },
    minimumWrong: { ar: "اكتب مبلغًا مثل 100 أو 99.50.", en: "Enter an amount such as 100 or 99.50." },
    rule: { ar: "متجرك ظاهر في الدليل. أي تعديل تحفظه يخفيه منه حتى توافق على الظهور من جديد.", en: "Your store is in the list. Any change you save takes it out until you agree to be listed again." },
    hidden: { ar: "حُفظت التعديلات، ولم يعد متجرك يظهر في الدليل. راجعها ثم وافق على الظهور من جديد.", en: "Your changes are saved and your store is no longer in the list. Check them, then agree to be listed again." },
    stopped: { ar: "أوقفت سوقك ظهور متجرك في الدليل، ولا يمكنك إظهاره الآن. ما زال بإمكانك تعديل البيانات.", en: "Souqak has stopped showing your store in the list, so you cannot list it now. You can still change the details." },
    listed: { ar: "متجرك ظاهر الآن في الدليل، ويستطيع التجار أن يجدوه.", en: "Your store is in the list now, and traders can find it." },
    stopping: { ar: "عند الإيقاف لا يجدك التجار الجدد، وتبقى طلباتك الحالية كما هي.", en: "If you stop, new traders cannot find you. Your current orders stay as they are." },
    unlisted: { ar: "متجرك لا يظهر في الدليل الآن.", en: "Your store is not in the list now." },
    agreeing: { ar: "عندما توافق يرى التجار كل ما في هذه الصفحة: الاسم والمدينة والتصنيف والمنتجات والحد الأدنى للطلب. يمكنك إيقاف ذلك في أي وقت.", en: "When you agree, traders see everything on this page: name, city, category, products and minimum order. You can stop at any time." },
    reading: { ar: "يمكنك القراءة فقط. اطلب صلاحية التعديل من مالك المتجر.", en: "You can only read this. Ask the store's owner for the right to change it." },
    owner: { ar: "الموافقة على الظهور لمالك المتجر، أو لمن يعطيه صلاحيتها.", en: "Only the store's owner, or someone they give the right to, can agree to be listed." },
  },
};
/** Also the names in the sentence that says what is missing. */
const labels: Record<Need, Words> = {
  name: { ar: "الاسم", en: "Name" }, city: { ar: "المدينة", en: "City" }, category: { ar: "التصنيف", en: "Category" },
  capabilities: { ar: "القدرات", en: "Capabilities" }, leadDays: { ar: "مدة الإنتاج", en: "Production time" }, minimum: { ar: "الحد الأدنى للطلب", en: "Minimum order" },
};
const mistakes: Record<string, Words> = {
  too_long: { ar: "الحد الأقصى 100 حرف.", en: "At most 100 characters." },
  too_large: { ar: "الحد الأقصى 20. احذف بعضها ثم احفظ.", en: "At most 20. Remove some, then save." },
  invalid: { ar: "صحّح هذا الحقل.", en: "Correct this field." },
};
const days: Words = { ar: "اكتب عدد أيام من 1 إلى 365.", en: "Enter a number of days from 1 to 365." };
/** T3.6's words speak of saving. These speak of the yes. */
const refused: Record<string, Words> = {
  stale: { ar: "تغيّرت البيانات بعد أن فتحت هذه الصفحة. اقرأها من جديد قبل أن توافق.", en: "The details changed after you opened this page. Read them again before you agree." },
  not_ready: { ar: "البيانات المحفوظة ناقصة. أكملها واحفظها، ثم وافق.", en: "The saved details are not complete. Complete and save them, then agree." },
  closed: { ar: "أوقفت سوقك ظهور هذا الحساب في الدليل.", en: "Souqak has stopped this account from being listed." },
  denied: { ar: "ليست لديك صلاحية لهذا التغيير. اطلبها من المالك.", en: "You do not have the right to make this change. Ask the owner for it." },
  unsaved: { ar: "انقطع الاتصال ولم يتغيّر شيء. حاول مرة أخرى.", en: "The connection was lost and nothing changed. Try again." },
  unconfirmed: { ar: "انقطع الاتصال ولا نعرف هل حُفظ التغيير. حمّل الصفحة من جديد لترى الحال الآن.", en: "The connection was lost and we do not know whether the change was saved. Load the page again to see how it stands now." },
};
const saveRefused = { denied: refused.denied! };

/** `storeName` is the registered name: it stands in the boxes while the profile has no name of its own. */
export function BusinessSettings({ lang, side, account, store, storeName, profile, rights }: {
  lang: Locale; side: Side; account: string; store: string; storeName: Label; profile: BusinessProfile; rights: { write: boolean; list: boolean };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, words = sides[side], factory = side === "factory";
  const [stored, setStored] = useState(profile), [form, setForm] = useState(() => formOf(profile, lang, storeName)), [errors, setErrors] = useState<Wrong>({});
  /** Saving took it out of the list just now. */
  const [hidden, setHidden] = useState(false);
  const read = readForm(stored, form, lang), typed = JSON.stringify(form) !== JSON.stringify(formOf(stored, lang, storeName));
  const saving = useSaving(typed), agreeing = useSaving(false);
  const put = (change: Partial<Form>, ...boxes: Box[]) => {
    setForm(now => ({ ...now, ...change }));
    if (boxes.some(box => errors[box])) setErrors(Object.fromEntries(Object.entries(errors).filter(([name]) => !boxes.includes(name as Box))));
  };
  const error = (box: Box) => errors[box] && (box === "leadDays" ? days : box === "minimum" ? words.minimumWrong : mistakes[errors[box]!] ?? mistakes.invalid!)[lang];
  const show = (found: Wrong) => {
    setErrors(found);
    const box = firstWrong(found);
    if (box) goTo("business-" + box);
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy || agreeing.busy) return;
    if (read.wrong) { saving.say("invalid"); return show(read.wrong); }
    const answer = await saving.run(() => saveProfile({ account, store }, stored, read.changes));
    if (answer?.ok) {
      setHidden(stored.listed && !answer.value.listed);
      setStored(answer.value);
      // What was typed while this was being saved stays as it is.
      setForm(now => now === form ? formOf(answer.value, lang, storeName) : now);
      setErrors({});
    } else if (answer) show(wrongOf(answer.fields));
  }
  async function list(wanted: boolean) {
    if (saving.busy || agreeing.busy) return;
    const answer = await agreeing.run(() => (wanted ? agreeToList : stopListing)({ account, store }, stored));
    if (!answer?.ok) return;
    // The button means the opposite now, so the second half of a double click must not reach it.
    changed();
    setHidden(false);
    setStored(answer.value);
  }

  const text = (box: "nameAr" | "nameEn" | "city" | "category", label: string, more: { hint?: string; known?: Label[]; name?: string; dir?: "ltr" } = {}) => (
    <Field id={"business-" + box} label={label} error={error(box)} hint={more.hint}>
      <input {...about("business-" + box, error(box), !!more.hint)} dir={more.dir ?? "auto"} autoComplete={more.name ?? "off"} maxLength={mostLetters} value={form[box]}
        list={more.known && "business-" + box + "-known"} onChange={event => put({ [box]: event.target.value }, box)} />
      {more.known && <datalist id={"business-" + box + "-known"}>{more.known.map(one => <option key={one.en} value={one[lang]} />)}</datalist>}
    </Field>
  );
  const number = (box: "leadDays" | "minimum", unit: string, hint: string) => (
    <Field id={"business-" + box} label={labels[box][lang]} error={error(box)} hint={hint}>
      <input {...about("business-" + box, error(box), true)} dir="ltr" inputMode={factory ? "numeric" : "decimal"} autoComplete="off" maxLength={16} value={form[box]} onChange={event => put({ [box]: event.target.value }, box)} />
      <span className={shared.unit} style={{ paddingInline: "0 12px" }}>{unit}</span>
    </Field>
  );
  const many = (box: "products" | "capabilities", typing: "product" | "capability", label: string, hint: string) => (
    <WordList id={"business-" + box} lang={lang} label={label} hint={hint} error={error(box)} list={form[box]} typed={form[typing]} off={!rights.write}
      change={(items, left) => put({ [box]: items, [typing]: left }, box)} />
  );

  const missing = needed(side, form), unsaved = !read.changes || Object.keys(read.changes).length > 0;
  const why = missing.length ? t("يبقى قبل الظهور: ", "Still needed first: ") + missing.map(name => labels[name][lang]).join(t("، ", ", ")) + "."
    : unsaved ? t("احفظ التعديلات أولًا، ثم وافق على الظهور.", "Save your changes first, then agree to be listed.") : "";

  return (
    <div className={shared.page}>
      <form className={css.form} onSubmit={save} noValidate>
        <Head title={words.title[lang]} sub={words.sub[lang]} />
        <fieldset className={css.cards} disabled={!rights.write}>
          <Card id="basics" icon={factory ? Factory : Store} title={t("المعلومات الأساسية", "Basic information")} sub={factory ? t("اسم مصنعك ومكانه", "Your factory's name and place") : t("اسم متجرك وما يوفره", "Your store's name and what it supplies")}>
            <div className={shared.fields}>
              {text("nameAr", words.nameAr[lang], { name: "organization" })}
              {text("nameEn", words.nameEn[lang], { name: "organization", hint: t("يكفي اسم واحد: يظهر في اللغتين إن تركت الآخر فارغًا.", "One name is enough: it is shown in both languages if you leave the other empty.") })}
              {text("city", labels.city[lang], { name: "address-level2", known: cities })}
              {!factory && text("category", labels.category[lang], { known: categories })}
              {!factory && number("minimum", words.unit[lang], words.minimumHint[lang])}
              {!factory && many("products", "product", words.products[lang], words.productsHint[lang])}
            </div>
          </Card>
          {factory && (
            <Card id="making" icon={BoxIcon} title={t("قدرات التصنيع", "What the factory can do")} sub={t("تساعد المورد على معرفة إن كان طلبه يناسبك", "Helps suppliers see whether their request suits you")}>
              <div className={shared.fields}>
                {number("minimum", words.unit[lang], words.minimumHint[lang])}
                {number("leadDays", t("يومًا", "days"), t("متوسط المدة من الموافقة إلى جاهزية الطلب.", "The usual time from the approval until the order is ready."))}
                {many("capabilities", "capability", labels.capabilities[lang], t("مثل: خياطة، طباعة الشعار، تطريز.", "Such as sewing, logo printing, embroidery."))}
                {many("products", "product", words.products[lang], words.productsHint[lang])}
              </div>
            </Card>
          )}
        </fieldset>
        <div className={css.bar}>
          {rights.write ? <SaveBar lang={lang} saving={{ ...saving, done: saving.done && !typed }} label={t("حفظ التعديلات", "Save changes")} /> : <p className={shared.hint}>{words.reading[lang]}</p>}
        </div>
        <div className={css.said}>
          <Refused lang={lang} code={saving.trouble} own={saveRefused} />
          {rights.write && stored.listed && <p className={shared.note}>{words.rule[lang]}</p>}
          <div role="status">{hidden && !stored.listed && <p className={shared.note}>{words.hidden[lang]} {rights.list && <a className={shared.link} href="#visible-title">{t("إلى الموافقة", "Go to the agreement")}</a>}</p>}</div>
        </div>
      </form>
      <div className={css.visible}>
        <Card id="visible" icon={Eye} title={t("الظهور", "Visibility")} sub={t("من يستطيع أن يجدك", "Who can find you")}>
          <div className={css.state} role="status">
            <b>{words[stored.stopped ? "stopped" : stored.listed ? "listed" : "unlisted"][lang]}</b>
            {!stored.stopped && <span className={shared.sub}>{words[stored.listed ? "stopping" : "agreeing"][lang]}</span>}
          </div>
          {!stored.stopped && (rights.list ? (
            <div className={css.act}>
              {stored.listed ? <button type="button" className={shared.button + " " + shared.edge} aria-disabled={agreeing.busy || undefined} onClick={() => void list(false)}>{agreeing.busy ? t("جارٍ الإيقاف…", "Stopping…") : t("إيقاف الظهور في الدليل", "Stop being listed")}</button>
                : <button type="button" className={shared.button + " " + shared.main} disabled={!!why} aria-disabled={agreeing.busy || undefined} aria-describedby={why ? "visible-why" : undefined} onClick={() => void list(true)}>{agreeing.busy ? t("جارٍ الإظهار…", "Listing…") : t("أوافق على الظهور في الدليل", "Agree to be listed")}</button>}
              {!stored.listed && why && <p className={shared.hint} id="visible-why">{why}</p>}
            </div>
          ) : <p className={shared.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{words.owner[lang]}</p>)}
          <Refused lang={lang} code={agreeing.trouble} own={refused} />
        </Card>
      </div>
    </div>
  );
}

/** Short texts that are added one by one. What still stands in the box is saved as well. */
function WordList({ id, lang, label, hint, error, list, typed, off, change }: {
  id: string; lang: Locale; label: string; hint: string; error?: string; list: Label[]; typed: string; off: boolean; change: (list: Label[], typed: string) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, chips = useRef<HTMLUListElement>(null);
  const add = (words = typed) => { if (words.trim()) change(added(list, words, lang), ""); };
  function remove(at: number) {
    change(list.filter((_, n) => n !== at), typed);
    // The next one moves under the finger, so a double click must not remove it too. The keyboard goes on from the same place.
    moved(chips.current);
    setTimeout(() => (chips.current?.querySelectorAll("button")[Math.min(at, list.length - 2)] ?? document.getElementById(id))?.focus());
  }
  return (
    <div className={css.words + " " + shared.all}>
      <Field id={id} label={label} error={error} hint={hint}>
        <input {...about(id, error, true)} dir="auto" autoComplete="off" maxLength={mostLetters} value={typed} onChange={event => separates(event.target.value) ? add(event.target.value) : change(list, event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && typed.trim() && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
        {!off && <button type="button" className={`${shared.button} ${shared.small} ${css.add}`} disabled={!typed.trim()} onClick={() => { add(); document.getElementById(id)?.focus(); }}><Plus size={18} strokeWidth={1.5} aria-hidden="true" />{t("إضافة", "Add")}</button>}
      </Field>
      {list.length > 0 && (
        <ul className={css.chips} ref={chips} aria-label={t("أُضيف إلى: ", "Added to: ") + label}>
          {list.map((one, at) => (
            <li key={one.ar + "|" + one.en}><bdi>{shownIn(one, lang)}</bdi>{!off && <button type="button" aria-label={t("إزالة ", "Remove ") + shownIn(one, lang)} onClick={() => remove(at)}><X size={14} strokeWidth={1.5} aria-hidden="true" /></button>}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- The tabs

export type SettingsTab = "" | "notifications" | "security";
/** "Plans and payment" is drawn too: the server keeps no plan for them. */
export function SettingsTabs({ lang, side, store, current }: { lang: Locale; side: Party; store: string; current: SettingsTab }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, at = `/${side}/settings?store=${encodeURIComponent(store)}`;
  const own = side === "factory" ? { icon: Factory, name: t("بيانات المصنع", "Factory details") } : side === "supplier" ? { icon: Store, name: t("بيانات المتجر", "Store details") } : { icon: UserRound, name: t("بياناتك", "Your details") };
  const tabs = [{ tab: "" as const, ...own }, { tab: "notifications" as const, icon: Bell, name: t("الإشعارات", "Notifications") }, { tab: "security" as const, icon: ShieldCheck, name: t("الأمان", "Security") }];
  return (
    <nav className={css.tabs} aria-label={t("أقسام الإعدادات", "Parts of the settings")}>
      {tabs.map(({ tab, icon: Icon, name }) => <a key={tab} href={at + (tab && "&tab=" + tab)} aria-current={tab === current ? "page" : undefined}><Icon size={18} strokeWidth={1.5} aria-hidden="true" />{name}</a>)}
    </nav>
  );
}
