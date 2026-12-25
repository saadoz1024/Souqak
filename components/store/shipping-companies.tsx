"use client";
// The shipping companies of a store: the list (V037) and one window over it for adding (V038 to V042), changing and deleting.
// No company is connected to Souqak yet. So nothing here says "connected", keys are not asked for, and the check looks only at the form of a number.
import { Check, Plus, Search, SquarePen, Truck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  carrierName, carrierStates, carrierText, companiesPage, companyKeys, companyName, deleteCarrier, failureWords, fieldWords, priceWords, pricings, readCarrier, saveCarrier, statusWords, switched,
  type Carrier, type CarrierState, type CarrierText, type Company, type Errors,
} from "../../lib/shipping";
import { day } from "../../lib/supplier-orders";
import { MenuIcon } from "./dashboard-icons";
import { changed, openQuestion } from "./question";
import { ShippingHead } from "./shipping-frame";
import { say, SwitchRow, Trouble, UnitField, useWindow, WindowHead } from "./shipping-parts";
import start from "./vendor-start.module.css";
import shared from "./shipping.module.css";
import css from "./shipping-companies.module.css";

const badge = (status: CarrierState) => shared.badge + (status === "active" ? "" : " " + shared[status]);
const plain = (text: string) => text.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

export function ShippingCompanies({ lang, account, store, write, companies }: { lang: Locale; account: string; store: string; write: boolean; companies: Carrier[] }) {
  const t = say(lang), page = companiesPage(store);
  const [rows, setRows] = useState(companies), [filter, setFilter] = useState<CarrierState | "all">("all"), [asked, setAsked] = useState("");
  const [editing, setEditing] = useState<Carrier | "new" | null>(null), [said, setSaid] = useState(""), [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null), working = useRef(false);

  const of = (state: CarrierState | "all") => rows.filter(({ status }) => state === "all" || status === state);
  const found = of(filter).filter(row => plain(row.nameAr + " " + row.nameEn).includes(plain(asked.trim())))
    .sort((a, b) => carrierName(a, lang).localeCompare(carrierName(b, lang), lang));
  const edit = (row: Carrier | "new") => { setSaid(""); setTrouble(null); setEditing(row); };
  async function turn(row: Carrier) {
    if (working.current) return;
    const next = switched(row, !row.active, lang);
    // Something in the row has to be put right first.
    if ("errors" in next) return edit(row);
    working.current = true;
    setBusy(row.id);
    setSaid("");
    setTrouble(null);
    const answer = await saveCarrier(account, store, rows, row, "", next.value);
    working.current = false;
    setBusy(null);
    if (answer.rows) setRows(answer.rows);
    if (!answer.ok) return setTrouble(answer.code);
    setSaid(row.active ? t(`أُوقفت الشركة: ${carrierName(row, lang)}`, `The company is turned off: ${carrierName(row, lang)}`) : t(`فُعّلت الشركة: ${carrierName(row, lang)}`, `The company is turned on: ${carrierName(row, lang)}`));
  }

  return <>
    <div className={shared.page}>
      <ShippingHead lang={lang} page="companies" store={store} text={t("الشركات التي تسلّمها طلبات متجرك.", "The companies that carry your store's orders.")} />
      {!write && <p className={shared.only}>{t("يمكنك الاطلاع فقط. يغيّر الشحن من لديه إذن من مالك المتجر.", "You can only look at this. Changing it needs permission from the owner of the store.")}</p>}
      <div className={css.facts}><MenuIcon name="info" /><div>
        <p>{t("سوقك غير مربوط بأي شركة شحن بعد. نحفظ بياناتك، ولا نرسل شيئًا إلى الشركة.", "Souqak is not connected to any shipping company yet. We keep your details and send nothing to the company.")}</p>
        <p>{t("يدفع المتسوق أقل سعر بين شركاتك النشطة. وبلا شركة نشطة يدفع سعر المنطقة.", "The shopper pays the lowest price among your active companies. With none active, the price of the zone.")}</p>
      </div></div>
      <section className={shared.card} aria-labelledby="list-title">
        <div className={css.top}>
          <h2 id="list-title">{t("شركات متجرك", "Your store's companies")}</h2>
          {write && <button type="button" className={shared.outline} aria-haspopup="dialog" onClick={() => edit("new")}><Plus size={18} aria-hidden="true" />{t("إضافة شركة شحن", "Add a company")}</button>}
        </div>
        {rows.length > 1 && (
          <div className={css.tools}>
            <div className={css.filters} role="group" aria-label={t("تصفية حسب الحالة", "Filter by state")}>
              {(["all", ...carrierStates] as const).map(state => <button type="button" key={state} aria-pressed={state === filter} onClick={() => setFilter(state)}>{state === "all" ? t("الكل", "All") : statusWords(state, lang)} ({of(state).length})</button>)}
            </div>
            <label className={css.search}><Search size={18} aria-hidden="true" /><span className="spoken">{t("بحث باسم الشركة", "Search by company name")}</span>
              <input type="search" value={asked} maxLength={120} placeholder={t("بحث باسم الشركة", "Search by company name")} onChange={event => setAsked(event.target.value)} /></label>
          </div>
        )}
        {found.length > 0 && (
          <table className={css.table} role="table" aria-labelledby="list-title">
            <thead role="rowgroup"><tr role="row">
              {[t("الشركة", "Company"), t("الحالة", "State"), t("سعر التوصيل", "Delivery price"), t("آخر تحديث", "Last change")].map(words => <th key={words} role="columnheader" scope="col">{words}</th>)}
              {write && <th role="columnheader" scope="col"><span className="spoken">{t("الإجراءات", "Actions")}</span></th>}
            </tr></thead>
            <tbody role="rowgroup">
              {found.map(row => {
                const name = carrierName(row, lang), detail = row.accountNumber ?? row.phone;
                return (
                  <tr role="row" key={row.id} aria-busy={busy === row.id || undefined}>
                    <td role="cell"><div className={css.who}><span className={css.sign} aria-hidden="true"><Truck size={20} strokeWidth={1.5} /></span><div className={css.words}><b>{name}</b>{detail && <span><bdi dir="ltr">{detail}</bdi></span>}</div></div></td>
                    <td role="cell" data-l={t("الحالة", "State")}><span className={badge(row.status)}>{statusWords(row.status, lang)}</span></td>
                    <td role="cell" data-l={t("سعر التوصيل", "Delivery price")}><bdi>{priceWords(row, lang)}</bdi></td>
                    <td role="cell" data-l={t("آخر تحديث", "Last change")}>{day(row.updatedAt, lang)}</td>
                    {write && <td role="cell"><div className={css.acts}>
                      {/* A company that still needs its number cannot be used, whatever its switch says. */}
                      <label className={css.hit}><input type="checkbox" role="switch" checked={row.status === "active"} disabled={row.status === "setup"} aria-label={t("تفعيل الشركة: ", "Use the company: ") + name} onChange={() => void turn(row)} /></label>
                      <button type="button" className={shared.icon} aria-haspopup="dialog" aria-label={(row.status === "setup" ? t("أكمل بيانات الشركة: ", "Finish the company's details: ") : t("تعديل الشركة: ", "Edit the company: ")) + name} onClick={() => { if (!working.current) edit(row); }}><SquarePen size={18} strokeWidth={1.5} aria-hidden="true" /></button>
                    </div></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!found.length && <div className={css.none} role="status">{rows.length ? <p>{t("لا توجد شركات مطابقة. غيّر البحث أو اختر «الكل».", "No matching companies. Change the search or choose “All”.")}</p> : <>
          <p>{t("لم تضف شركة شحن بعد.", "You have not added a shipping company yet.")}</p><p>{t("يعمل التوصيل من دونها بسعر مناطقك.", "Without one, delivery works at the price of your zones.")}</p></>}</div>}
      </section>
      <div className={css.below}>
        <Trouble lang={lang} code={trouble} page={page} />
        <p className={shared.said} role="status">{said}</p>
      </div>
    </div>
    {editing && <CompanyWindow lang={lang} account={account} store={store} page={page} first={editing === "new" ? null : editing} rows={rows} refresh={setRows}
      close={() => setEditing(null)} done={(next, words) => { setRows(next); setSaid(words); setEditing(null); }} />}
  </>;
}

/** Adding goes through three steps as drawn: the company, its details, and what was saved. Changing opens the details. */
function CompanyWindow({ lang, account, store, page, first, rows, refresh, close, done }: {
  lang: Locale; account: string; store: string; page: string; first: Carrier | null; rows: Carrier[];
  refresh: (rows: Carrier[]) => void; close: () => void; done: (rows: Carrier[], words: string) => void;
}) {
  const t = say(lang);
  const box = useWindow(), question = useRef<HTMLDialogElement>(null), working = useRef(false);
  const taken = (one: Company) => one !== "custom" && rows.some(({ company }) => company === one);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<"company" | "details" | "saved">(first ? "details" : "company");
  const [company, setCompany] = useState<Company>(() => first?.company ?? companyKeys.find(one => !taken(one))!);
  const [row, setRow] = useState(first), [text, setText] = useState(() => carrierText(first, lang)), [saved, setSaved] = useState<Carrier | null>(null);
  const [errors, setErrors] = useState<Errors>({}), [trouble, setTrouble] = useState<string | null>(null), [busy, setBusy] = useState<"save" | "delete" | null>(null);
  useEffect(() => { if (Object.keys(errors).length) box.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [errors]);

  /** Another step stands in the place of this one: a second press must not answer it, and its title is read out. */
  const go = (next: typeof step) => {
    setStep(next);
    setErrors({});
    setTrouble(null);
    changed(() => box.current?.querySelector<HTMLElement>("h2")?.focus());
  };
  const set = <K extends keyof CarrierText>(name: K) => (value: CarrierText[K]) => setText(now => ({ ...now, [name]: value }));
  const named = (one: Carrier) => carrierName(one, lang);

  async function run(what: "save" | "delete") {
    if (working.current) return;
    setTrouble(null);
    const found = readCarrier(text, company, row, lang);
    if (what === "save" && "errors" in found) return setErrors(found.errors);
    setErrors({});
    working.current = true;
    setBusy(what);
    const answer = what === "save" && "value" in found ? await saveCarrier(account, store, rows, row, key, found.value) : await deleteCarrier(account, store, rows, row!);
    if (answer.ok && !answer.row) return done(answer.rows, t(`حُذفت الشركة: ${named(row!)}`, `The company is deleted: ${named(row!)}`));
    if (answer.ok && row) return done(answer.rows, t(`حُفظت الشركة: ${named(answer.row!)}`, `The company is saved: ${named(answer.row!)}`));
    if (!answer.ok && answer.code === "missing" && answer.rows) return done(answer.rows, failureWords(answer, lang));
    working.current = false;
    setBusy(null);
    if (answer.rows) refresh(answer.rows);
    if (answer.ok) { setSaved(answer.row); return go("saved"); }
    const now = answer.rows?.find(({ id }) => id === row?.id);
    if (now && answer.code === "stale") { setRow(now); setText(carrierText(now, lang)); }
    setErrors(answer.fields);
    setTrouble(answer.code);
  }
  const another = () => {
    setKey(crypto.randomUUID());
    setText(carrierText(null, lang));
    setCompany(companyKeys.find(one => !taken(one))!);
    go("company");
  };

  const wrong = (field: string) => fieldWords(field, errors[field], lang), places = ["company", "details", "saved"] as const;
  const title = row ? t("تعديل الشركة: ", "Edit the company: ") + named(row) : t("إضافة شركة شحن", "Add a shipping company");
  const active = <SwitchRow title={t("شركة نشطة", "Active company")} text={t("يُحسب سعرها عند إتمام الطلب.", "Its price counts at checkout.")} on={text.active} change={set("active")} />;
  return <>
    <dialog ref={box} className={shared.window} aria-labelledby="company-title" onClose={close}>
      <WindowHead lang={lang} id="company-title" close={close}>{title}</WindowHead>
      {!row && <ol className={css.steps} aria-label={t("خطوات الإضافة", "Steps")}>{places.map((name, n) => (
        <li key={name} aria-current={name === step ? "step" : undefined} className={n < places.indexOf(step) ? css.past : undefined}>{n + 1}. {{ company: t("اختيار الشركة", "Company"), details: t("إدخال البيانات", "Details"), saved: t("تم الحفظ", "Saved") }[name]}</li>
      ))}</ol>}

      {step === "company" && <form noValidate onSubmit={event => { event.preventDefault(); go("details"); }}>
        <fieldset className={shared.group}>
          <legend>{t("اختر شركة الشحن", "Choose the shipping company")}</legend>
          <div className={css.companies}>
            {companyKeys.map(one => (
              <label className={shared.choice} key={one}>
                <input type="radio" name="company" checked={one === company} disabled={taken(one)} onChange={() => setCompany(one)} />
                <span>{companyName(one, lang)}{(taken(one) || one === "custom") && <small>{taken(one) ? t("أضفتها من قبل", "Added already") : t("ليست في القائمة", "Not in the list")}</small>}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={shared.windowEnd}>
          <button type="submit" className={`${start.button} ${start.main}`}>{t("التالي", "Next")}</button>
          <button type="button" className={`${start.button} ${start.edge}`} onClick={close}>{t("إلغاء", "Cancel")}</button>
        </div>
      </form>}

      {step === "details" && <form noValidate onSubmit={event => { event.preventDefault(); void run("save"); }}>
        <div className={shared.fields}>
          {company !== "custom" ? <>
            <UnitField id="account-number" label={t(`رقم حسابك في ${companyName(company, lang)}`, `Your account number at ${companyName(company, lang)}`)} mode="text" longest={60} ltr value={text.accountNumber} change={set("accountNumber")} error={wrong("accountNumber") ?? wrong("company")}
              note={t("لا تكتب كلمة مرور ولا مفتاح ربط.", "Do not write a password or a connection key.")} />
            <UnitField id="account-name" label={t("اسم الحساب (اختياري)", "Account name (optional)")} mode="text" longest={120} value={text.accountName} change={set("accountName")} />
          </> : <>
            <UnitField id="company-name" label={t("اسم شركة الشحن", "Name of the shipping company")} mode="text" longest={120} value={text.name} change={set("name")} error={wrong("nameAr")} />
            <div className={shared.two}>
              <UnitField id="company-phone" label={t("رقم التواصل (اختياري)", "Phone (optional)")} mode="tel" longest={25} ltr value={text.phone} change={set("phone")} error={wrong("phone")} />
              <UnitField id="company-email" label={t("البريد الإلكتروني (اختياري)", "Email (optional)")} mode="email" longest={254} ltr value={text.email} change={set("email")} error={wrong("email")} />
            </div>
            <fieldset className={shared.group + " " + css.priced}>
              <legend>{t("سعر التوصيل مع هذه الشركة", "Delivery price with this company")}</legend>
              {pricings.map(pricing => (
                <label className={shared.choice} key={pricing}>
                  <input type="radio" name="pricing" checked={text.pricing === pricing} onChange={() => { set("pricing")(pricing); set("amount")(""); setErrors({}); }} />
                  <span>{{ zone: t("حسب المنطقة", "By zone"), flat: t("سعر ثابت", "Flat price"), "free-from": t("شحن مجاني من مبلغ", "Free from an amount") }[pricing]}
                    <small>{{ zone: t("سعر كل منطقة كما كتبته في إعدادات الشحن", "The price of each zone from your shipping settings"), flat: t("السعر نفسه في كل المناطق", "The same price in every zone"), "free-from": t("سعر المنطقة، ومجاني للطلبات الأكبر", "The zone's price, and free for larger orders") }[pricing]}</small></span>
                </label>
              ))}
              {text.pricing !== "zone" && <UnitField id="company-amount" label={text.pricing === "flat" ? t("السعر الثابت", "Flat price") : t("مجاني للطلبات من", "Free for orders from")} unit={t("ر.س", "SAR")} value={text.amount} change={set("amount")} error={wrong("flatMinor") ?? wrong("freeFromMinor")} />}
            </fieldset>
            <div className={shared.field + " " + css.area}><label htmlFor="company-notes">{t("ملاحظات (اختياري)", "Notes (optional)")}</label>
              <textarea id="company-notes" maxLength={1000} value={text.notes} onChange={event => set("notes")(event.target.value)} /></div>
          </>}
          {active}
        </div>
        <Trouble lang={lang} code={trouble} page={page} />
        <div className={shared.windowEnd}>
          <button type="submit" className={`${start.button} ${start.main}`} aria-disabled={!!busy || undefined}>{busy === "save" ? t("جارٍ الحفظ…", "Saving…") : t("حفظ الشركة", "Save the company")}</button>
          <button type="button" className={`${start.button} ${start.edge}`} onClick={() => { if (row) close(); else if (!working.current) go("company"); }}>{row ? t("إلغاء", "Cancel") : t("السابق", "Back")}</button>
          {row && <button type="button" className={shared.delete} aria-haspopup="dialog" aria-disabled={!!busy || undefined} onClick={() => { if (!working.current) openQuestion(question.current!); }}>{busy === "delete" ? t("جارٍ الحذف…", "Deleting…") : t("حذف الشركة", "Delete the company")}</button>}
        </div>
      </form>}

      {step === "saved" && saved && <>
        <div className={css.done}>
          <span className={saved.status === "setup" ? css.round + " " + css.unsure : css.round} aria-hidden="true">{saved.status === "setup" ? <MenuIcon name="info" size={26} /> : <Check size={26} />}</span>
          <p>{saved.status === "setup" ? t("حُفظت البيانات، ولم نتمكن من فحص شكل الرقم. افتح الشركة من القائمة واحفظها مرة أخرى.", "The details are saved, but the form of the number was not checked. Open the company from the list and save it again.")
            : saved.company === "custom" ? t("أُضيفت الشركة إلى متجرك.", "The company is added to your store.")
              : t("حُفظت البيانات. فحصنا شكل الرقم فقط: لم نتصل بالشركة، ولم نتأكد من الحساب نفسه.", "The details are saved. We looked only at the form of the number: we did not contact the company, and did not check the account itself.")}</p>
        </div>
        <dl className={css.summary}>
          <div><dt>{t("الشركة", "Company")}</dt><dd><bdi>{named(saved)}</bdi></dd></div>
          {saved.accountNumber && <div><dt>{t("رقم حسابك", "Your account number")}</dt><dd><bdi dir="ltr">{saved.accountNumber}</bdi></dd></div>}
          {saved.phone && <div><dt>{t("رقم التواصل", "Phone")}</dt><dd><bdi dir="ltr">{saved.phone}</bdi></dd></div>}
          <div><dt>{t("سعر التوصيل", "Delivery price")}</dt><dd>{priceWords(saved, lang)}</dd></div>
          <div><dt>{t("الحالة", "State")}</dt><dd><span className={badge(saved.status)}>{statusWords(saved.status, lang)}</span></dd></div>
        </dl>
        <div className={shared.windowEnd}>
          <button type="button" className={`${start.button} ${start.main}`} onClick={close}>{t("العودة إلى الشركات", "Back to the companies")}</button>
          <button type="button" className={`${start.button} ${start.edge}`} onClick={another}>{t("إضافة شركة أخرى", "Add another company")}</button>
        </div>
      </>}
    </dialog>
    {row && <dialog ref={question} className={start.ask} aria-labelledby="delete-title" aria-describedby="delete-text">
      <h2 id="delete-title">{t(`حذف ${named(row)}؟`, `Delete ${named(row)}?`)}</h2>
      <p id="delete-text">{t("تُحذف بياناتها من متجرك. لا يتغيّر شيء لدى الشركة نفسها.", "Its details are deleted from your store. Nothing changes at the company itself.")}</p>
      <button type="button" className={`${start.button} ${shared.danger} ${start.wide}`} onClick={() => { question.current!.close(); void run("delete"); }}>{t("نعم، احذف الشركة", "Yes, delete the company")}</button>
      <button type="button" className={`${start.button} ${start.quiet} ${start.wide}`} data-safe onClick={() => question.current!.close()}>{t("لا، أبقها", "No, keep it")}</button>
    </dialog>}
  </>;
}
