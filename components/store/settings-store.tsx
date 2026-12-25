"use client";
// The store's name, link, description, address, logo and cover (V048). Saving changes the vendor's own version; customers see it after publishing.
import { Copy, Image as ImageIcon, MapPin, Store } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { checkStore, fieldsOf, hiddenText, pictureRules, pictures, publishStore, readPictureRules, saveStore, storeFormOf, waiting, type Codes, type StoreForm, type StoreStored } from "../../lib/settings";
import { openQuestion } from "./question";
import { about, Card, Field, goTo, Head, Refused, SaveBar, useSaving } from "./settings";
import { accepted, StorePicture } from "./settings-picture";
import css from "./settings.module.css";

type Words = { ar: string; en: string };
const unkept: Record<string, Words> = { invalid: { ar: "لم تُحفظ هذه الصورة، لأنها لم تعد موجودة أو رُفضت في الفحص. اختر صورة أخرى.", en: "This picture was not kept: it no longer exists or the check refused it. Choose another one." } };
const wrong: Partial<Record<keyof StoreForm, Record<string, Words>>> = {
  name: { required: { ar: "اكتب اسم المتجر.", en: "Enter the store's name." }, long: { ar: "الحد الأقصى 80 حرفاً.", en: "At most 80 characters." } },
  handle: { required: { ar: "اكتب رابط المتجر.", en: "Enter the store's link." }, taken: { ar: "هذا الرابط مستخدم أو محجوز. اختر رابطاً آخر.", en: "This link is in use or reserved. Choose another one." },
    invalid: { ar: "من 3 إلى 40 خانة: حروف إنجليزية صغيرة وأرقام، وبينها شرطة واحدة.", en: "3 to 40 characters: small English letters and digits, with single dashes between them." } },
  description: { long: { ar: "الحد الأقصى 1000 حرف.", en: "At most 1000 characters." } },
  city: { required: { ar: "اكتب المدينة.", en: "Enter the city." }, long: { ar: "الحد الأقصى 100 حرف.", en: "At most 100 characters." } },
  address: { required: { ar: "اكتب العنوان الكامل.", en: "Enter the full address." }, long: { ar: "الحد الأقصى 500 حرف.", en: "At most 500 characters." } },
  postalCode: { long: { ar: "الحد الأقصى 20 خانة.", en: "At most 20 characters." } },
  logoFileId: unkept, coverFileId: unkept,
};
const other: Words = { ar: "صحّح هذا الحقل.", en: "Correct this field." };
/** The Gulf countries. A store that already has another one keeps it in the list. */
const countries = ["SA", "AE", "KW", "BH", "QA", "OM"];
const order = ["name", "handle", "description", "country", "city", "postalCode", "address", ...pictures] as const;

export function StoreSettings({ lang, account, store, first, may }: {
  lang: Locale; account: string; store: string; first: StoreStored; may: { page: boolean; /** Without it the address is not on the page. */ seePlace: boolean; place: boolean; publish: boolean };
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [stored, setStored] = useState(first), [form, setForm] = useState(() => storeFormOf(first, lang)), [errors, setErrors] = useState<Codes<StoreForm>>({});
  const [copied, setCopied] = useState<"" | "yes" | "no">(""), key = useRef(""), dialog = useRef<HTMLDialogElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(storeFormOf(stored, lang)), saving = useSaving(dirty), publishing = useSaving(false);
  const error = (name: keyof StoreForm) => errors[name] && (wrong[name]?.[errors[name]!] ?? other)[lang];
  const [rules, setRules] = useState(pictureRules), [sending, setSending] = useState(0);
  useEffect(() => { if (may.page) void readPictureRules(account, store).then(answer => { if (answer.ok) setRules(answer.value); }); }, []);
  // Always from the newest form: a picture may arrive while somebody is typing.
  const put = (change: Partial<StoreForm>) => {
    setForm(now => ({ ...now, ...change }));
    setErrors(now => Object.fromEntries(Object.entries(now).filter(([name]) => !(name in change))));
  };
  const show = (found: Codes<StoreForm>) => {
    setErrors(found);
    const box = order.find(name => found[name]);
    if (box) goTo("store-" + box);
  };
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy || publishing.busy) return;
    if (sending) return saving.say("uploading");
    const found = checkStore(form, stored);
    if (Object.keys(found).length) { saving.say("invalid"); return show(found); }
    key.current ||= crypto.randomUUID();
    let fields: Codes<StoreForm> = {};
    const answer = await saving.run(async () => {
      const saved = await saveStore({ account, store, page: lang, key: key.current, may }, form, stored);
      // The page may be saved although the address was refused. So this comes first, whatever the answer is.
      setStored(saved.stored);
      fields = saved.fields;
      return saved.refusal ? { ok: false as const, code: saved.refusal, fields: saved.fields } : { ok: true as const, value: saved.stored };
    });
    // What was typed while this was being saved stays as it is.
    if (answer?.ok) { setForm(now => now === form ? storeFormOf(answer.value, lang) : now); setErrors({}); } else if (answer) show(fields);
  }
  async function publish() {
    dialog.current?.close();
    if (saving.busy) return;
    const answer = await publishing.run(() => publishStore({ account, store }, stored.page));
    if (answer?.ok) setStored({ ...stored, page: answer.value }); else if (answer) show(fieldsOf(answer.fields));
  }
  const ahead = waiting(stored.page), address = stored.page.live?.page.profile?.handle, names = new Intl.DisplayNames([lang], { type: "region" });
  const hidden = hiddenText(stored.page.page?.profile?.name, lang);
  const copy = () => navigator.clipboard.writeText(location.origin + "/stores/" + address).then(() => setCopied("yes"), () => setCopied("no"));
  return (
    <div className={css.page}>
      <Head title={t("إعدادات المتجر", "Store settings")} sub={t("إدارة بيانات متجرك وخياراته", "Manage your store details and options")} />
      {ahead && !dirty && (
        <div className={css.note}>
          <p>{stored.page.live ? t("حفظت تغييرات لا يراها العملاء بعد. يرونها عندما تنشرها.", "You saved changes that customers do not see yet. They see them once you publish.") : t("لم تُنشر صفحة متجرك بعد، فلا يراها العملاء.", "Your store's page is not published yet, so customers do not see it.")}</p>
          {may.publish && <button type="button" className={css.button + " " + css.edge + " " + css.small} style={{ marginBlockStart: 12 }} aria-disabled={publishing.busy || undefined}
            onClick={() => { if (!publishing.busy && !saving.busy) openQuestion(dialog.current!); }}>{publishing.busy ? t("جارٍ النشر…", "Publishing…") : t("نشر التغييرات", "Publish the changes")}</button>}
        </div>
      )}
      <p role="status" className={css.said}>{publishing.done && !ahead && t("نُشرت التغييرات ويراها العملاء الآن.", "The changes are published and customers see them now.")}</p>
      <Refused lang={lang} code={publishing.trouble} own={{ invalid: { ar: "لم تُنشر الصفحة. صحّح الحقول المعلّمة واحفظ، ثم انشر.", en: "The page was not published. Correct the marked fields and save, then publish." } }} />
      <form onSubmit={save} noValidate>
        <fieldset disabled={!may.page && !may.place} style={{ margin: 0, padding: 0, border: 0 }}>
          <div className={css.grid}>
            <Card id="basics" all icon={Store} title={t("معلومات المتجر الأساسية", "Basic store information")} sub={t("أدخل المعلومات الأساسية لمتجرك", "Enter your store's basic information")}>
              <div className={css.fields}>
                <Field id="store-name" label={t("اسم المتجر", "Store name")} error={error("name")} hint={hidden && <>{lang === "ar" ? "يبقى الاسم بالإنجليزية: " : "The Arabic name stays: "}<bdi>{hidden}</bdi></>}>
                  <input {...about("store-name", error("name"), !!hidden)} dir="auto" autoComplete="organization" maxLength={80} disabled={!may.page} value={form.name} onChange={event => put({ name: event.target.value })} />
                </Field>
                <Field id="store-handle" label={t("رابط المتجر", "Store link")} error={error("handle")} hint={address ? <>{t("الرابط المنشور: ", "Published link: ")}<bdi dir="ltr">/stores/{address}</bdi></> : t("حروف إنجليزية صغيرة وأرقام وشرطة", "Small English letters, digits and dashes")}>
                  <input {...about("store-handle", error("handle"), true)} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} disabled={!may.page} value={form.handle} onChange={event => put({ handle: event.target.value.toLowerCase() })} />
                  {address && <button type="button" className={css.button + " " + css.small} style={{ marginInlineEnd: 3 }} onClick={() => void copy()}><Copy size={18} strokeWidth={1.5} aria-hidden="true" /><span className="spoken">{t("نسخ الرابط المنشور", "Copy the published link")}</span></button>}
                </Field>
                <p role="status" className={copied ? css.hint + " " + css.all : "spoken"}>{copied === "yes" ? t("نُسخ الرابط.", "The link was copied.") : copied === "no" && t("لم يسمح المتصفح بالنسخ. انسخ الرابط يدوياً.", "The browser did not allow copying. Copy the link by hand.")}</p>
                <Field id="store-description" wide label={t("وصف المتجر", "Store description")} error={error("description")}>
                  <textarea {...about("store-description", error("description"))} dir="auto" maxLength={1000} placeholder={t("اكتب وصفاً واضحاً ...", "Write a clear description ...")} disabled={!may.page} value={form.description} onChange={event => put({ description: event.target.value })} />
                </Field>
              </div>
            </Card>
            {may.seePlace && <Card id="address" all icon={MapPin} title={t("عنوان المتجر", "Store address")} sub={t("أدخل عنوان متجرك الرئيسي", "Enter your store's main address")}>
              <div className={css.fields}>
                <Field id="store-country" label={t("الدولة", "Country")} error={error("country")}>
                  <select {...about("store-country", error("country"))} disabled={!may.place} value={form.country} onChange={event => put({ country: event.target.value })}>
                    {[...new Set([...countries, form.country])].map(code => <option key={code} value={code}>{names.of(code)}</option>)}
                  </select>
                </Field>
                <Field id="store-city" label={t("المدينة", "City")} error={error("city")}>
                  <input {...about("store-city", error("city"))} dir="auto" autoComplete="address-level2" maxLength={100} disabled={!may.place} value={form.city} onChange={event => put({ city: event.target.value })} />
                </Field>
                <Field id="store-postalCode" label={t("الرمز البريدي", "Postal code")} error={error("postalCode")}>
                  <input {...about("store-postalCode", error("postalCode"))} dir="ltr" inputMode="numeric" autoComplete="postal-code" maxLength={20} disabled={!may.place} value={form.postalCode} onChange={event => put({ postalCode: event.target.value })} />
                </Field>
                <Field id="store-address" wide label={t("العنوان الكامل", "Full address")} error={error("address")}>
                  <textarea {...about("store-address", error("address"))} dir="auto" autoComplete="street-address" maxLength={500} disabled={!may.place} value={form.address} onChange={event => put({ address: event.target.value })} />
                </Field>
              </div>
            </Card>}
            <Card id="identity" all icon={ImageIcon} title={t("هوية المتجر", "Store identity")} sub={t("ارفع شعار متجرك وصورة غلافه", "Upload a logo and cover image for your store")}>
              <div className={css.pictures}>
                {pictures.map(name => <StorePicture key={name} name={name} lang={lang} account={account} store={store} value={form[name]} was={storeFormOf(stored, lang)[name]} rules={rules} error={error(name)}
                  off={!may.page || saving.busy} change={id => put({ [name]: id })} sending={step => setSending(now => now + step)} />)}
              </div>
              <p className={css.hint} id="pictures-hint" style={{ marginBlockStart: 16 }}>{rules.open ? accepted(rules.limits, lang) : t("رفع الصور غير متاح بعد. باقي الإعدادات تعمل كالمعتاد.", "Uploading pictures is not available yet. Everything else on this page works as usual.")}</p>
            </Card>
          </div>
        </fieldset>
        {may.page || may.place ? <SaveBar lang={lang} saving={saving} /> : <p className={css.hint} style={{ marginBlockStart: 16 }}>{t("يمكنك القراءة فقط. اطلب صلاحية التعديل من مالك المتجر.", "You can only read this. Ask the store's owner for the right to change it.")}</p>}
        <Refused lang={lang} code={saving.trouble === "uploading" && !sending ? "" : saving.trouble} own={{ uploading: { ar: "انتظر حتى يكتمل رفع الصورة، ثم احفظ.", en: "Wait until the picture is uploaded, then save." } }} />
      </form>
      <dialog ref={dialog} className={css.ask} aria-labelledby="publish-title" aria-describedby="publish-text">
        <h2 id="publish-title">{t("تنشر التغييرات الآن؟", "Publish the changes now?")}</h2>
        <p id="publish-text">{ahead === "website" ? t("يراها العملاء فوراً. وينشر هذا أيضاً تعديلات موقعك التي لم تنشرها بعد.", "Customers see them at once. This also publishes the changes to your website that you have not published yet.") : t("يرى العملاء البيانات الجديدة فوراً.", "Customers see the new details at once.")}</p>
        <button type="button" className={css.button + " " + css.main} onClick={() => void publish()}>{t("نعم، انشر", "Yes, publish")}</button>
        <button type="button" className={css.button} data-safe onClick={() => dialog.current?.close()}>{t("ليس الآن", "Not now")}</button>
      </dialog>
    </div>
  );
}
