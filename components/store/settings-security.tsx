"use client";
// The security of a person's own account (V044): password, two-step sign-in, sessions and what happened lately.
import { Bell, CircleCheck, Copy, KeyRound, Lightbulb, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { useId, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { changeSecurity, readSecurity, type Security, type SecurityDone, type SecurityStep } from "../../lib/settings";
import { about, Card, day, Field, goTo, Head, Refused, useSaving } from "./settings";
import css from "./settings-security.module.css";
import shared from "./settings.module.css";

type Words = { ar: string; en: string };
type Name = "password" | "newPassword" | "code";
const boxes: Record<Name, Words & { kind: string; complete: string }> = {
  password: { ar: "كلمة المرور الحالية", en: "Current password", kind: "password", complete: "current-password" },
  newPassword: { ar: "كلمة المرور الجديدة", en: "New password", kind: "password", complete: "new-password" },
  code: { ar: "الرمز", en: "Code", kind: "text", complete: "one-time-code" },
};
const events: Record<string, Words> = {
  signed_in: { ar: "تسجيل دخول", en: "Signed in" }, tries_blocked: { ar: "محاولات كثيرة أُوقفت", en: "Too many tries were stopped" }, password_changed: { ar: "تغيير كلمة المرور", en: "Password changed" },
  password_reset: { ar: "استعادة كلمة المرور", en: "Password reset" }, password_confirmed: { ar: "تأكيد كلمة المرور", en: "Password confirmed" }, email_changed: { ar: "تغيير البريد الإلكتروني", en: "Email changed" },
  two_step_on: { ar: "تفعيل التحقق بخطوتين", en: "Two-step sign-in turned on" }, two_step_off: { ar: "إيقاف التحقق بخطوتين", en: "Two-step sign-in turned off" }, recovery_code_used: { ar: "استخدام رمز استعادة", en: "Recovery code used" },
  recovery_codes_renewed: { ar: "رموز استعادة جديدة", en: "New recovery codes" }, sessions_ended: { ar: "إنهاء جلسات", en: "Sessions ended" },
};
const makers: Record<string, string> = { edge: "Edge", opera: "Opera", samsung: "Samsung Internet", firefox: "Firefox", chrome: "Chrome", safari: "Safari", ios: "iOS", android: "Android", windows: "Windows", chromeos: "ChromeOS", mac: "macOS", linux: "Linux" };
const deviceName = (lang: Locale, device: string | null) => {
  const [browser, system] = (device ?? "").split("/").map(part => makers[part]);
  return browser && system ? browser + (lang === "ar" ? " على " : " on ") + system : browser ?? system ?? (lang === "ar" ? "جهاز غير معروف" : "Unknown device");
};
const time = (lang: Locale, at: string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(new Date(at));

type Person = { lang: Locale; account: string; least: number; now: Security };
/** One change that needs the password or a code. What was typed is forgotten as soon as it worked. */
function Ask({ lang, account, least, now, step, names, button, hint, danger, done }: Person & { step: SecurityStep; names: Name[]; button: string; hint?: string; danger?: boolean; done: (value: SecurityDone) => void }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en, id = useId();
  const [typed, setTyped] = useState<Partial<Record<Name, string>>>({}), [errors, setErrors] = useState<Record<string, string>>({});
  const saving = useSaving(Object.values(typed).some(Boolean));
  const error = (name: Name) => !errors[name] ? undefined : ({
    required: t("هذا الحقل مطلوب.", "This box is required."), same: t("اختر كلمة مرور غير الحالية.", "Choose a password other than the current one."),
    too_short: t(`استخدم ${least} خانة على الأقل.`, `Use at least ${least} characters.`), too_long: t("الحد الأقصى 256 خانة.", "At most 256 characters."),
    wrong: name === "code" ? t("الرمز غير صحيح أو انتهت مدته.", "The code is wrong or has expired.") : t("كلمة المرور غير صحيحة.", "The password is wrong."),
  }[errors[name]!] ?? (name === "code" ? t("اكتب الرمز كما يظهر، مثل 123456.", "Enter the code as it is shown, such as 123456.") : t("لا يمكن استخدام كلمة المرور هذه. جرّب غيرها.", "This password cannot be used. Try another one.")));
  const wait = t(`محاولات كثيرة. انتظر ${errors.minutes ?? 1} دقيقة ثم حاول مرة أخرى.`, `Too many tries. Wait ${errors.minutes ?? 1} min and try again.`);
  const again = { ar: "تغيّرت حالة التحقق بخطوتين من نافذة أخرى. حمّل الصفحة من جديد.", en: "Two-step sign-in was changed in another window. Load the page again." }, look = { ar: "لم يتغير شيء. صحّح الحقول المعلّمة.", en: "Nothing was changed. Correct the marked boxes." };
  const show = (found: Record<string, string>) => { setErrors(found); const first = names.find(name => found[name]); if (first) goTo(id + first); };
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (saving.busy) return;
    const empty = names.filter(name => !typed[name]?.trim());
    if (empty.length) { saving.say("invalid"); return show(Object.fromEntries(empty.map(name => [name, "required"]))); }
    const answer = await saving.run(() => changeSecurity(account, step, Object.fromEntries(names.map(name => [name, typed[name]!])), now));
    if (answer?.ok) { setTyped({}); setErrors({}); done(answer.value); } else if (answer) show(answer.fields);
  }
  return (
    <form className={css.ask} onSubmit={send} noValidate>
      {names.map(name => (
        <Field key={name} id={id + name} label={boxes[name][lang]} error={error(name)} hint={name === "newPassword" ? t(`${least} خانة على الأقل.`, `At least ${least} characters.`) : name === "code" ? hint : undefined}>
          <input {...about(id + name, error(name), name === "newPassword" || (name === "code" && !!hint))} type={boxes[name].kind} dir="ltr" autoComplete={boxes[name].complete} spellCheck={false} maxLength={256} value={typed[name] ?? ""} onChange={event => { setTyped({ ...typed, [name]: event.target.value }); setErrors({ ...errors, [name]: "" }); }} />
        </Field>
      ))}
      <button type="submit" className={`${shared.button} ${shared.small} ${danger ? shared.danger : shared.main}`} aria-disabled={saving.busy || undefined}>{saving.busy ? t("لحظة…", "One moment…") : button}</button>
      <Refused lang={lang} code={saving.trouble} own={{ wrong: look, invalid: look, too_many: { ar: wait, en: wait }, on: again, off: again, unavailable: { ar: "هذا غير متاح الآن. حاول لاحقاً.", en: "This is not available now. Try again later." } }} />
    </form>
  );
}

type Part = "password" | "two-step" | "codes" | "off" | "sessions" | "history" | "leave";
/** `notices`: where this kind of business sets its alerts. Without it there is no button. */
export function SecuritySettings({ lang, account, least, first, notices }: { lang: Locale; account: string; least: number; first: Security; notices?: string }) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [now, setNow] = useState(first), [open, setOpen] = useState<Part | "">(""), [said, setSaid] = useState(""), [secret, setSecret] = useState<SecurityDone | null>(null), [codes, setCodes] = useState<string[] | null>(null), [copied, setCopied] = useState(false);
  const ending = useSaving(false), person = { lang, account, least, now }, { twoStep, sessions } = now, here = sessions.find(({ current }) => current);
  async function finish(words: string, value: SecurityDone, next: Part | "" = "") {
    if (value.next === "sign-in") return location.assign("/sign-in?next=" + encodeURIComponent(location.pathname + location.search));
    setOpen(next); setSecret(null); setCodes(value.recoveryCodes ?? null); setCopied(false); setSaid(words);
    const read = await readSecurity(account);
    if (read.ok) setNow(read.value);
  }
  const end = async (which: string) => {
    const answer = await ending.run(() => changeSecurity(account, "sessions", { end: which }, now));
    if (answer?.ok) await finish(which === "others" ? t("خرجت أجهزتك الأخرى.", "Your other devices are signed out.") : t("انتهت الجلسة.", "The session ended."), answer.value, "sessions");
  };
  const toggle = (part: Part, words: string, look = shared.edge) => (
    <button type="button" className={`${shared.button} ${shared.small} ${look}`} aria-expanded={open === part} onClick={() => { setOpen(open === part ? "" : part); setSecret(null); setSaid(""); }}>{open === part ? t("إغلاق", "Close") : words}</button>
  );
  const codeHint = t("رمز من 6 أرقام من تطبيق المصادقة، أو أحد رموز الاستعادة.", "The 6 digits from your authenticator app, or a recovery code.");
  return (
    <div className={shared.page}>
      <Head title={t("الأمان", "Security")} sub={t("إدارة أمان حسابك. هذه الإعدادات لحسابك أنت، لا للمتجر.", "Manage your account's security. These settings are for your own account, not for the store.")} />
      <p className={css.told} role="status">{said && <><CircleCheck size={20} strokeWidth={1.5} aria-hidden="true" />{said}</>}</p>
      <div className={shared.grid}>
        <Card id="password" icon={KeyRound} title={t("كلمة المرور", "Password")} sub={t("تأكد من استخدام كلمة مرور قوية لحماية حسابك", "Use a strong password to protect your account")}>
          <p className={css.state}>{t("آخر تغيير:", "Last change:")} <bdi>{now.passwordChangedAt ? day(lang, now.passwordChangedAt) : t("لم تتغير منذ فتح الحساب", "not since the account was opened")}</bdi></p>
          {toggle("password", t("تغيير كلمة المرور", "Change password"))}
          {open === "password" && <Ask {...person} step="password" names={["password", "newPassword"]} button={t("حفظ كلمة المرور الجديدة", "Save the new password")} done={value => finish(t("تغيّرت كلمة المرور، وخرجت أجهزتك الأخرى.", "Your password was changed and your other devices are signed out."), value)} />}
        </Card>
        <Card id="two-step" icon={ShieldCheck} title={t("التحقق بخطوتين (2FA)", "Two-step sign-in (2FA)")} sub={t("إضافة طبقة حماية إضافية لحسابك", "Add one more layer of protection to your account")}>
          <p className={css.state}>{twoStep.on ? <>{t("مفعّل", "On")}{twoStep.since && <> {t("منذ", "since")} <bdi>{day(lang, twoStep.since)}</bdi></>}. {t("رموز الاستعادة الباقية:", "Recovery codes left:")} <bdi>{twoStep.recoveryCodesLeft}</bdi></> : twoStep.available ? t("غير مفعّل", "Off") : t("غير متاح حالياً", "Not available at the moment")}</p>
          {codes && (
            <div className={css.codes}>
              <p>{t("احفظ رموز الاستعادة الآن. لن تظهر مرة أخرى، وكل رمز يعمل مرة واحدة إذا فقدت هاتفك.", "Save these recovery codes now. They are not shown again. Each works once if you lose your phone.")}</p>
              <ul dir="ltr">{codes.map(code => <li key={code}><code>{code}</code></li>)}</ul>
              <button type="button" className={`${shared.button} ${shared.small}`} onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true), () => setCopied(false))}><Copy size={18} strokeWidth={1.5} aria-hidden="true" />{copied ? t("تم النسخ", "Copied") : t("نسخ الرموز", "Copy the codes")}</button>
              <button type="button" className={`${shared.button} ${shared.small} ${shared.main}`} onClick={() => { setCodes(null); setSaid(""); }}>{t("حفظتها", "I saved them")}</button>
            </div>
          )}
          {!codes && twoStep.on && <div className={css.pair}>{toggle("codes", t("رموز استعادة جديدة", "New recovery codes"))}{toggle("off", t("إيقاف التحقق", "Turn off"))}</div>}
          {!twoStep.on && twoStep.available && toggle("two-step", t("تفعيل التحقق بخطوتين", "Turn on two-step sign-in"))}
          {open === "codes" && twoStep.on && <Ask {...person} step="two-step/recovery-codes" names={["password", "code"]} hint={codeHint} button={t("إنشاء رموز جديدة", "Make new codes")} done={value => finish(t("هذه رموزك الجديدة. القديمة لم تعد تعمل.", "These are your new codes. The old ones no longer work."), value)} />}
          {open === "off" && twoStep.on && <Ask {...person} step="two-step/off" names={["password", "code"]} hint={codeHint} danger button={t("إيقاف التحقق بخطوتين", "Turn off two-step sign-in")} done={value => finish(t("توقف التحقق بخطوتين.", "Two-step sign-in is off."), value)} />}
          {open === "two-step" && !twoStep.on && (!secret
            ? <Ask key="start" {...person} step="two-step" names={["password"]} button={t("متابعة", "Continue")} done={setSecret} />
            : <>
              <p className={css.state}>{t("أضف هذا المفتاح إلى تطبيق المصادقة في هاتفك، ثم اكتب الرمز الذي يظهر فيه. المفتاح صالح 10 دقائق.", "Add this key to the authenticator app on your phone, then enter the code it shows. The key works for 10 minutes.")}</p>
              <code className={css.key} dir="ltr">{secret.secret?.match(/.{1,4}/g)?.join(" ")}</code>
              <a className={shared.link} href={secret.link}>{t("افتحه في تطبيق المصادقة على هذا الجهاز", "Open it in the authenticator app on this device")}</a>
              <Ask key="confirm" {...person} step="two-step/confirm" names={["code"]} button={t("تفعيل", "Turn on")} done={value => finish(value.recoveryCodes ? t("التحقق بخطوتين مفعّل.", "Two-step sign-in is on.") : t("التحقق بخطوتين مفعّل، لكن رموز الاستعادة لم تصل. أنشئ رموزاً جديدة الآن.", "Two-step sign-in is on, but the recovery codes did not arrive. Make new ones now."), value, value.recoveryCodes ? "" : "codes")} />
            </>)}
        </Card>
        <Card id="sessions" all={open === "sessions"} icon={MonitorSmartphone} title={t("الجلسات النشطة", "Active sessions")} sub={t("إدارة الأجهزة المتصلة بحسابك الآن", "Manage the devices that are signed in to your account")}>
          <p className={css.state}>{t("الجلسات النشطة:", "Active sessions:")} <bdi>{sessions.length}</bdi>{here && <>. {t("هذا الجهاز:", "This device:")} <bdi>{deviceName(lang, here.device)}</bdi></>}</p>
          {toggle("sessions", t("عرض الجلسات", "Show the sessions"))}
          {open === "sessions" && <>
            <ul className={css.list}>
              {[...sessions].sort((a, b) => Number(b.current) - Number(a.current)).map(({ id, device, current, startedAt, usedAt }) => (
                <li key={id}><span><b>{deviceName(lang, device)}</b><small>{t("بدأت", "Started")} <bdi>{time(lang, startedAt)}</bdi>. {t("آخر استخدام", "Last used")} <bdi>{time(lang, usedAt)}</bdi></small></span>
                  {current ? <em>{t("هذا الجهاز", "This device")}</em> : <button type="button" className={`${shared.button} ${shared.small}`} aria-disabled={ending.busy || undefined} aria-label={t("إنهاء جلسة ", "End the session ") + deviceName(lang, device)} onClick={() => end(id)}>{t("إنهاء", "End")}</button>}</li>
              ))}
            </ul>
            {sessions.length > 1 && <button type="button" className={`${shared.button} ${shared.small} ${shared.edge}`} aria-disabled={ending.busy || undefined} onClick={() => end("others")}>{t("إنهاء كل الجلسات الأخرى", "End all other sessions")}</button>}
          </>}
        </Card>
        <Card id="history" all={open === "history"} icon={Bell} title={t("تسجيل الدخول والتنبيهات", "Sign-ins and alerts")} sub={t("ما حدث في حسابك مؤخراً، وتنبيهات الأمان", "What happened in your account lately, and security alerts")}>
          <p className={css.state}>{t("تنبيهات الأمان مفعّلة دائماً.", "Security alerts are always on.")}</p>
          <div className={css.pair}>{toggle("history", t("عرض السجل", "Show the history"))}{notices && <a className={`${shared.button} ${shared.small}`} href={notices}>{t("إعدادات التنبيهات", "Alert settings")}</a>}</div>
          {open === "history" && (now.history.length ? <ul className={css.list}>{now.history.map(({ id, event, device, at }) => <li key={id}><span><b>{events[event]?.[lang] ?? event}</b><small>{device && <>{deviceName(lang, device)}. </>}<bdi>{time(lang, at)}</bdi></small></span></li>)}</ul> : <p className={css.state}>{t("لا شيء بعد.", "Nothing yet.")}</p>)}
        </Card>
        <Card id="leave" icon={LogOut} title={t("الخروج من كل الأجهزة", "Sign out everywhere")} sub={t("يمكنك تسجيل الخروج من جميع الأجهزة", "You can sign out of every device at once")}>
          {toggle("leave", t("تسجيل الخروج من كل الأجهزة", "Sign out of all devices"))}
          {open === "leave" && <div className={css.ask}><p>{t("ستخرج من هذا الجهاز أيضاً، وتحتاج إلى تسجيل الدخول من جديد.", "This device is signed out too, and you will need to sign in again.")}</p>
            <button type="button" className={`${shared.button} ${shared.small} ${shared.danger}`} aria-disabled={ending.busy || undefined} onClick={() => end("all")}>{t("نعم، اخرج من كل الأجهزة", "Yes, sign out everywhere")}</button></div>}
        </Card>
        <Card id="tips" icon={Lightbulb} title={t("نصائح الأمان", "Security tips")} sub={t("أربع عادات تحمي حسابك", "Four habits that protect your account")}>
          <ul className={css.tips}>
            {[t("استخدم كلمة مرور قوية لا تستخدمها في موقع آخر", "Use a strong password that you use nowhere else"), t("فعّل التحقق بخطوتين", "Turn on two-step sign-in"), t("حدّث بياناتك باستمرار", "Keep your details up to date"), t("لا تشارك بيانات الدخول مع أحد", "Never share your sign-in details")].map(tip => <li key={tip}><CircleCheck size={18} strokeWidth={1.5} aria-hidden="true" />{tip}</li>)}
          </ul>
        </Card>
      </div>
      <Refused lang={lang} code={ending.trouble} />
    </div>
  );
}
