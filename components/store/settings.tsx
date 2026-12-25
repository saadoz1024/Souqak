"use client";
// The settings centre (V017), the investment profile (V052) and the parts that every settings page uses.
import { BadgeCheck, Bell, ChartNoAxesColumn, CircleCheck, HandCoins, Info, Layers, Package, Palette, ShieldCheck, Store, Truck, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { groups, investmentFormOf, listed, readInvestment, saveConsent, saveInvestment, type Codes, type Consent, type Investment, type InvestmentForm, type Shown } from "../../lib/settings";
import type { Answer } from "../../lib/vendor-documents";
import css from "./settings.module.css";

type Words = { ar: string; en: string };

// ---------------------------------------------------------------- Parts

/** What the person reads when a change was not taken. Everything typed stays where it is. */
const refusals: Record<string, Words> = {
  denied: { ar: "ليست لديك صلاحية لهذا التغيير. اطلبها من مالك المتجر.", en: "You do not have the right to make this change. Ask the store's owner for it." },
  signed_out: { ar: "انتهت جلستك. سجّل الدخول في تبويب آخر ثم احفظ مرة أخرى، وما كتبته باقٍ هنا.", en: "Your session ended. Sign in in another tab and save again. What you typed is still here." },
  other_account: { ar: "سُجّل الدخول الآن بحساب آخر في هذا المتصفح، فلم يُحفظ شيء.", en: "Another account is signed in on this browser now, so nothing was saved." },
  stale: { ar: "غيّر شخص آخر هذه الإعدادات قبل حفظك، فلم يُحفظ شيء.", en: "Somebody changed these settings before you saved, so nothing was saved." },
  invalid: { ar: "لم يُحفظ شيء. صحّح الحقول المعلّمة.", en: "Nothing was saved. Correct the marked fields." },
  unsaved: { ar: "انقطع الاتصال ولم يُحفظ شيء. احفظ مرة أخرى.", en: "The connection was lost and nothing was saved. Save again." },
  unconfirmed: { ar: "انقطع الاتصال ولا نعرف هل حُفظ التغيير. احفظ مرة أخرى للتأكد، ولن يُحفظ مرتين.", en: "The connection was lost and we do not know whether the change was saved. Save again to be sure. It is never saved twice." },
  too_many: { ar: "محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.", en: "Too many tries. Wait a little and try again." },
  failed: { ar: "لم يُحفظ شيء. حاول مرة أخرى بعد قليل.", en: "Nothing was saved. Try again in a little while." },
};

export function Refused({ lang, code, own = {} }: { lang: Locale; code: string; own?: Record<string, Words> }) {
  if (!code) return null;
  return (
    <p className={css.wrong} role="alert">
      {(own[code] ?? refusals[code] ?? refusals.failed!)[lang]}
      {code === "stale" && <> <button type="button" onClick={() => location.reload()}>{lang === "ar" ? "حمّل الصفحة من جديد" : "Load the page again"}</button></>}
      {code === "signed_out" && <> <a href="/sign-in" target="_blank" rel="noreferrer">{lang === "ar" ? "تسجيل الدخول" : "Sign in"}</a></>}
    </p>
  );
}

/** One change at a time: a second press while the first runs does nothing. While something is typed and not saved, leaving asks first and nothing says "Saved". */
export function useSaving(dirty: boolean) {
  const working = useRef(false);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState(""), [done, setDone] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [dirty]);
  async function run<T>(work: () => Promise<Answer<T>>): Promise<Answer<T> | null> {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    setTrouble("");
    setDone(false);
    const answer = await work();
    working.current = false;
    setBusy(false);
    if (answer.ok) setDone(true);
    else setTrouble(answer.code);
    return answer;
  }
  return { busy, trouble, done: done && !dirty, run, say: (code: string) => { setDone(false); setTrouble(code); } };
}
export type Saving = ReturnType<typeof useSaving>;

export function Head({ title, sub }: { title: string; sub: string }) {
  return <div className={css.head}><div><h1>{title}</h1><p>{sub}</p></div></div>;
}

export function Card({ id, icon: Icon, title, sub, all, children }: { id: string; icon: LucideIcon; title: string; sub: string; all?: boolean; children: React.ReactNode }) {
  return (
    <section className={all ? css.card + " " + css.all : css.card} aria-labelledby={id + "-title"}>
      <div className={css.cardHead}><i><Icon size={22} strokeWidth={1.5} aria-hidden="true" /></i><div><h2 id={id + "-title"}>{title}</h2><p>{sub}</p></div></div>
      {children}
    </section>
  );
}

/** The name above, the box, and below it what is wrong or what helps. The box gets `about(id, …)` so that both are read out. */
export function Field({ id, label, hint, error, children, wide }: { id: string; label: string; hint?: React.ReactNode; error?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? css.group + " " + css.all : css.group}>
      <label htmlFor={id}>{label}</label>
      <div className={css.box} data-wrong={error ? "" : undefined}>{children}</div>
      {error && <p className={css.error} id={id + "-error"}>{error}</p>}
      {hint && <p className={css.hint} id={id + "-hint"}>{hint}</p>}
    </div>
  );
}
export const about = (id: string, error?: string, hint = false) => ({
  id, "aria-invalid": error ? true : undefined, "aria-describedby": [error && id + "-error", hint && id + "-hint"].filter(Boolean).join(" ") || undefined,
});

export function SwitchRow({ id, label, hint, on, change, off }: { id: string; label: React.ReactNode; hint?: string; on: boolean; change: (on: boolean) => void; off?: boolean }) {
  return (
    <div className={css.row}>
      <label htmlFor={id}><b>{label}</b>{hint && <span className={css.hint} id={id + "-hint"}>{hint}</span>}</label>
      <input type="checkbox" role="switch" className={css.switch} id={id} checked={on} disabled={off} aria-describedby={hint ? id + "-hint" : undefined} onChange={event => change(event.target.checked)} />
    </div>
  );
}

export function SaveBar({ lang, saving, label, second }: { lang: Locale; saving: Saving; label?: string; second?: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.foot}>
      <button type="submit" className={`${css.button} ${second ? css.edge : css.main}`} aria-disabled={saving.busy || undefined}>{saving.busy ? t("جارٍ الحفظ…", "Saving…") : label ?? t("حفظ التغييرات", "Save changes")}</button>
      <p className={css.said} role="status">{saving.done && <><CircleCheck size={20} strokeWidth={1.5} aria-hidden="true" />{t("تم الحفظ", "Saved")}</>}</p>
    </div>
  );
}

/** The first box with a mistake gets the keyboard. */
export const goTo = (id: string) => setTimeout(() => document.getElementById(id)?.focus());
export const day = (lang: Locale, at: string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "long", timeZone: "Asia/Riyadh" }).format(new Date(at));

// ---------------------------------------------------------------- V017

/** Whether a person may open the page behind a card. That page asks again. */
type May = (has: (right: string) => boolean) => boolean;
const choices: { icon: LucideIcon; href: string; may: May; title: Words; text: Words }[] = [
  { icon: HandCoins, href: "/vendor/settings/investment", may: has => ["write", "read", "consent"].some(right => has("vendor.investment." + right)), title: { ar: "الاستثمار", en: "Investment" }, text: { ar: "حدد نسبة الاستثمار المتاحة، والهدف الاستثماري، والمبلغ المستهدف لجذب المستثمرين.", en: "Set the available investment share, the goal and the target amount to attract investors." } },
  { icon: Package, href: "/vendor/products", may: has => has("vendor.catalog.read"), title: { ar: "إدارة المتجر", en: "Store management" }, text: { ar: "إدارة منتجاتك، الكميات، الأسعار، التصنيفات والخيارات بكل سهولة.", en: "Manage products, quantities, prices, categories and options with ease." } },
  { icon: Layers, href: "/vendor/plan", may: has => has("vendor.setup.read") && has("business.plan.manage"), title: { ar: "الخدمات والباقات", en: "Services and plans" }, text: { ar: "استعرض الباقات المتاحة، وأدر اشتراكاتك.", en: "Browse the available plans and manage your subscription." } },
  // The documents belong to the person's own application. Without one that is open they lead to the home page, which asks for this right.
  { icon: BadgeCheck, href: "/vendor/documents", may: has => has("vendor.setup.read"), title: { ar: "توثيق المتجر", en: "Store verification" }, text: { ar: "وثق متجرك في لحظات", en: "Verify your store in moments" } },
  { icon: Truck, href: "/vendor/settings/shipping", may: has => has("vendor.store.read"), title: { ar: "الشحن والتوصيل", en: "Shipping and delivery" }, text: { ar: "إدارة شركات الشحن، مناطق التوصيل، التكاليف وأوقات الشحن.", en: "Manage shipping companies, delivery areas, costs and shipping times." } },
  { icon: Palette, href: "/vendor/settings/appearance", may: has => has("vendor.workspace.look"), title: { ar: "إعدادات المظهر الخارجي", en: "Appearance settings" }, text: { ar: "خصص الألوان وحجم الخط لتناسبك.", en: "Choose the colours and the text size that suit you." } },
];
/** Drawn only in the settings' own menu. Here too, so that nobody has to guess the way. The last two belong to the person, not to the store. */
const more: { icon: LucideIcon; href: string; may?: May; title: Words }[] = [
  { icon: Store, href: "/vendor/settings/store", may: has => has("vendor.store.read"), title: { ar: "بيانات المتجر", en: "Store details" } },
  { icon: Bell, href: "/vendor/settings/notifications", title: { ar: "الإشعارات", en: "Notifications" } },
  { icon: ShieldCheck, href: "/vendor/settings/security", title: { ar: "الأمان", en: "Security" } },
];

export function SettingsHome({ lang, store, rights }: { lang: Locale; store: string; rights: readonly string[] }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, at = "?store=" + encodeURIComponent(store);
  const open = ({ may }: { may?: May }) => !may || may(right => rights.includes(right)), cards = choices.filter(open);
  return (
    <div className={css.page}>
      <Head title={t("مرحبًا بك في مركز إدارة متجرك", "Welcome to your store management centre")} sub={t("يمكنك من هنا إدارة جميع جوانب متجرك وتطويره بسهولة.", "Manage and grow every part of your store from here.")} />
      {cards.length > 0 && <ul className={css.choices}>
        {cards.map(({ icon: Icon, href, title, text }) => (
          <li key={href} style={{ display: "grid" }}><a className={css.choice} href={href + at}><i><Icon size={44} strokeWidth={1.25} aria-hidden="true" /></i><b>{title[lang]}</b><span>{text[lang]}</span></a></li>
        ))}
      </ul>}
      <nav className={css.more} aria-label={t("إعدادات أخرى", "More settings")}>
        {more.filter(open).map(({ icon: Icon, href, title }) => <a key={href} href={href + at}><Icon size={20} strokeWidth={1.5} aria-hidden="true" />{title[lang]}</a>)}
      </nav>
    </div>
  );
}

// ---------------------------------------------------------------- V052

const wrong: Record<keyof InvestmentForm, Record<string, Words>> = {
  share: { required: { ar: "اكتب النسبة.", en: "Enter the share." }, invalid: { ar: "اكتب رقماً من 1 إلى 49.", en: "Enter a number from 1 to 49." } },
  goal: { required: { ar: "اكتب الهدف من الاستثمار.", en: "Enter the investment goal." }, long: { ar: "الحد الأقصى 500 حرف.", en: "At most 500 characters." } },
  target: { invalid: { ar: "اكتب مبلغاً أكبر من صفر، مثل 50000، أو اترك الحقل فارغاً.", en: "Enter an amount above zero, such as 50000, or leave the box empty." } },
  takesOffers: {},
};
/** The server's names of the boxes, if it finds a mistake this page did not. */
const boxes: Record<string, keyof InvestmentForm> = { sharePercent: "share", goal: "goal", targetMinor: "target" };

export function InvestmentProfile({ lang, account, store, offer, consent, mayConsent }: {
  lang: Locale; account: string; store: string;
  /** Null: this person has no right to it, so the part is not there. */
  offer: { stored: Investment | null } | null; consent: Consent | null; mayConsent: boolean;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.page}>
      <Head title={t("الملف الاستثماري", "Investment profile")} sub={t("حسّن ملفك الاستثماري لزيادة فرص ظهور متجرك.", "Improve your investment profile to raise your store's visibility.")} />
      {offer && <Offer lang={lang} account={account} store={store} first={offer.stored} />}
      {consent && <SeenByInvestors lang={lang} account={account} store={store} first={consent} may={mayConsent} />}
    </div>
  );
}

function Offer({ lang, account, store, first }: { lang: Locale; account: string; store: string; first: Investment | null }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first), [form, setForm] = useState(() => investmentFormOf(first)), [errors, setErrors] = useState<Codes<InvestmentForm>>({});
  const saving = useSaving(JSON.stringify(form) !== JSON.stringify(investmentFormOf(stored)));
  const error = (name: keyof InvestmentForm) => errors[name] && (wrong[name][errors[name]!] ?? wrong[name].invalid ?? refusals.invalid!)[lang];
  const put = (change: Partial<InvestmentForm>) => {
    setForm({ ...form, ...change });
    setErrors(Object.fromEntries(Object.entries(errors).filter(([name]) => !(name in change))));
  };
  const show = (found: Codes<InvestmentForm>) => {
    setErrors(found);
    const box = (["share", "goal", "target"] as const).find(name => found[name]);
    if (box) goTo("offer-" + box);
  };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    const read = readInvestment(form);
    if (read.errors) { saving.say("invalid"); return show(read.errors); }
    const answer = await saving.run(() => saveInvestment(account, store, stored, read.body));
    // What was typed while this was being saved stays as it is.
    if (answer?.ok) { setStored(answer.value); setForm(now => now === form ? investmentFormOf(answer.value) : now); setErrors({}); }
    else if (answer) show(Object.fromEntries(Object.entries(answer.fields).flatMap(([name, code]) => boxes[name] ? [[boxes[name], code]] : [])));
  }
  const share = Number(form.share);
  return (
    <form onSubmit={save} noValidate>
      <div className={css.grid}>
        <Card id="share" icon={ChartNoAxesColumn} title={t("نسبة الاستثمار المتاحة", "Available investment share")} sub={t("حدد النسبة القصوى من ملكية متجرك التي ترغب في إتاحتها للمستثمرين.", "Set the largest share of your store's ownership to offer investors.")}>
          <Field id="offer-share" label={t("نسبة الاستثمار المتاحة", "Available investment share")} error={error("share")}>
            <input {...about("offer-share", error("share"))} dir="ltr" inputMode="numeric" autoComplete="off" maxLength={4} value={form.share} onChange={event => put({ share: event.target.value })} />
            <span className={css.unit} style={{ paddingInline: "0 12px" }}>%</span>
          </Field>
          <input type="range" className={css.range} min={1} max={49} value={share >= 1 && share <= 49 ? share : 1} aria-label={t("شريط نسبة الاستثمار", "Investment share slider")}
            aria-valuetext={share >= 1 && share <= 49 ? share + "%" : t("لم تُحدد بعد", "Not set yet")} onChange={event => put({ share: event.target.value })} />
          <div className={css.ends} aria-hidden="true"><bdi dir="ltr">1%</bdi><bdi dir="ltr">49%</bdi></div>
          <p className={css.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{t("يمكنك تحديد نسبة من 1% إلى 49% من ملكية المتجر لإتاحتها للمستثمرين.", "You can offer investors from 1% to 49% of the store's ownership.")}</p>
        </Card>
        <Card id="offer" icon={Store} title={t("معلومات الاستثمار", "Investment details")} sub={t("أدخل هدفك والمبلغ الذي تسعى إليه", "Enter your goal and the amount you want to raise")}>
          <div className={css.group} style={{ gap: 20 }}>
            <Field id="offer-goal" label={t("الهدف من الاستثمار", "Investment goal")} error={error("goal")}>
              <textarea {...about("offer-goal", error("goal"))} rows={3} maxLength={500} value={form.goal} onChange={event => put({ goal: event.target.value })} />
            </Field>
            <Field id="offer-target" label={t("المبلغ المستهدف (اختياري)", "Target amount (optional)")} error={error("target")} hint={t("المبلغ الذي تسعى للحصول عليه من المستثمرين.", "The amount you want to raise from investors.")}>
              <span className={css.unit}>{t("ر.س", "SAR")}</span>
              <input {...about("offer-target", error("target"), true)} dir="ltr" inputMode="decimal" autoComplete="off" maxLength={16} value={form.target} onChange={event => put({ target: event.target.value })} />
            </Field>
            <SwitchRow id="offer-takes" label={t("استقبال عروض الاستثمار", "Receive investment offers")} hint={t("عند إيقاف الخيار، لن يتمكن المستثمرون من إرسال عروض.", "When this is off, investors cannot send offers.")} on={form.takesOffers} change={takesOffers => put({ takesOffers })} />
          </div>
        </Card>
      </div>
      <SaveBar lang={lang} saving={saving} />
      <Refused lang={lang} code={saving.trouble} />
    </form>
  );
}

/** What each switch opens, from the measures in db/migrations/2026-12-26-investors.sql. Some figures need two switches. */
const seen: Record<keyof Shown, Words & { about: Words }> = {
  sales: { ar: "المبيعات", en: "Sales", about: { ar: "مجموع المبيعات كل أسبوع وشهر، ومتوسط قيمة الطلب إذا فعّلت الطلبات أيضاً.", en: "Total sales by week and month, and the average order value if orders are on too." } },
  growth: { ar: "نمو المبيعات", en: "Sales growth", about: { ar: "نسبة نمو المبيعات، ونمو الطلبات وكل منتج إذا فعّلتهما أيضاً.", en: "How fast sales grow, and also orders and each product if those are on too." } },
  orders: { ar: "الطلبات والعملاء", en: "Orders and customers", about: { ar: "عدد الطلبات والعملاء الجدد، ونسبتا الشراء المتكرر والإرجاع.", en: "The number of orders and new customers, and the shares of repeat purchases and returns." } },
  products: { ar: "المنتجات", en: "Products", about: { ar: "أسماء المنتجات وصورها والكمية المباعة، ومبيعات كل منتج إذا فعّلت المبيعات أيضاً.", en: "Product names, pictures and quantity sold, and each product's sales if sales are on too." } },
};
const notOpen: Record<string, Words> = { denied: {
  ar: "لم يُقبل التغيير. لا يظهر للمستثمرين إلا متجر مفتوح: افتح متجرك من الصفحة الرئيسية أولاً.",
  en: "The change was not accepted. Only an open store can be shown to investors: open your store from Home first." } };

/** Not drawn. Without it no store ever comes into the investors' list, because the server waits for the store's agreement. */
function SeenByInvestors({ lang, account, store, first, may }: { lang: Locale; account: string; store: string; first: Consent; may: boolean }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first), [wanted, setWanted] = useState<Shown>(first);
  const saving = useSaving(groups.some(name => wanted[name] !== stored[name]));
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const answer = await saving.run(() => saveConsent(account, store, stored, wanted));
    // A switch moved while this was being saved stays where it is.
    if (answer?.ok) { setStored(answer.value); setWanted(now => now === wanted ? answer.value : now); }
  }
  return (
    <form onSubmit={save} style={{ marginBlockStart: 16 }}>
      <Card id="seen" icon={HandCoins} title={t("ما يراه المستثمرون", "What investors see")} sub={t("اختر الأرقام التي يراها المستثمرون عن متجرك. يظهر متجرك في قائمتهم عندما تختار واحداً منها على الأقل.", "Choose the figures investors may see about your store. Your store is in their list once you choose at least one.")}>
        {groups.map(name => <SwitchRow key={name} id={"seen-" + name} label={seen[name][lang]} hint={seen[name].about[lang]} on={wanted[name]} off={!may} change={on => setWanted({ ...wanted, [name]: on })} />)}
        <p className={css.info}><Info size={18} strokeWidth={1.5} aria-hidden="true" />{listed(stored)
          ? <span>{t("متجرك يشارك هذه الأرقام مع المستثمرين", "Your store shares these figures with investors")}{stored.agreedAt && <> {t("منذ", "since")} <bdi>{day(lang, stored.agreedAt)}</bdi></>}. {t("إذا أوقفتها كلها يخرج متجرك من قائمتهم، وتبقى طلباتهم السابقة للقراءة فقط.", "If you turn all of them off, your store leaves their list and their earlier requests can only be read.")}</span>
          : <span>{t("متجرك لا يظهر للمستثمرين الآن.", "Your store is not shown to investors now.")}</span>}</p>
        {may ? <SaveBar lang={lang} saving={saving} second label={t("حفظ ما يراه المستثمرون", "Save what investors see")} /> : <p className={css.hint}>{refusals.denied![lang]}</p>}
        <Refused lang={lang} code={saving.trouble} own={listed(wanted) ? notOpen : {}} />
      </Card>
    </form>
  );
}
