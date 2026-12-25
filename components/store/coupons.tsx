"use client";
// A store's coupons and the orders that used one (V016).
import { Pencil, Play, Plus, Search, Square, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { canEdit, canStart, canStop, changeCoupon, couponFormOf, createCoupon, readCoupon, statuses, type Coupon, type CouponForm, type CouponUse } from "../../lib/coupons";
import { riyals, type Codes } from "../../lib/settings";
import { openForm, openQuestion } from "./question";
import { about, day, Field, goTo, Refused, useSaving } from "./settings";
import css from "./coupons.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
const states: Record<Coupon["status"], Words> = {
  running: { ar: "فعّال", en: "Running" }, scheduled: { ar: "مجدول", en: "Scheduled" }, draft: { ar: "مسودة", en: "Draft" }, stopped: { ar: "متوقف", en: "Stopped" }, used_up: { ar: "اكتمل استخدامه", en: "Used up" }, ended: { ar: "منتهٍ", en: "Ended" },
};
const money = (lang: Locale, minor: number) => lang === "ar" ? riyals(minor) + " ر.س" : "SAR " + riyals(minor);
const required = { ar: "هذا الحقل مطلوب.", en: "This box is required." }, long = { ar: "الحد الأقصى 100 حرف.", en: "At most 100 characters." };
const wrong: Record<keyof CouponForm, Record<string, Words>> = {
  name: { required, long }, kind: {}, startsOn: { required },
  code: { required, invalid: { ar: "من 3 إلى 30 خانة: حروف إنجليزية وأرقام و - _ $ فقط.", en: "3 to 30 characters: English letters, digits and - _ $ only." }, taken: { ar: "يستخدم كوبون آخر في متجرك هذا الكود.", en: "Another coupon of your store has this code." } },
  value: { required, percent: { ar: "اكتب نسبة من 1 إلى 100 بلا كسور.", en: "Enter a whole percent from 1 to 100." }, amount: { ar: "اكتب مبلغاً أكبر من صفر، مثل 25.", en: "Enter an amount above zero, such as 25." } },
  useLimit: { invalid: { ar: "اكتب عدداً أكبر من صفر، أو اترك الحقل فارغاً.", en: "Enter a number above zero, or leave the box empty." } },
  endsOn: { required, before_start: { ar: "تاريخ النهاية قبل تاريخ البداية.", en: "The end date is before the start date." } },
};
const own: Record<string, Words> = { stale: { ar: "غيّر شخص آخر هذا الكوبون قبل حفظك، فلم يُحفظ شيء.", en: "Somebody changed this coupon before you saved, so nothing was saved." },
  // Only for a new one: its first answers were lost, but it is stored, and then something was changed in the window.
  conflict: { ar: "حُفظ هذا الكوبون كمسودة بما كتبته أولاً، ولم يُحفظ تعديلك بعدها. أغلق النافذة، ثم عدّل المسودة من القائمة.", en: "This coupon is already saved as a draft with what you typed first. Your change after that was not saved. Close this window, then edit the draft in the list." } };

export type CouponsShown = { search: string; status: string; page: number; size: number; total: number } & ({ view: "coupons"; rows: Coupon[] } | { view: "uses"; rows: CouponUse[] });
type Who = { lang: Locale; account: string; store: string };

/** A table that becomes cards where it is narrow. The column's name then stands before each value, and the roles keep it a table for a screen reader. */
const List = ({ heads, rows }: { heads: string[]; rows: { key: string; cells: React.ReactNode[] }[] }) => (
  <table className={css.table} role="table">
    <thead role="rowgroup"><tr role="row">{heads.map(name => <th key={name} role="columnheader" scope="col">{name}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map(({ key, cells: [first, ...rest] }) => (
      <tr key={key} role="row"><th role="rowheader" scope="row">{first}</th>{rest.map((cell, i) => <td key={heads[i + 1]} role="cell" data-l={heads[i + 1]}><div>{cell}</div></td>)}</tr>
    ))}</tbody>
  </table>
);

export function Coupons({ lang, account, store, today, may, shown }: Who & { today: string; may: { write: boolean; publish: boolean }; shown: CouponsShown }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, router = useRouter(), saving = useSaving(false);
  const [open, setOpen] = useState<{ key: string; coupon: Coupon | null } | null>(null), [changed, setChanged] = useState<Record<string, Coupon>>({}), [said, setSaid] = useState("");
  const { view, search, status, page, size, total } = shown, last = Math.max(1, Math.ceil(total / size));
  const to = (more: Record<string, string | number>) => "/vendor/coupons?" + new URLSearchParams(Object.entries({ store, view, search, status, ...more }).flatMap(([name, value]) => value && !(name === "view" && value === "coupons") ? [[name, String(value)]] : []));
  /** The server's list comes a moment later, so the answer itself is shown first. */
  const now = (row: Coupon) => { const mine = changed[row.id]; return mine && Number(mine.revision) > Number(row.revision) ? mine : row; };
  const keep = (coupon: Coupon, words: string) => { setChanged({ ...changed, [coupon.id]: coupon }); setSaid(words); setOpen(null); router.refresh(); };
  async function press(coupon: Coupon, action: "start" | "stop") {
    setSaid("");
    const answer = await saving.run(() => changeCoupon(account, store, coupon, action));
    if (answer?.ok) keep(answer.value, action === "start" ? t("بدأ الكوبون: ", "The coupon was started: ") + coupon.code : t("توقف الكوبون: ", "The coupon was stopped: ") + coupon.code);
  }
  const small = `${shared.button} ${shared.small}`;
  return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{t("الكوبونات", "Coupons")}</h1><p>{t("إدارة ومتابعة جميع الكوبونات", "Manage and follow all coupons")}</p></div>
        {may.write && <button type="button" className={`${shared.button} ${shared.main}`} onClick={() => { setSaid(""); setOpen({ key: crypto.randomUUID(), coupon: null }); }}><Plus size={20} strokeWidth={1.5} aria-hidden="true" />{t("إضافة كوبون", "Add coupon")}</button>}</div>
      <nav className={css.views} aria-label={t("أقسام الكوبونات", "Coupon sections")}>
        <a href={to({ view: "coupons", search: "", status: "" })} aria-current={view === "coupons" ? "page" : undefined}>{t("الكوبونات", "Coupons")}</a>
        <a href={to({ view: "uses", search: "", status: "" })} aria-current={view === "uses" ? "page" : undefined}>{t("الطلبات التي استخدمت كوبوناً", "Orders that used a coupon")}</a>
      </nav>
      <form className={css.filter} method="get" action="/vendor/coupons" role="search">
        <input type="hidden" name="store" value={store} />{view === "uses" && <input type="hidden" name="view" value="uses" />}
        <div className={shared.box}><input type="search" name="search" maxLength={100} defaultValue={search} aria-label={view === "uses" ? t("ابحث برقم الطلب أو الكود", "Search by order or code") : t("ابحث بالاسم أو الكود", "Search by name or code")} placeholder={view === "uses" ? t("رقم الطلب أو الكود", "Order or code") : t("الاسم أو الكود", "Name or code")} /></div>
        {view === "coupons" && <div className={shared.box}><select name="status" defaultValue={status} aria-label={t("الحالة", "Status")}><option value="">{t("كل الحالات", "Every status")}</option>{statuses.map(one => <option key={one} value={one}>{states[one][lang]}</option>)}</select></div>}
        <button type="submit" className={`${shared.button} ${shared.edge}`}><Search size={20} strokeWidth={1.5} aria-hidden="true" />{t("بحث", "Search")}</button>
      </form>
      <p className={css.told} role="status">{said}</p>
      <Refused lang={lang} code={saving.trouble} own={own} />
      {!shown.rows.length ? <p className={css.empty}>{search || status ? t("لا توجد نتائج مطابقة.", "Nothing matches.") : view === "uses" ? t("لم يستخدم أي طلب كوبوناً بعد.", "No order has used a coupon yet.") : t("لا توجد كوبونات بعد. أضف أول كوبون لمتجرك.", "There are no coupons yet. Add your store's first one.")}</p> : (
        <div className={css.list}>
          {shown.view === "coupons" ? <List heads={[t("الكوبون", "Coupon"), t("الخصم", "Discount"), t("المدة", "Period"), t("الاستخدام", "Uses"), t("مجموع الخصم", "Total discount"), t("الحالة", "Status"), t("الإجراءات", "Actions")]} rows={shown.rows.map(now).map(coupon => ({ key: coupon.id, cells: [
            <>{coupon.name}<bdi dir="ltr">{coupon.code}</bdi></>,
            coupon.kind === "percent" ? <bdi dir="ltr">{coupon.value}%</bdi> : money(lang, coupon.value),
            <>{day(lang, coupon.startsOn)}<br />{t("إلى", "to")} {day(lang, coupon.endsOn)}</>,
            <>{coupon.used}{coupon.useLimit !== null && <> {t("من", "of")} {coupon.useLimit}</>}</>,
            money(lang, coupon.discountedMinor),
            <span className={css.state} data-state={coupon.status}>{states[coupon.status][lang]}</span>,
            <div className={css.does}>
              {canEdit(coupon, may) && <button type="button" className={small} aria-label={t("تعديل ", "Edit ") + coupon.code} onClick={() => { setSaid(""); setOpen({ key: "", coupon }); }}><Pencil size={16} strokeWidth={1.5} aria-hidden="true" />{t("تعديل", "Edit")}</button>}
              {may.publish && canStart(coupon) && <button type="button" className={small} aria-disabled={saving.busy || undefined} aria-label={t("تشغيل ", "Start ") + coupon.code} onClick={() => press(coupon, "start")}><Play size={16} strokeWidth={1.5} aria-hidden="true" />{t("تشغيل", "Start")}</button>}
              {may.publish && canStop(coupon) && <button type="button" className={small} aria-disabled={saving.busy || undefined} aria-label={t("إيقاف ", "Stop ") + coupon.code} onClick={() => press(coupon, "stop")}><Square size={16} strokeWidth={1.5} aria-hidden="true" />{t("إيقاف", "Stop")}</button>}
            </div>,
          ] }))} /> : <List heads={[t("رقم الطلب", "Order"), t("السعر", "Price"), t("كود الخصم", "Discount code"), t("الخصم", "Discount"), t("السعر بعد الخصم", "After discount"), t("تاريخ الاستخدام", "Used on")]} rows={shown.rows.map(use => ({ key: use.orderId + use.couponId, cells: [
            <bdi dir="ltr">{use.orderId}</bdi>, money(lang, use.beforeMinor), <bdi dir="ltr">{use.code}</bdi>, money(lang, use.discountMinor), money(lang, use.afterMinor),
            <>{day(lang, use.usedAt)}{use.released && <small>{t("أُعيد الاستخدام لأن الطلب لم يكتمل", "Given back, the order was not completed")}</small>}</>,
          ] }))} />}
        </div>
      )}
      {total > 0 && <nav className={css.pages} aria-label={t("صفحات النتائج", "Result pages")}>
        <p>{t(`عرض ${Math.min((page - 1) * size + 1, total)} إلى ${Math.min(page * size, total)} من ${total} نتيجة`, `Showing ${Math.min((page - 1) * size + 1, total)} to ${Math.min(page * size, total)} of ${total} results`)}</p>
        {page > 1 && <a className={small} href={to({ page: page - 1 })}>{t("السابق", "Previous")}</a>}
        {page < last && <a className={small} href={to({ page: page + 1 })}>{t("التالي", "Next")}</a>}
      </nav>}
      {open && <CouponDialog key={open.key || open.coupon!.id} {...{ lang, account, store, today, open }} again={() => router.refresh()} close={() => setOpen(null)} done={coupon => keep(coupon, open.coupon ? t("حُفظ الكوبون: ", "The coupon was saved: ") + coupon.code
        : may.publish ? t("حُفظ الكوبون كمسودة. اضغط تشغيل ليعمل عند الدفع: ", "The coupon was saved as a draft. Press Start so that it works at checkout: ") + coupon.code : t("حُفظ الكوبون كمسودة. يشغّله من لديه صلاحية النشر: ", "The coupon was saved as a draft. Somebody with the right to publish starts it: ") + coupon.code)} />}
    </div>
  );
}

function CouponDialog({ lang, account, store, today, open: { key, coupon }, again, close, done }: Who & { today: string; open: { key: string; coupon: Coupon | null }; /** Reads the list again. */ again: () => void; close: () => void; done: (coupon: Coupon) => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [first] = useState(() => couponFormOf(coupon, today)), [form, setForm] = useState(first), [errors, setErrors] = useState<Codes<CouponForm>>({});
  const typed = JSON.stringify(form) !== JSON.stringify(first), saving = useSaving(typed);
  const box = useRef<HTMLDialogElement>(null), question = useRef<HTMLDialogElement>(null), over = useRef(false);
  useEffect(() => { if (!box.current!.open) openForm(box.current!); }, []);
  const end = () => { over.current = true; box.current!.close(); };
  /** X, Escape and a phone's way back. What is typed is not thrown away without a question. */
  const leave = () => { if (saving.busy) return; if (typed) openQuestion(question.current!); else end(); };
  /** A browser may close the window without asking the page, for example at a second Escape. Then it opens again. */
  const closed = () => { if (over.current) return close(); openForm(box.current!); leave(); };
  const error = (name: keyof CouponForm) => errors[name] && (wrong[name][errors[name]!] ?? wrong[name].invalid ?? required)[lang];
  // The window goes away with the answer, and what is typed until then would go with it.
  const put = (change: Partial<CouponForm>) => { if (saving.busy) return; setForm({ ...form, ...change }); setErrors(Object.fromEntries(Object.entries(errors).filter(([name]) => !(name in change)))); };
  const show = (found: Codes<CouponForm>) => { setErrors(found); const box = (["name", "code", "value", "useLimit", "startsOn", "endsOn"] as const).find(name => found[name]); if (box) goTo("coupon-" + box); };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    const read = readCoupon(form, coupon);
    if (read.errors) { saving.say("invalid"); return show(read.errors); }
    const answer = await saving.run(() => coupon ? changeCoupon(account, store, coupon, "edit", read.body) : createCoupon(account, store, key, read.body));
    if (answer?.ok) return done(answer.value);
    if (answer?.code === "conflict") again();
    if (answer) show(answer.fields);
  }
  const text = (name: Exclude<keyof CouponForm, "kind">, hint = false) => ({ ...about("coupon-" + name, error(name), hint), value: form[name], onChange: (event: React.ChangeEvent<HTMLInputElement>) => put({ [name]: event.target.value }) });
  return (<>
    <dialog ref={box} className={css.dialog} aria-labelledby="coupon-title" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); if (!event.repeat) leave(); } }}
      onCancel={event => { event.preventDefault(); leave(); }} onClose={closed}>
      <form className={shared.page} onSubmit={save} noValidate>
        <div className={css.top}><div><h2 id="coupon-title">{coupon ? t("تعديل الكوبون", "Edit the coupon") : t("إضافة كوبون جديد", "Add a new coupon")}</h2><p>{t("حدد شروط الكوبون ومعلوماته الأساسية", "Set the coupon's terms and basic details")}</p></div>
          <button type="button" className={css.x} aria-label={t("إغلاق", "Close")} disabled={saving.busy} onClick={leave}><X size={20} strokeWidth={1.5} aria-hidden="true" /></button></div>
        <div className={shared.fields}>
          <Field id="coupon-name" label={t("اسم الكوبون", "Coupon name")} error={error("name")}><input {...text("name")} maxLength={100} autoComplete="off" /></Field>
          <Field id="coupon-code" label={t("كود الكوبون", "Coupon code")} error={error("code")}><input {...text("code")} dir="ltr" maxLength={30} autoComplete="off" spellCheck={false} style={{ textTransform: "uppercase" }} /></Field>
          <Field id="coupon-kind" label={t("نوع الخصم", "Discount type")}><select id="coupon-kind" value={form.kind} onChange={event => put({ kind: event.target.value as Coupon["kind"], value: "" })}><option value="percent">{t("نسبة", "Percent")}</option><option value="amount">{t("مبلغ", "Amount")}</option></select></Field>
          <Field id="coupon-value" label={form.kind === "percent" ? t("نسبة الخصم", "Discount percent") : t("مبلغ الخصم", "Discount amount")} error={error("value")}>{form.kind === "amount" && <span className={shared.unit}>{t("ر.س", "SAR")}</span>}<input {...text("value")} dir="ltr" inputMode="decimal" maxLength={14} autoComplete="off" />{form.kind === "percent" && <span className={shared.unit} style={{ paddingInline: "0 12px" }}>%</span>}</Field>
          <Field id="coupon-useLimit" wide label={t("الاستخدام الأقصى (اختياري)", "Maximum uses (optional)")} error={error("useLimit")} hint={t("اتركه فارغاً ليعمل بلا حد.", "Leave it empty for no limit.")}><input {...text("useLimit", true)} dir="ltr" inputMode="numeric" maxLength={10} autoComplete="off" /></Field>
          <Field id="coupon-startsOn" label={t("تاريخ البداية", "Start date")} error={error("startsOn")}><input {...text("startsOn")} type="date" /></Field>
          <Field id="coupon-endsOn" label={t("تاريخ النهاية", "End date")} error={error("endsOn")}><input {...text("endsOn")} type="date" min={form.startsOn || undefined} /></Field>
        </div>
        {coupon && (coupon.minimumMinor !== null || coupon.personLimit !== null || coupon.products) && <p className={shared.info}>{t("لهذا الكوبون شروط أخرى (حد أدنى أو حد لكل عميل أو منتجات محددة)، وتبقى كما هي.", "This coupon has other terms (a minimum, a limit for each customer or chosen products). They stay as they are.")}</p>}
        <div className={shared.foot}><button type="submit" className={`${shared.button} ${shared.main}`} aria-disabled={saving.busy || undefined}>{saving.busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ الكوبون", "Save coupon")}</button></div>
        <Refused lang={lang} code={saving.trouble} own={own} />
      </form>
    </dialog>
    {/* Beside the window and not in it: React would hand the closing of an inner one to the window too. */}
    <dialog ref={question} className={shared.ask} aria-labelledby="leave-title" aria-describedby="leave-text">
      <h2 id="leave-title">{t("تغلق النافذة دون حفظ؟", "Close without saving?")}</h2>
      <p id="leave-text">{t("ما لم يُحفظ في هذه النافذة يضيع عند إغلاقها.", "What is not saved in this window is lost when it closes.")}</p>
      <button type="button" className={`${shared.button} ${shared.danger}`} onClick={() => { question.current!.close(); end(); }}>{t("نعم، أغلق دون حفظ", "Yes, close without saving")}</button>
      <button type="button" className={shared.button} data-safe onClick={() => question.current!.close()}>{t("لا، أكمل التعديل", "No, keep editing")}</button>
    </dialog>
  </>);
}
