"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  addAddress, bookWords, buildingTypes, draftOf, editAddress, fieldWords, readAddresses, regions, type BookProblem, type Draft, type FieldErrors,
} from "../../lib/checkout";
import { readShortAddress, shortAddressWords, whyNotShort, type ShortRule } from "../../lib/short-address";
import type { Address } from "../../lib/server/addresses";
import { changed, openForm } from "./question";
import { CityField } from "./city-field";
import css from "./address-form.module.css";

export type AddressFormProps = {
  lang: Locale;
  /** The account that the page was drawn for. Every call names it. */
  owner: string;
  /** The address of this page, for the way back after signing in. */
  here: string;
  /** Left out: a new address. */
  editing?: Address;
  /** The book is still empty. The first address is the default one, whatever the switch says. */
  first?: boolean;
  /** The words on the button. Left out: "Confirm and save". */
  button?: string;
  /** Whether the short National Address is needed: shortAddressRequired in lib/server/addresses.ts knows. Left out: it is optional. */
  shortAddress?: ShortRule;
  /** `book` is the whole address book now, `id` the address that was saved. */
  saved: (book: Address[], id: string) => void;
  /** The book was read again because it had changed elsewhere, or the form was closed while it was being saved. */
  refreshed?: (book: Address[]) => void;
  /** Another account is signed in now. Then nothing of this person stays on the page. */
  lost: () => void;
};

/** The form as it is typed. The short address stands beside it until draftOf knows it. */
type Typed = Draft & { shortAddress: string };
const typed = (address?: Address): Typed => ({ ...draftOf(address), shortAddress: (address as { shortAddress?: string | null } | undefined)?.shortAddress ?? "" });

/** One address of the person's own address book. On a page as it is, or in the dialog below. */
export function AddressForm({ lang, owner, here, editing, first = false, button, shortAddress: rule = "optional", saved, refreshed, lost }: AddressFormProps) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<Typed>(() => editing ? typed(editing) : { ...typed(), isDefault: first });
  // Null: it is a new one. After a change elsewhere it is the newest version.
  const [target, setTarget] = useState<Address | null>(editing ?? null);
  // One key for each opened form, so a double click or a repeated request adds one address.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [problem, setProblem] = useState<BookProblem | null>(null);
  const [wrong, setWrong] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const open = useRef(true);
  const id = useId();
  const locked = target ? target.isDefault : first;

  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  useEffect(() => { if (Object.keys(wrong).length) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [wrong]);

  async function save() {
    if (working.current) return;
    const { shortAddress: short, ...others } = draft, why = whyNotShort(short, rule);
    setProblem(null);
    setWrong(why ? { shortAddress: why } : {});
    if (why) return;
    working.current = true;
    setBusy(true);
    // Named only where there is one or was one. A server that does not know the field would refuse the whole address.
    const sent = (short.trim() || typed(target ?? undefined).shortAddress ? { ...others, shortAddress: readShortAddress(short) ?? "" } : others) as Draft;
    const answer = target ? await editAddress(owner, target, sent) : await addAddress(owner, key, sent);
    if ("addresses" in answer) {
      // Closed meanwhile: it is saved all the same.
      if (open.current) saved(answer.addresses, target?.id ?? key); else refreshed?.(answer.addresses);
      return;
    }
    // What was typed is this person's too. After "signed out" it stays, because the same person may come back.
    if (answer.problem === "other_account") return lost();
    if (answer.problem === "stale" || answer.problem === "used" || answer.problem === "missing") {
      const book = await readAddresses(owner);
      if ("addresses" in book) {
        refreshed?.(book.addresses);
        const now = book.addresses.find(item => item.id === (target?.id ?? key)) ?? null;
        setTarget(now);
        // The default cannot be given up here.
        if (now?.isDefault) setDraft(words => ({ ...words, isDefault: true }));
        if (!now) setKey(crypto.randomUUID());
      }
    }
    working.current = false;
    setBusy(false);
    setProblem(answer.problem);
    setWrong(answer.fields ?? {});
  }

  const set = (name: keyof Typed) => (event: { target: { value: string } }) => {
    const { value } = event.target;
    setDraft(now => ({ ...now, [name]: value }));
  };
  const field = (name: Exclude<keyof Typed, "isDefault">, label: string, control: (props: object) => React.ReactNode, wide = false) => (
    <div className={wide ? css.field + " " + css.wide : css.field}>
      <label htmlFor={id + name}>{label}</label>
      {control({ id: id + name, name, value: draft[name], onChange: set(name), "aria-invalid": !!wrong[name] || undefined, "aria-describedby": wrong[name] ? id + name + "-wrong" : undefined })}
      {wrong[name] && <p className={css.wrong} id={id + name + "-wrong"}>{name === "shortAddress" ? shortAddressWords(wrong[name], lang) : fieldWords(name, wrong[name], lang)}</p>}
    </div>
  );
  const line = (more: object) => (props: object) => <input type="text" {...props} {...more} />;
  const pick = (options: Record<string, readonly [string, string]>) => (props: object) => (
    <span className={css.pick}>
      <select {...props}>
        <option value="" disabled>{t("اختر", "Choose")}</option>
        {Object.entries(options).map(([value, words]) => <option key={value} value={value}>{t(...words)}</option>)}
      </select>
      <Icon name="down" />
    </span>
  );

  return (
    <form ref={form} className={css["address-form"]} noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className={css.fields}>
        {field("country", t("الدولة/المنطقة", "Country/region"), pick({ SA: ["السعودية", "Saudi Arabia"] }), true)}
        {field("firstName", t("الاسم الأول", "First name"), line({ autoComplete: "given-name", maxLength: 100 }))}
        {field("lastName", t("اسم العائلة", "Last name"), line({ autoComplete: "family-name", maxLength: 100 }))}
        <CityField lang={lang} id={id + "city"} label={t("المدينة", "City")} value={draft.city}
          onChange={city => setDraft(now => ({ ...now, city }))} error={wrong.city && fieldWords("city", wrong.city, lang)} />
        {field("region", t("المنطقة", "Region"), pick(regions))}
        {field("building", t("رقم المبنى (اختياري)", "Building number (optional)"), line({ maxLength: 40 }))}
        {field("buildingType", t("نوع المبنى", "Building type"), pick(buildingTypes))}
        {field("postalCode", t("الرمز البريدي", "Postal code"), line({ inputMode: "numeric", autoComplete: "postal-code", maxLength: 20 }))}
        {field("phone", t("رقم الهاتف", "Phone number"), props => (
          <span className={css.phone}><bdi className={css.prefix} dir="ltr">+966</bdi><input type="tel" autoComplete="tel-national" maxLength={40} placeholder={t("أدخل رقمك", "Enter your number")} {...props} /></span>
        ))}
        {field("shortAddress", rule === "required" ? t("العنوان الوطني المختصر", "Short National Address") : t("العنوان الوطني المختصر (اختياري)", "Short National Address (optional)"),
          line({ autoComplete: "off", autoCapitalize: "characters", spellCheck: false, maxLength: 40, placeholder: "ABCD1234" }), true)}
        {field("fullAddress", t("العنوان الكامل", "Full address"), props => <textarea autoComplete="street-address" maxLength={500} {...props} />, true)}
      </div>
      <div role="alert">{problem && <p className={css.failed}>{bookWords(problem, lang)}{problem === "signed_out" && <> <a href={"/sign-in?next=" + encodeURIComponent(here)}>{t("تسجيل الدخول", "Sign in")}</a></>}</p>}</div>
      <div className={css.foot}>
        <label className={css["switch-row"]}>
          <span className={css.switch}><input type="checkbox" role="switch" checked={draft.isDefault || locked} disabled={locked} aria-describedby={locked ? id + "locked" : undefined}
            onChange={event => { const { checked } = event.target; setDraft(now => ({ ...now, isDefault: checked })); }} /><span className={css.thumb} aria-hidden="true" /></span>
          <span>{t("تعيين كعنوان افتراضي", "Set as default address")}{locked && <small id={id + "locked"}>{target ? t("يبقى الافتراضي حتى تختار عنوانًا آخر.", "It stays the default until you choose another address.") : t("عنوانك الأول هو الافتراضي.", "Your first address is the default one.")}</small>}</span>
        </label>
        <button className={css.save} type="submit" aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : button ?? t("تأكيد وحفظ", "Confirm and save")}</button>
      </div>
    </form>
  );
}

/** W040: the same form over a page. Draw it only while it is open. */
export function AddressDialog({ title, close, ...form }: AddressFormProps & {
  /** Left out: a new shipping address, or the one that is edited. */
  title?: string;
  close: () => void;
}) {
  const t = (ar: string, en: string) => form.lang === "ar" ? ar : en;
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openForm(dialog.current!);
    return () => {
      // The second press on "Save" must not choose what lies below.
      changed();
      // The form leaves the page while it is open, so the browser does not give the place back by itself.
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  return (
    <dialog ref={dialog} className={css["address-dialog"]} aria-labelledby={id} onClose={close}>
      <div className={css.head}>
        <h2 id={id}>{title ?? (form.editing ? t("تعديل عنوان الشحن", "Edit the shipping address") : t("إضافة عنوان شحن جديد", "Add a new shipping address"))}</h2>
        <button type="button" className={css.close} aria-label={t("إغلاق", "Close")} onClick={close}><Icon name="close" /></button>
      </div>
      <AddressForm {...form} />
    </dialog>
  );
}

/** The drawings of the approved page. */
const icons = { down: "m6 9 6 6 6-6", close: "m5 5 14 14M19 5 5 19" };
const Icon = ({ name }: { name: keyof typeof icons }) =>
  <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
