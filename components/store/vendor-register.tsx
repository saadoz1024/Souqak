"use client";
// Registering a business: what somebody registers as (V002), and after the account the activity, the store and the address
// (V005 to V007). The same steps for every kind of business. The page around them is register-steps.tsx.
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { deleteDraft, type Document, type Failure } from "../../lib/vendor-documents";
import {
  accountPage, activities, addressErrors, buildings, chooseAgainPage, documentsPage, fieldWords, latinDigits, linkOf, pictureWords, readPictures, saveStep, saveWords, statusPage,
  stepNumber, stepPage, stepsInAll, storeErrors, triedAgain, uploadPicture, type Activity, type Address, type Kind, type OpenApplication, type Step, type Store, type Tried,
} from "../../lib/vendor-register";
import { CityField } from "./city-field";
import { Card, Forward, Links, Onward, Pair, Press, SelectField, StepPage, TextField, Trouble } from "./register-steps";
import css from "./vendor-register.module.css";

type Own = { lang: Locale; account: string; application: OpenApplication };
const say = (lang: Locale) => (ar: string, en: string) => lang === "ar" ? ar : en;

const lines = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const Icon = ({ children, size = 18 }: { children: ReactNode; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} {...lines}>{children}</svg>;

// ---------------------------------------------------------------- What to register as

type Choice = Kind | "customer";
/** In the order of the approved page. `as` stands after "Register" and "You are registering". */
const choices: { value: Choice; picture?: string; as: [string, string]; text: [string, string] }[] = [
  { value: "investor", picture: "investor", as: ["كمستثمر", "as an investor"], text: ["اكتشف فرصًا استثمارية في الأسواق.", "Discover investment opportunities in the markets."] },
  { value: "vendor", picture: "seller", as: ["كتاجر", "as a merchant"], text: ["بع منتجاتك عبر متجرك الخاص.", "Sell your products from a store of your own."] },
  { value: "customer", picture: "customer", as: ["كعميل", "as a customer"], text: ["تسوّق وتابع طلباتك.", "Shop and track your orders."] },
  { value: "supplier", as: ["كمورّد", "as a supplier"], text: ["وفّر المنتجات للتجار ووسّع توزيعك.", "Supply products to merchants and expand your distribution."] },
  { value: "factory", as: ["كمصنع", "as a factory"], text: ["اعرض منتجاتك للتجار بسهولة.", "Showcase your products to merchants."] },
];

/** What an open application says now, in words. */
const nowAs = (kind: Kind, t: ReturnType<typeof say>) => {
  const [ar, en] = choices.find(({ value }) => value === kind)!.as;
  return t(`أنت تسجّل ${ar}.`, `You are registering ${en}.`);
};

/** V002. Only what somebody can finish today is a choice: `kinds` names it. `own` is the kind of an open application: it is marked then,
 * because "Continue" under the merchant of the approved page would turn a supplier into one without a word. */
export function KindChoice({ lang, kinds, own }: { lang: Locale; kinds: readonly Kind[]; own?: Kind }) {
  const t = say(lang), shown = choices.filter(({ value }) => value === "customer" || kinds.includes(value));
  const [chosen, setChosen] = useState<Choice>(own ?? (kinds.includes("vendor") ? "vendor" : "customer"));
  const send = (event: FormEvent) => {
    event.preventDefault();
    // The same kind once more changes nothing: the first page leads to where they stopped.
    location.assign(chosen === "customer" ? "/register" : chosen === own ? "/vendor/register" : accountPage(chosen));
  };
  return (
    <StepPage lang={lang} steps={[1, stepsInAll]}>
      <form className={css.kinds} onSubmit={send}>
        <h1 id="kinds-title">{t("ابدأ رحلتك مع التجارة الإلكترونية", "Start your e-commerce journey")}</h1>
        <p className={css.lead}>{own ? nowAs(own, t) + " " + t("اختر نوعًا آخر لتغييره. ما أدخلته يبقى محفوظًا.", "Choose another kind to change it. What you entered stays saved.")
          : t("اختر نوع حسابك. كل ما تحتاجه متاح هنا في مكان واحد.", "Choose your kind of account. Everything you need is here in one place.")}</p>
        <div className={css.kindList} role="radiogroup" aria-labelledby="kinds-title">
          {shown.map(({ value, picture, as: [ar, en], text: [textAr, textEn] }) => (
            <label key={value} className={css.kind}>
              <input type="radio" name="kind" value={value} checked={chosen === value} onChange={() => setChosen(value)} />
              {picture && <img src={`/design/registration/${picture}.webp`} alt="" height="120" />}
              <span className={css.kindTitle}>{t(`سجّل ${ar}`, `Register ${en}`)}</span><span className={css.kindText}>{t(textAr, textEn)}</span>
            </label>
          ))}
        </div>
        <Press><Forward>{t("استمرار", "Continue")}</Forward></Press>
      </form>
    </StepPage>
  );
}

/** The way back to the choice, until the application is sent. */
const ChangeKind = ({ lang, kind }: { lang: Locale; kind: Kind }) => {
  const t = say(lang);
  return <Links><span>{nowAs(kind, t)}</span><a href={chooseAgainPage}>{t("تغيير نوع الحساب", "Change your kind of account")}</a></Links>;
};

// ---------------------------------------------------------------- Saving a step

/** What is typed stays in this tab until it is saved, so that "Back" and a reload lose nothing. */
function useTyped<Value extends object>(name: string, saved: Value) {
  const [value, setValue] = useState(saved);
  const latest = useRef(saved);
  const put = (next: Value) => { latest.current = next; setValue(next); };
  useEffect(() => {
    try {
      const kept = sessionStorage.getItem(name);
      if (kept) put({ ...latest.current, ...JSON.parse(kept) as Partial<Value> });
    } catch { /* Then only what the server has is shown. */ }
  }, [name]);
  return {
    value, latest,
    change: (part: Partial<Value>) => {
      put({ ...latest.current, ...part });
      try { sessionStorage.setItem(name, JSON.stringify(latest.current)); } catch { /* It stays on the page. */ }
    },
    saved: () => { try { sessionStorage.removeItem(name); } catch { /* Nothing was kept. */ } },
  };
}

function useSaving({ lang, account, application }: Own, step: Step, next: string) {
  const t = say(lang);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  useEffect(() => {
    // The browser may bring back an old copy of this page, with an old version of the application.
    const back = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  const show = (found: Record<string, string>) => {
    setErrors(found);
    const [first] = Object.keys(found);
    if (first) requestAnimationFrame(() => document.getElementById(first)?.focus());
  };
  return {
    t, busy,
    said: (field: string) => fieldWords(field, errors[field], t),
    correct: (field: string) => { if (errors[field]) setErrors(({ [field]: _, ...rest }) => rest); },
    trouble: failed && (
      <>
        {saveWords(failed, t)}
        {failed.code === "signed_out" && <> <a className={css.link} href={"/sign-in?next=" + encodeURIComponent(stepPage(step))}>{t("تسجيل الدخول", "Sign in")}</a></>}
        {["closed", "missing"].includes(failed.code) && <> <a className={css.link} href={statusPage(application.kind)}>{t("الصفحة الرئيسية", "Home")}</a></>}
        {["stale", "other_account"].includes(failed.code) && <> <a className={css.link} href="">{t("تحديث الصفحة", "Reload the page")}</a></>}
      </>
    ),
    /** `found` are the mistakes the page sees by itself. */
    save: async (value: unknown, found: Record<string, string>, done: () => void) => {
      if (running.current) return;
      setFailed(null);
      show(found);
      if (Object.keys(found).length) return;
      running.current = true;
      setBusy(true);
      const answer = await saveStep(account, application, step, value);
      if (answer.ok) { done(); location.assign(next); return; }
      running.current = false;
      setBusy(false);
      setFailed(answer);
      if (answer.code === "invalid") show(answer.fields);
    },
  };
}

/** Back and Next under a step. */
function Buttons({ lang, back, busy }: { lang: Locale; back: string; busy: boolean }) {
  const t = say(lang);
  return (
    <Pair>
      <Onward soft href={back}>{t("السابق", "Back")}</Onward>
      <Press busy={busy} className={css.next}>{busy ? t("جارٍ الحفظ…", "Saving…") : <Forward>{t("التالي", "Next")}</Forward>}</Press>
    </Pair>
  );
}

// ---------------------------------------------------------------- V005, the activity

const activityNames: Record<Activity, [string, string, ReactNode]> = {
  electronics: ["الإلكترونيات", "Electronics", <><rect x="3" y="7" width="18" height="14" rx="3" /><path d="m8 3 4 4 4-4M8 15l2.5-2.5 3 3L16 13" /></>],
  fashion: ["الأزياء والإكسسوارات", "Fashion & accessories", <path d="m8 3 1.5 5.5L5 20c4 1.5 10 1.5 14 0L14.5 8.5 16 3M9.5 8.5h5" />],
  home: ["المنزل والمعيشة", "Home & living", <path d="M3 11 12 4l9 7M5 10v10h14V10M9 20v-5h6v5" />],
  sports: ["الرياضة في الهواء الطلق", "Outdoor sports", <><circle cx="12" cy="12" r="9" /><path d="M12 12c0-4 2-7 4.5-8M12 12c3.5 2 7 2 9 0M12 12c-3.5 2-5 5-4.5 8M7 5c-1 4 1 6 5 7" /></>],
  beauty: ["الجمال والصحة", "Beauty & health", <><circle cx="15" cy="9" r="6" /><path d="m10.5 13.5-7 7" /></>],
  grocery: ["البقالة", "Groceries", <><path d="M8 2h6M9 2v4l-3 4v11h7M13 2v4l2 4" /><path d="M13 15h8c0 4-2 6-4 6s-4-2-4-6Z" /></>],
  supplies: ["المواد الغذائية", "Food supplies", <><path d="M8 2h6M9 2v4l-3 4v11h7M13 2v4l2 4" /><path d="M13 15h8c0 4-2 6-4 6s-4-2-4-6Z" /></>],
  toys: ["الألعاب ومستلزمات الأطفال", "Toys & baby", <><rect x="3" y="10" width="18" height="11" rx="2" /><path d="M6 10V6h4v4M14 10V6h4v4" /></>],
};

export function ActivityStep(own: Own) {
  const { lang, application } = own;
  const { t, busy, said, correct, trouble, save } = useSaving(own, "activities", stepPage("store"));
  const typed = useTyped(`souqak-register-${application.id}-activities`, { chosen: (application.steps.activities ?? []) as Activity[] });
  const [ended, setEnded] = useState(false);
  const { chosen } = typed.value, error = said("activities");
  return (
    <StepPage lang={lang} steps={[stepNumber.activities, stepsInAll]}>
      <Card size="wide" title={t("اختر نشاطك", "Choose your business activity")} lead={t("يساعدنا في مراجعة طلبك", "Your selection helps us review your application.")}
        onSubmit={() => save(activities.filter(one => chosen.includes(one)), chosen.length ? {} : { activities: "required" }, typed.saved)}>
        <div className={ended ? css.choicesBox + " " + css.ended : css.choicesBox}>
          <div className={css.choices} role="group" aria-label={t("الأنشطة", "Activity options")} aria-describedby={error && "activities-error"}
            onScroll={({ currentTarget: list }) => setEnded(list.scrollTop + list.clientHeight >= list.scrollHeight - 2)}
            // A row reached with the keyboard comes fully above the fade.
            onFocus={({ target }) => { if (target.matches(":focus-visible")) target.closest("label")?.scrollIntoView({ block: "nearest" }); }}>
            {activities.map((one, place) => {
              const [ar, en, shape] = activityNames[one];
              return (
                <label className={css.choice} key={one}>
                  <span className={css.choiceIcon}><Icon>{shape}</Icon></span><span className={css.choiceName}>{t(ar, en)}</span>
                  <input type="checkbox" id={place ? undefined : "activities"} name="activities" value={one} checked={chosen.includes(one)}
                    onChange={event => { typed.change({ chosen: event.target.checked ? [...chosen, one] : chosen.filter(other => other !== one) }); correct("activities"); }} />
                </label>
              );
            })}
          </div>
        </div>
        <div role="alert">{error && <p className={css.error} id="activities-error">{error}</p>}</div>
        <Trouble>{trouble}</Trouble>
        <Press busy={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : <Forward>{t("التالي", "Next")}</Forward>}</Press>
        {application.status === "draft" && <ChangeKind lang={lang} kind={application.kind} />}
      </Card>
    </StepPage>
  );
}

// ---------------------------------------------------------------- V006, the store

function TextArea({ id, label, value, onChange, error, placeholder, longest }: {
  id: string; label: string; value: string; onChange: (value: string) => void; error?: string; placeholder: string; longest: number;
}) {
  return (
    <div className={css.area}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} name={id} rows={4} maxLength={longest} placeholder={placeholder} value={value} className={error ? css.wrong : undefined}
        aria-invalid={error ? true : undefined} aria-describedby={error && `${id}-error`} onChange={event => onChange(event.target.value)} />
      {error && <p className={css.error} id={`${id}-error`}>{error}</p>}
    </div>
  );
}

type Shown = { name: string; loose?: Document };
/** The logo or the cover. A picture belongs to the application once the step is saved, so the step is told while one is on its way. */
function PictureField({ lang, account, id, label, picture, onChange, onSending, error }: {
  lang: Locale; account: string; id: "logoId" | "coverId"; label: string; picture: Shown | null; onChange: (file: Document | null) => void;
  onSending: (sending: boolean) => void; error?: string;
}) {
  const t = say(lang);
  const [state, setState] = useState<{ sending?: string; failed?: string }>({});
  const input = useRef<HTMLInputElement>(null), tried = useRef<Tried | null>(null);
  const choose = async (file: File | undefined) => {
    if (!file || state.sending) return;
    setState({ sending: file.name });
    onSending(true);
    tried.current = triedAgain(file, tried.current);
    const answer = await uploadPicture(account, file, tried.current.key);
    if (answer.ok) tried.current = null;
    setState(answer.ok ? {} : { failed: pictureWords(answer, t) });
    if (answer.ok) onChange(answer.value);
    onSending(false);
    if (input.current) input.current.value = "";
  };
  const wrong = state.failed ?? error;
  return (
    <div className={css.picture}>
      <label className={css.upload}>
        <input ref={input} id={id} type="file" accept="image/jpeg,image/png,image/gif" aria-describedby={`${id}-limit${wrong ? ` ${id}-error` : ""}`} aria-invalid={wrong ? true : undefined}
          onChange={event => choose(event.target.files?.[0])} />
        <Icon><path d="M13 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5M15.5 5.5h6m-3-3v6M5 19c3-5 7-7 14-5" /></Icon>
        <span className={css.uploadTitle}>{label}</span>
        <span className={css.uploadLimit} id={`${id}-limit`}>{t("JPG أو PNG أو GIF، حتى 3.1 ميجابايت", "JPG, PNG or GIF, up to 3.1 MB")}</span>
      </label>
      <div role="status">{state.sending ? <p className={css.chosen}>{t("جارٍ الرفع:", "Uploading:")} <bdi>{state.sending}</bdi></p>
        : picture && (
          <p className={css.chosen}><bdi>{picture.name}</bdi>
            <button type="button" aria-label={t(`إزالة ${label}`, `Remove the ${label.toLowerCase()}`)} onClick={() => { onChange(null); setState({}); }}>{t("إزالة", "Remove")}</button></p>
        )}</div>
      <div role="alert">{wrong && <p className={css.error} id={`${id}-error`}>{wrong}</p>}</div>
    </div>
  );
}

/** `site` is the host of this page: the store will stand there under /stores/. */
export function StoreStep({ site, ...own }: Own & { site: string }) {
  const { lang, account, application } = own, before = (application.steps.store ?? {}) as Partial<Store>;
  const { t, busy, said, correct, trouble, save } = useSaving(own, "store", stepPage("address"));
  const typed = useTyped<Store>(`souqak-register-${application.id}-store`, {
    name: before.name ?? "", link: before.link ?? "", description: before.description ?? "",
    ...(before.logoId && { logoId: before.logoId }), ...(before.coverId && { coverId: before.coverId }),
  });
  const store = typed.value;
  const [files, setFiles] = useState<Record<string, Shown>>({});
  /** The pictures on their way, and whether somebody pressed "Next" before they arrived. */
  const [onWay, setOnWay] = useState<string[]>([]), [early, setEarly] = useState(false);
  const uploads = application.uploadsOpen;
  useEffect(() => {
    if (!uploads) return;
    let here = true;
    void readPictures(account, application.id).then(answer => {
      if (here && answer.ok) setFiles(known => ({ ...Object.fromEntries(answer.value.map(file => [file.id, { name: file.name }])), ...known }));
    });
    return () => { here = false; };
  }, [account, application.id, uploads]);
  const set = (part: Partial<Store>) => { typed.change(part); for (const field of Object.keys(part)) correct(field); };
  const picked = (field: "logoId" | "coverId", file: Document | null) => {
    const old = typed.latest.current[field], loose = old && files[old]?.loose;
    // A picture that was never saved is of no use to anybody. What is saved goes when the step is saved without it.
    if (loose) void deleteDraft(account, loose);
    if (file) setFiles(known => ({ ...known, [file.id]: { name: file.name, loose: file } }));
    set({ [field]: file?.id });
  };
  const sending = (field: string, now: boolean) => {
    if (now && !onWay.length) setEarly(false);
    setOnWay(all => now ? [...all, field] : all.filter(one => one !== field));
  };
  const send = () => {
    // Saved now, the step would lose the picture without a word.
    if (onWay.length) return setEarly(true);
    const { logoId, coverId } = store;
    const value: Store = { name: store.name.trim(), link: linkOf(store.link), description: store.description.trim(),
      ...(uploads && logoId && { logoId }), ...(uploads && coverId && { coverId }) };
    return save(value, storeErrors(value), typed.saved);
  };
  const picture = (id: "logoId" | "coverId", label: string) => (
    <PictureField lang={lang} account={account} id={id} label={label} error={said(id)} onChange={file => picked(id, file)} onSending={now => sending(id, now)}
      picture={store[id] ? files[store[id]] ?? { name: t("صورة محفوظة", "Saved picture") } : null} />
  );
  return (
    <StepPage lang={lang} steps={[stepNumber.store, stepsInAll]}>
      <Card size="wide" title={t("إعداد المتجر", "Set up your store")} lead={t("أضف بيانات وهوية متجرك (خاضعة للموافقة)", "Add your store details and branding for review.")} onSubmit={send}>
        <TextField id="name" label={t("اسم المتجر", "Store name")} autoComplete="organization" maxLength={200} placeholder={t("اكتب اسم متجرك", "Enter your store name")}
          value={store.name} error={said("name")} onChange={name => set({ name })} />
        <TextField id="link" label={t("رابط المتجر", "Store URL")} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={t("رابط متجرك", "Your store link")} dir={store.link ? "ltr" : undefined}
          style={lang === "ar" ? { textAlign: "right" } : undefined}
          value={store.link} error={said("link")} onChange={link => set({ link: /[/:]/.test(link) ? linkOf(link) : link.toLowerCase().replace(/[\s_]/g, "-") })}
          // The isolates keep the address readable inside an Arabic sentence.
          note={`${t("سيظهر كرابط:", "It will appear as:")} \u2066${site}/stores/${linkOf(store.link) || t("اسم-المتجر", "your-store")}\u2069`} />
        {uploads ? (
          <div className={css.uploads}>
            {picture("logoId", t("شعار المتجر", "Store logo"))}{picture("coverId", t("صورة غلاف المتجر", "Store cover"))}
          </div>
        ) : <p className={css.later}>{t("رفع الشعار وصورة الغلاف غير متاح بعد. يمكنك المتابعة من دونهما.", "Uploading a logo and a cover is not available yet. You can go on without them.")}</p>}
        <TextArea id="description" label={t("وصف المتجر", "Store description")} longest={5000} placeholder={t("اكتب وصفًا مختصرًا", "Enter a short description")}
          value={store.description} error={said("description")} onChange={description => set({ description })} />
        <Trouble>{early && onWay.length ? t("انتظر حتى يكتمل رفع الصورة، ثم اضغط التالي.", "Wait until the picture is uploaded, then press Next.") : trouble}</Trouble>
        <Buttons lang={lang} back={stepPage("activities")} busy={busy} />
      </Card>
    </StepPage>
  );
}

// ---------------------------------------------------------------- V007, the address

const buildingNames: Record<typeof buildings[number], [string, string]> = { house: ["منزل", "House"], flat: ["شقة", "Apartment"], office: ["مكتب", "Office"] };

export function AddressStep(own: Own) {
  const { lang, application } = own, before = (application.steps.address ?? {}) as Partial<Address>;
  const { t, busy, said, correct, trouble, save } = useSaving(own, "address", documentsPage(application.kind));
  const typed = useTyped(`souqak-register-${application.id}-address`, {
    postalCode: before.postalCode ?? "", city: before.city ?? "", buildingType: (before.buildingType ?? "") as string,
    buildingNumber: before.buildingNumber ?? "", fullAddress: before.fullAddress ?? "",
  });
  const address = typed.value;
  const set = (part: Partial<typeof address>) => { typed.change(part); for (const field of Object.keys(part)) correct(field); };
  const send = () => {
    const { buildingNumber, ...rest } = address, number = buildingNumber.trim();
    const value = { country: "sa" as const, ...rest, postalCode: rest.postalCode.trim(), city: rest.city.trim(), fullAddress: rest.fullAddress.trim(), ...(number && { buildingNumber: number }) };
    return save(value, addressErrors(value), typed.saved);
  };
  return (
    <StepPage lang={lang} steps={[stepNumber.address, stepsInAll]}>
      <Card size="wide" title={t("حدد وجهة التسليم", "Set your delivery address")}
        lead={t("يساعدنا في التحقق وتحديد نطاق الخدمة", "This helps us verify your address and determine your service area.")} onSubmit={send}>
        <div className={css.stack}>
          <div className={css.fixed}><span>{t("الدولة/المنطقة", "Country or region")}</span><p>{t("المملكة العربية السعودية", "Saudi Arabia")}</p></div>
          <div className={css.row}>
            <TextField id="postalCode" label={t("الرمز البريدي", "Postal code")} inputMode="numeric" autoComplete="postal-code" placeholder={t("أدخل الرمز", "Enter the code")}
              value={address.postalCode} error={said("postalCode")} onChange={text => set({ postalCode: latinDigits(text).replace(/\D/g, "").slice(0, 5) })} />
            <CityField lang={lang} id="city" label={t("المدينة", "City")} value={address.city} error={said("city")} onChange={city => set({ city })} />
          </div>
          <SelectField id="buildingType" label={t("نوع المبنى", "Building type")} value={address.buildingType} error={said("buildingType")} onChange={buildingType => set({ buildingType })}>
            <option value="" disabled>{t("اختر نوع المبنى", "Choose the building type")}</option>
            {buildings.map(one => <option key={one} value={one}>{t(...buildingNames[one])}</option>)}
          </SelectField>
          <TextField id="buildingNumber" label={t("رقم المبنى", "Building number")} maxLength={20} placeholder={t("أدخل الرقم إذا كان موجودًا", "Enter the number if available")}
            value={address.buildingNumber} error={said("buildingNumber")} onChange={buildingNumber => set({ buildingNumber })} />
          <TextArea id="fullAddress" label={t("العنوان الكامل", "Full address")} longest={500} placeholder={t("أدخل عنوانك الكامل", "Enter your full address")}
            value={address.fullAddress} error={said("fullAddress")} onChange={fullAddress => set({ fullAddress })} />
        </div>
        <Trouble>{trouble}</Trouble>
        <Buttons lang={lang} back={stepPage("store")} busy={busy} />
      </Card>
    </StepPage>
  );
}

// ---------------------------------------------------------------- V009, and when a step cannot open

const signs = { check: <path d="m5 12 5 5 9-10" />, info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>, lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></> };
const Sign = ({ name }: { name: keyof typeof signs }) => <span className={css.sign}><Icon size={24}>{signs[name]}</Icon></span>;

export function RegisterSent({ lang }: { lang: Locale }) {
  const t = say(lang);
  return (
    <StepPage lang={lang}>
      <Card size="small" picture={<Sign name="check" />} title={t("تم إرسال طلبك", "Your request has been sent")}
        lead={t("جارٍ مراجعة طلبك. تظهر النتيجة في الصفحة الرئيسية للوحة متجرك.", "We are reviewing your request. The result appears on Home in your dashboard.")}>
        <Onward href="/vendor/start">{t("العودة إلى الرئيسية", "Back to Home")}</Onward>
      </Card>
    </StepPage>
  );
}

export function RegisterNotice({ lang, kind }: { lang: Locale; kind: "closed" | "failed" | "denied" }) {
  const t = say(lang);
  const [sign, title, text] = ({
    closed: ["info", t("التسجيل غير متاح هنا بعد", "Registering is not available here yet"), t("يمكنك التسوق في سوقك الآن.", "You can shop on Souqak now.")],
    failed: ["info", t("تعذّر فتح هذه الخطوة", "This step did not open"), t("ما حفظته ما زال موجودًا. حاول مرة أخرى.", "What you saved is still there. Try again.")],
    denied: ["lock", t("لا يسمح حسابك بهذه الخطوة", "Your account does not allow this step"), t("ادخل بحساب آخر أو تواصل معنا.", "Sign in with another account or contact us.")],
  } as const)[kind];
  return (
    <StepPage lang={lang}>
      <Card size="small" picture={<Sign name={sign} />} title={title} lead={text}>
        {kind === "failed" ? <Onward href="">{t("حاول مرة أخرى", "Try again")}</Onward> : <Onward soft href="/">{t("العودة إلى الصفحة الرئيسية", "Back to the home page")}</Onward>}
      </Card>
    </StepPage>
  );
}
