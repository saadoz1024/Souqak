"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { FieldErrors } from "../../lib/checkout";
import {
  askPhoneCode, confirmPhone, dropPhoto, hasChanges, monthOf, photoError, plainDigits, problemWords, productWords, profileChanges, profileDraft,
  profileFieldWords, putPhoto, readPhoto, readProfile, rebaseDraft, refused, saveProfile, type Doing, type PhotoBox, type ProfileDraft, type Refused,
} from "../../lib/my-account";
import { price } from "../../lib/price";
import type { Profile } from "../../lib/server/profile";
import { AccountFrame, goneBy, type AccountPage, type Gone } from "./account-frame";
import { changed } from "./question";
import css from "./profile-page.module.css";

type Note = { good: boolean; words: string } | null;

/** W045: the person's own account. */
export function ProfilePage({ profile: first, totals, places, sms, ...page }: AccountPage & {
  profile: Profile | null;
  /** Null when they could not be read. */
  totals: { paidMinor: number; productsBought: number } | null;
  /** The countries that the server takes, with their names in the language of the page. */
  places: { code: string; name: string }[];
  /** Whether a company that sends messages is connected. Without one no number can be confirmed. */
  sms: boolean;
}) {
  const { lang, owner } = page;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const working = useRef(false);
  // What the server has, and what is typed.
  const [seen, setSeen] = useState(first);
  const [draft, setDraft] = useState<ProfileDraft | null>(first && profileDraft(first));
  const [wrong, setWrong] = useState<FieldErrors>({});
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<Gone | null>(null);
  useEffect(() => { if (Object.keys(wrong).length) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [wrong]);

  const words = (told: Refused, doing: Doing) => ({ good: false, words: problemWords(told, doing, lang) });
  /** True when everything private has left the page. */
  function lost(told: Refused) {
    const why = goneBy(told.problem);
    // What was typed stays after "signed out", because the same person may come back: only the words say so.
    if (!why || why === "signed_out") return false;
    setSeen(null); setDraft(null); setGone(why);
    return true;
  }

  async function save() {
    if (working.current || !seen || !draft || owner === null) return;
    const checked = profileChanges(seen, draft);
    setNote(null);
    setWrong("errors" in checked ? checked.errors : {});
    if ("errors" in checked) return;
    const { changes } = checked;
    if (!Object.keys(changes).length) return setNote({ good: true, words: t("لا توجد تغييرات لحفظها.", "There is nothing new to save.") });
    working.current = true;
    setBusy(true);
    const told = await saveProfile(owner, seen.revision, changes);
    const saved = (now: Profile) => { setSeen(now); setDraft(profileDraft(now)); setNote({ good: true, words: t("حُفظت التغييرات.", "Your changes are saved.") }); };
    if (!refused(told)) saved(told.value);
    else if (!lost(told)) {
      const again = told.problem === "stale" || told.problem === "unconfirmed" ? await readProfile(owner) : null;
      if (again && !refused(again)) {
        // The answer was lost, but everything that was sent is there.
        if (told.problem === "unconfirmed" && hasChanges(again.value, changes)) saved(again.value);
        else { setSeen(again.value); setDraft(rebaseDraft(seen, draft, again.value)); setNote(words(told, "profile")); }
      } else { setWrong(told.fields ?? {}); setNote(words(told, "profile")); }
    }
    working.current = false;
    setBusy(false);
  }

  const set = (name: keyof ProfileDraft) => (event: { target: { value: string } }) => {
    const { value } = event.target;
    setNote(null);
    setDraft(now => now && { ...now, [name]: value });
  };
  const below = (name: string) => wrong[name] && <p className={css.wrong} id={id + name + "-wrong"}>{profileFieldWords(name, wrong[name], lang)}</p>;
  const marks = (name: string) => ({ "aria-invalid": !!wrong[name] || undefined, "aria-describedby": wrong[name] ? id + name + "-wrong" : undefined });
  const months = Array.from({ length: 12 }, (_, at) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, at)));

  return (
    <AccountFrame {...page} here="/account" current="account" gone={gone} title={t("حسابي", "My account")}
      intro={t("قم بتحرير أو إكمال معلومات حسابك، بما في ذلك أمان بياناتك.", "Edit or complete your account information, including your security details.")}>
      {!seen || !draft ? <Unread lang={lang} /> : (
        <div className={css.body}>
          <form ref={form} className={css.form} noValidate aria-label={t("معلومات الحساب", "Account information")} onSubmit={event => { event.preventDefault(); void save(); }}>
            <div className={css.field}>
              <label htmlFor={id + "name"}>{t("الاسم الكامل", "Full name")}</label>
              <input id={id + "name"} type="text" autoComplete="name" maxLength={200} value={draft.fullName} onChange={set("fullName")} {...marks("fullName")} />
              {below("fullName")}
            </div>
            <Phone lang={lang} owner={owner!} phone={seen.phone} sms={sms} lost={lost}
              saved={now => { setSeen(now); setDraft(typed => typed && rebaseDraft(seen, typed, now)); }} />
            <div className={css.field}>
              <label htmlFor={id + "country"}>{t("الدولة/المنطقة", "Country/region")}</label>
              <Pick><select id={id + "country"} autoComplete="country" value={draft.country} onChange={set("country")} {...marks("country")}>
                {!seen.country && <option value="">{t("اختر", "Choose")}</option>}
                {places.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
              </select></Pick>
              {below("country")}
            </div>
            <div className={css.field}>
              <label htmlFor={id + "language"}>{t("اللغة المفضلة", "Preferred language")}</label>
              <Pick><select id={id + "language"} value={draft.language} onChange={set("language")} {...marks("language")}>
                {!seen.language && <option value="">{t("اختر", "Choose")}</option>}
                <option value="ar">{t("العربية", "Arabic")}</option>
                <option value="en">{t("الإنجليزية", "English")}</option>
              </select></Pick>
              {below("language")}
            </div>
            <fieldset className={css.field}>
              <legend>{t("تاريخ الميلاد", "Date of birth")}</legend>
              <div className={css.date}>
                <input type="text" inputMode="numeric" autoComplete="bday-year" maxLength={4} placeholder={t("السنة", "Year")} aria-label={t("السنة", "Year")} value={draft.year} onChange={set("year")} {...marks("birthDate")} />
                <Pick><select autoComplete="bday-month" aria-label={t("الشهر", "Month")} value={draft.month} onChange={set("month")} {...marks("birthDate")}>
                  <option value="">{t("الشهر", "Month")}</option>
                  {months.map((name, at) => <option key={at} value={String(at + 1)}>{name}</option>)}
                </select></Pick>
                <input type="text" inputMode="numeric" autoComplete="bday-day" maxLength={2} placeholder={t("اليوم", "Day")} aria-label={t("اليوم", "Day")} value={draft.day} onChange={set("day")} {...marks("birthDate")} />
              </div>
              {below("birthDate")}
            </fieldset>
            <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
            <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}</div>
            <div className={css.actions}>
              <button type="button" className={css.quiet} aria-disabled={busy || undefined} onClick={() => { if (!busy) { setDraft(profileDraft(seen)); setWrong({}); setNote(null); } }}>{t("إعادة تعيين الكل", "Reset all")}</button>
              <button type="submit" className={css.save} aria-disabled={busy || undefined}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("حفظ التغييرات", "Save changes")}</button>
            </div>
          </form>
          <div className={css.side}>
            <section className={css.identity} aria-labelledby={id + "who"}>
              <PhotoTools lang={lang} owner={owner!} lost={lost} />
              <h2 id={id + "who"}>{seen.fullName ?? t("لم تكتب اسمك بعد", "No name yet")}</h2>
              {seen.email && <p className={css.line}><Icon name="mail" /><bdi dir="ltr">{seen.email}</bdi></p>}
              {seen.since && <p className={css.line}><Icon name="day" /><span>{t("منذ ", "Since ") + monthOf(seen.since, lang)}</span></p>}
              <dl className={css.stats}>
                <div><dt>{t("شراء المنتج", "Products bought")}</dt><dd>{totals ? productWords(totals.productsBought, lang) : t("غير معروف الآن", "Not known just now")}</dd></div>
                <div><dt>{t("إجمالي المدفوعات", "Total payments")}</dt><dd>{totals ? <bdi dir="ltr">{price(totals.paidMinor)}</bdi> : t("غير معروف الآن", "Not known just now")}</dd></div>
              </dl>
            </section>
            <section className={css.recovery} aria-labelledby={id + "forgot"}>
              <h2 id={id + "forgot"}>{t("نسيت كلمة المرور؟", "Forgot your password?")}</h2>
              <p>{t("لا تقلق، يمكنك إنشاء كلمة مرور جديدة لحسابك.", "Don't worry, you can create a new password for your account.")}</p>
              <a className={css.quiet} href="/recovery">{t("إعادة تعيين كلمة المرور", "Reset password")}</a>
            </section>
          </div>
        </div>
      )}
    </AccountFrame>
  );
}

/** Nothing could be read, so nothing is offered that would save over it. */
function Unread({ lang }: { lang: AccountPage["lang"] }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  return (
    <div className={css.unread} role="alert">
      <p>{t("تعذّر قراءة معلوماتك الآن. لم يتغيّر شيء.", "Your information could not be read just now. Nothing has changed.")}</p>
      <button type="button" className={css.quiet} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button>
    </div>
  );
}

type Part = { lang: AccountPage["lang"]; owner: string; /** Answers true when the page has nothing private any more. */ lost: (told: Refused) => boolean };

/** The number counts only after a code that came to it. */
function Phone({ lang, owner, lost, phone, sms, saved }: Part & { phone: string | null; sms: boolean; saved: (now: Profile) => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const id = useId();
  const [typed, setTyped] = useState("");
  const [code, setCode] = useState("");
  // The number that a code was sent to, and the key of that message.
  const [sent, setSent] = useState<{ key: string; phone: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [told, setTold] = useState<Refused | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const key = useRef("");
  const name = sent ? "code" : "phone", error = told?.fields?.[name];

  async function go() {
    if (working.current) return;
    working.current = true; setBusy(true); setTold(null);
    if (!sent) {
      // The same key after a lost answer, so that no second message goes out.
      key.current ||= crypto.randomUUID();
      const answer = await askPhoneCode(owner, key.current, plainDigits(typed));
      if (!refused(answer)) { setSent({ key: key.current, phone: answer.value }); setCode(""); changed(); }
      else if (!lost(answer)) { if (answer.problem !== "unconfirmed") key.current = ""; setTold(answer); }
    } else {
      const answer = await confirmPhone(owner, sent.key, plainDigits(code));
      if (!refused(answer)) { saved(answer.value); setOpen(false); setSent(null); setTyped(""); key.current = ""; changed(); }
      else if (!lost(answer)) {
        const now = answer.problem === "unconfirmed" ? await readProfile(owner) : null;
        if (now && !refused(now) && now.value.phone === sent.phone) { saved(now.value); setOpen(false); setSent(null); key.current = ""; } else setTold(answer);
      }
    }
    working.current = false; setBusy(false);
  }
  const stop = () => { setOpen(false); setSent(null); setTold(null); setTyped(""); key.current = ""; changed(); };

  return (
    <div className={css.field}>
      <span className={css.label} id={id + "label"}>{t("رقم الهاتف", "Phone number")}</span>
      <div className={css.number}>
        <span aria-labelledby={id + "label"}>{phone ? <bdi dir="ltr">{phone}</bdi> : t("لا يوجد رقم بعد", "No number yet")}</span>
        {sms && !open && <button type="button" className={css.link} onClick={() => { setOpen(true); changed(); }}>{phone ? t("تغيير الرقم", "Change") : t("إضافة رقم", "Add a number")}</button>}
      </div>
      {!sms && <p className={css.hint}>{t("إضافة الرقم أو تغييره يحتاج إلى رمز برسالة نصية، وخدمة الرسائل غير متصلة بعد.", "Adding or changing the number needs a code by text message, and the message service is not connected yet.")}</p>}
      {open && (
        // Not a form of its own: it stands inside the form of the page, so Enter is caught here.
        <div className={css.code} onKeyDown={event => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) { event.preventDefault(); void go(); } }}>
          <label htmlFor={id + name}>{sent ? <>{t("الرمز المرسل إلى ", "The code sent to ")}<bdi dir="ltr">{sent.phone}</bdi></> : t("رقم جوال سعودي", "Saudi mobile number")}</label>
          <input key={name} id={id + name} type={sent ? "text" : "tel"} inputMode={sent ? "numeric" : "tel"} autoComplete={sent ? "one-time-code" : "tel-national"} maxLength={sent ? 10 : 40} dir="ltr"
            autoFocus value={sent ? code : typed} onChange={event => { if (sent) setCode(event.target.value); else { setTyped(event.target.value); key.current = ""; } }}
            aria-invalid={!!error || undefined} aria-describedby={error ? id + "wrong" : undefined} />
          {error && <p className={css.wrong} id={id + "wrong"}>{profileFieldWords(name, error, lang)}</p>}
          <div role="alert">{told && !error && <p className={css.failed}>{problemWords(told, "phone", lang)}</p>}</div>
          <div className={css.row}>
            <button type="button" className={css.save} aria-disabled={busy || undefined} onClick={go}>{busy ? t("لحظة…", "One moment…") : sent ? t("تأكيد الرقم", "Confirm the number") : t("إرسال الرمز", "Send the code")}</button>
            <button type="button" className={css.quiet} onClick={stop}>{t("إلغاء", "Cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The picture of the person. While this Souqak keeps no files it says so. */
function PhotoTools({ lang, owner, lost }: Part) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [box, setBox] = useState<PhotoBox | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  async function look() {
    const now = await readPhoto(owner);
    if (!refused(now)) setBox(now.value); else if (!lost(now)) setWords(t("تعذّر قراءة الصورة الآن.", "The photo could not be read just now."));
  }
  useEffect(() => { void look(); }, [owner]);

  async function change(file: File | null) {
    if (working.current || !box) return;
    const why = file && photoError(file, box);
    if (why) return setWords(why === "type" ? t("اختر صورة من الأنواع المسموحة.", "Choose a picture of an allowed kind.") : why === "size"
      ? t(`الصورة أكبر من ${Math.floor(box.maxBytes / 1_048_576)} ميجابايت.`, `The picture is larger than ${Math.floor(box.maxBytes / 1_048_576)} MB.`) : t("هذا الملف فارغ.", "This file is empty."));
    if (!file && !box.photo) return;
    working.current = true; setBusy(true); setWords("");
    const told = file ? await putPhoto(owner, crypto.randomUUID(), file, box.photo) : await dropPhoto(owner, box.photo!);
    if (!refused(told) || !lost(told)) {
      await look();
      setWords(refused(told) ? problemWords(told, "photo", lang) : file ? t("وصلت الصورة. تظهر بعد فحصها.", "The photo has arrived. It appears once it is checked.") : t("أُزيلت الصورة.", "The photo is removed."));
    }
    working.current = false; setBusy(false);
  }
  const photo = box?.photo, ready = !!box?.open;
  return (
    <div className={css.photo}>
      <span className={css.ring} aria-hidden="true">
        <svg viewBox="0 0 112 112" width="112" height="112" fill="none"><circle cx="56" cy="56" r="55.5" stroke="currentColor" strokeDasharray="5 5" /></svg>
        <span className={css.avatar}>{photo?.scan === "clean" && <img src={"/api/files/" + encodeURIComponent(photo.id)} alt="" />}</span>
      </span>
      <div className={css.tools}>
        <input ref={input} type="file" hidden accept={box?.mediaTypes.join(",")} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void change(file); }} />
        <button type="button" className={css.change} disabled={!ready} aria-disabled={busy || undefined} onClick={() => { if (!busy) input.current?.click(); }}><Icon name="pen" /><span>{busy ? t("لحظة…", "One moment…") : t("تغيير الصورة", "Change photo")}</span></button>
        {ready && photo && <button type="button" className={css.link} aria-disabled={busy || undefined} onClick={() => change(null)}>{t("إزالة الصورة", "Remove photo")}</button>}
        {box && !box.open && <p className={css.hint}>{t("رفع الصور غير متاح بعد.", "Photos cannot be uploaded yet.")}</p>}
        {photo?.scan === "waiting" && <p className={css.hint}>{t("تُفحص الصورة الآن.", "The photo is being checked.")}</p>}
        {photo?.scan === "refused" && <p className={css.wrong}>{t("رُفضت الصورة عند الفحص. اختر صورة أخرى.", "The check refused this photo. Choose another one.")}</p>}
        <p className={css.hint} role="status">{words}</p>
      </div>
    </div>
  );
}

const Pick = ({ children }: { children: React.ReactNode }) => <span className={css.pick}>{children}<Icon name="down" /></span>;
/** The drawings of the approved page. */
const icons = {
  down: "m5 7.500 5 5 5-5", mail: "M5 4h10a2.500 2.500 0 0 1 2.500 2.500v7A2.500 2.500 0 0 1 15 16H5a2.500 2.500 0 0 1-2.500-2.500v-7A2.500 2.500 0 0 1 5 4zM5.500 8 9 10.500q1 .7 2 0L14.500 8",
  day: "M6.500 2.500v2.500M13.500 2.500v2.500M3 8h14M5.500 4h9A2.500 2.500 0 0 1 17 6.500v8a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 3 14.500v-8A2.500 2.500 0 0 1 5.500 4z",
  pen: "M2.800 16.800v-4.500L12.500 2.700a1.300 1.300 0 0 1 1.800 0l3 2.800a1.300 1.300 0 0 1 0 1.800L7.500 16.800zM11 4.300l4.700 4.500",
};
const Icon = ({ name }: { name: keyof typeof icons }) =>
  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
