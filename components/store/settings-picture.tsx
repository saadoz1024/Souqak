"use client";
// The logo or the cover of the store (V048): choose it, see how far it is, look at it, take it away.
// The file is sent as soon as it is chosen and kept beside the form. It becomes the store's own when the page is saved.
import { ImageOff, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { pictureAt, pictureFault, uploadPicture, whyHidden, type PictureName, type PictureRules } from "../../lib/settings";
import css from "./settings.module.css";

type Words = { ar: string; en: string };
const names: Record<PictureName, Record<"title" | "now" | "add" | "change" | "it", Words>> = {
  logoFileId: { title: { ar: "الشعار", en: "Logo" }, now: { ar: "شعار المتجر", en: "The store's logo" }, add: { ar: "رفع الشعار", en: "Upload logo" }, change: { ar: "تغيير الشعار", en: "Change logo" }, it: { ar: "الشعار", en: "logo" } },
  coverFileId: { title: { ar: "صورة الغلاف", en: "Cover image" }, now: { ar: "صورة غلاف المتجر", en: "The store's cover image" }, add: { ar: "رفع صورة الغلاف", en: "Upload cover image" }, change: { ar: "تغيير صورة الغلاف", en: "Change cover image" }, it: { ar: "صورة الغلاف", en: "cover image" } },
};
const kinds: Record<string, string> = { "image/jpeg": "JPG", "image/png": "PNG", "image/gif": "GIF" };
const megabytes = (bytes: number) => Math.round(bytes / 1024 ** 2 * 10) / 10 + "MB";
export const accepted = ({ mediaTypes, maxBytes }: PictureRules["limits"], lang: Locale) => {
  const list = mediaTypes.map(type => kinds[type] ?? type).join(lang === "ar" ? "، " : ", ");
  return lang === "ar" ? `الصيغ المقبولة: ${list} - الحد الأقصى ${megabytes(maxBytes)}` : `Accepted formats: ${list} - maximum ${megabytes(maxBytes)}`;
};

const unread: Words = { ar: "لا يمكن قراءة هذه الصورة. احفظها من جديد أو اختر صورة أخرى.", en: "This picture cannot be read. Save it again or choose another one." };
/** Why the file was not taken. What stood there before stays. */
const faults: Record<string, Words> = {
  wrong_type: { ar: "هذا النوع غير مقبول. اختر صورة JPG أو PNG أو GIF.", en: "This type is not accepted. Choose a JPG, PNG or GIF picture." },
  broken: unread, required: unread, incomplete: unread, too_many_pixels: unread,
  closed: { ar: "رفع الصور غير متاح بعد. يمكنك حفظ باقي التغييرات.", en: "Uploading pictures is not available yet. You can still save your other changes." },
  busy: { ar: "تُرفع ملفات كثيرة الآن. حاول بعد لحظات.", en: "Too many files are being uploaded right now. Try again in a moment." },
  too_many: { ar: "رفعت ملفات كثيرة لم تُحفظ، وتُحذف بعد 7 أيام. حاول لاحقاً.", en: "You uploaded many files that were not saved. They are deleted after 7 days. Try again later." },
  denied: { ar: "ليست لديك صلاحية لرفع صور المتجر.", en: "You do not have the right to upload the store's pictures." },
  signed_out: { ar: "انتهت جلستك. سجّل الدخول في تبويب آخر ثم حاول مرة أخرى.", en: "Your session ended. Sign in in another tab, then try again." },
  other_account: { ar: "سُجّل الدخول الآن بحساب آخر في هذا المتصفح، فلم تُرفع الصورة.", en: "Another account is signed in on this browser now, so the picture was not uploaded." },
};
const unfinished: Words = { ar: "لم يكتمل الرفع. حاول مرة أخرى.", en: "The upload did not finish. Try again." };
/** Why a stored picture is not shown here. */
const hiddenBecause: Record<Awaited<ReturnType<typeof whyHidden>>, Words> = {
  waiting: { ar: "هذه الصورة قيد الفحص. يراها العملاء بعد اكتمال الفحص.", en: "This picture is being checked. Customers can see it once the check is done." },
  refused: { ar: "رُفضت هذه الصورة في فحص الفيروسات. اختر صورة أخرى.", en: "The virus check refused this picture. Choose another one." },
  missing: { ar: "لم تعد هذه الصورة موجودة. اختر صورة أخرى.", en: "This picture no longer exists. Choose another one." },
  failed: { ar: "تعذّر عرض الصورة الآن.", en: "The picture cannot be shown just now." },
};

export function StorePicture({ name, lang, account, store, value, was, rules, error, off, change, sending }: {
  name: PictureName; lang: Locale; account: string; store: string;
  /** The picture in the form, and the one that is stored. Empty: none. */
  value: string; was: string; rules: PictureRules; error?: string; off: boolean;
  change: (id: string) => void; /** One upload more or less is running: the form waits for it. */ sending: (step: 1 | -1) => void;
}) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, own = names[name], id = "store-" + name;
  const [percent, setPercent] = useState<number | null>(null), [trouble, setTrouble] = useState<{ code: string; again?: { file: File; key: string } } | null>(null);
  /** The browser still has the file that was chosen here. The server shows it only after its check. */
  const [chosen, setChosen] = useState<{ id: string; url: string; waits: boolean } | null>(null);
  const [hidden, setHidden] = useState<{ id: string; why: keyof typeof hiddenBecause | "" } | null>(null);
  const box = useRef<HTMLInputElement>(null), image = useRef<HTMLImageElement>(null);
  useEffect(() => () => { if (chosen) URL.revokeObjectURL(chosen.url); }, [chosen]);

  async function ask() {
    setHidden({ id: value, why: "" });
    setHidden({ id: value, why: await whyHidden(account, store, value) });
  }
  // A picture that broke before this page was awake told nobody.
  useEffect(() => { if (image.current?.complete && !image.current.naturalWidth) void ask(); }, []);

  async function send(file: File, key: string = crypto.randomUUID()) {
    const fault = pictureFault(file, rules.limits);
    if (fault) return setTrouble({ code: fault });
    setTrouble(null);
    setPercent(0);
    sending(1);
    const answer = await uploadPicture(account, store, file, key, setPercent);
    setPercent(null);
    sending(-1);
    // The box was switched off meanwhile. Whoever still waits at it with the keyboard gets the place back.
    setTimeout(() => { if (document.activeElement === document.body) box.current?.focus(); });
    // The same file again, with the same key, unless the file itself is what was wrong.
    if (!answer.ok) return setTrouble(answer.fields.file ? { code: answer.fields.file } : { code: answer.code, again: { file, key } });
    setChosen({ id: answer.value.id, url: URL.createObjectURL(file), waits: answer.value.scan === "waiting" });
    change(answer.value.id);
  }
  function takeAway() {
    setTrouble(null);
    change(was && value !== was ? was : "");
    // Without a stored picture this button goes away, and the keyboard would lose its place.
    if (!was) box.current?.focus();
  }

  const here = chosen?.id === value ? chosen : null, reason = !here && hidden?.id === value ? hidden : null;
  const shut = off || !rules.open || percent !== null;
  const hint = percent === null && value && (here ? value !== was ? t("رُفعت الصورة. احفظ التغييرات لتبقى.", "The picture is uploaded. Save the changes to keep it.") : here.waits && hiddenBecause.waiting[lang] : reason?.why && hiddenBecause[reason.why][lang]);
  const wrong = trouble ? (faults[trouble.code] ?? (trouble.code === "too_large" ? { ar: `الصورة أكبر من ${megabytes(rules.limits.maxBytes)}. اختر صورة أصغر.`, en: `The picture is larger than ${megabytes(rules.limits.maxBytes)}. Choose a smaller one.` } : unfinished))[lang] : error;
  return (
    <div role="group" aria-labelledby={id + "-title"} className={css.picture}>
      <h3 id={id + "-title"}>{own.title[lang]}</h3>
      <div className={css.preview}>
        {!value ? <span className={css.hint}>{t("لا توجد صورة", "No picture")}</span>
          : reason ? <ImageOff size={24} strokeWidth={1.5} aria-hidden="true" />
            : <img ref={image} key={value} src={here?.url ?? pictureAt(store, value)} alt={own.now[lang]} onError={() => { if (!here) void ask(); }} />}
      </div>
      {percent !== null && <div className={css.progress}><span role="progressbar" aria-label={t("رفع ", "Uploading the ") + own.it[lang]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ inlineSize: percent + "%" }} /></span><bdi dir="ltr">{percent}%</bdi></div>}
      {wrong && <p className={css.error} id={id + "-error"} role="alert">{wrong}{trouble?.again && !shut && <> <button type="button" onClick={() => void send(trouble.again!.file, trouble.again!.key)}>{t("حاول مرة أخرى", "Try again")}</button></>}</p>}
      <p className={css.hint} id={id + "-hint"} role="status">{hint}</p>
      <div className={css.pictureButtons}>
        <label className={css.button + " " + css.edge} data-off={shut || undefined}>
          <input ref={box} id={id} type="file" className="spoken" accept={rules.limits.mediaTypes.join(",")} disabled={shut} aria-invalid={wrong ? true : undefined} aria-describedby={[wrong && id + "-error", id + "-hint", "pictures-hint"].filter(Boolean).join(" ")}
            onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void send(file); }} />
          <Upload size={18} strokeWidth={1.5} aria-hidden="true" />{(value ? own.change : own.add)[lang]}
        </label>
        {(value || was) && !off && percent === null && <button type="button" className={css.button} onClick={takeAway}>{was && value !== was ? <>{t("تراجع", "Undo")}<span className="spoken"> {t("عن تغيير ", "change of ") + own.it[lang]}</span></> : <>{t("إزالة", "Remove")}<span className="spoken"> {own.it[lang]}</span></>}</button>}
      </div>
    </div>
  );
}
