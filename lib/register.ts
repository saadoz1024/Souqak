// Registering, a forgotten password, the first profile and the start of a business application, as the browser sees
// them: the calls to our own routes and what the person reads. The password, the code and the ticket stay in the
// memory of the open page: they never go into an address or into the browser's storage.
import type { Locale } from "./catalog.ts";
import { forAccount } from "./for-account.ts";
import type { Application } from "./server/applications.ts";
import type { Profile } from "./server/profile.ts";
import { signIn } from "./sign-in.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
type Words = readonly [ar: string, en: string];
type Said = { status: number; body: Record<string, unknown> };

/** What the page knows before anybody types, see registrationRules of lib/server/registration.ts. */
export type Rules = { open: boolean; passwordLength: number; codeDigits: number | null; /** No mail service is connected, so no code can go out. */ noMail?: boolean };
/** Why nobody can register or recover a password here. */
export const closedBy = (rules: Rules): Problem => ({ code: rules.noMail ? "mail_off" : "closed" });
/** Without a database there are no accounts, so there is nobody to ask for the rules. */
export const closedRules: Rules = { open: false, passwordLength: 12, codeDigits: null };

const known = ["invalid", "refused", "too_many", "signed_out", "other_account", "denied", "stale"] as const;
/** Why a step did not work. `lost`: no answer came, so it may have worked all the same. */
export type Problem = {
  code: typeof known[number] | "closed" | "mail_off" | "no_mail" | "lost" | "failed";
  /** By the name of the field. */
  fields?: Record<string, string>;
  /** How long to wait after `too_many`. */
  ms?: number;
};
export type Answer<T> = T | { problem: Problem };
export const isProblem = (answer: object): answer is { problem: Problem } => "problem" in answer;

async function call(send: Send, path: string, account: string | null, input?: unknown): Promise<Said | null> {
  try {
    const response = await send(path, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000),
      headers: { ...forAccount(account), ...(input !== undefined && { "Content-Type": "application/json" }) },
      ...(input !== undefined && { method: "POST", body: JSON.stringify(input) }),
    });
    const body: unknown = await response.json();
    return body && typeof body === "object" ? { status: response.status, body: body as Said["body"] } : null;
  } catch {
    // No answer, or one that is not ours.
    return null;
  }
}

function problemOf(said: Said | null): { problem: Problem } {
  if (!said) return { problem: { code: "lost" } };
  const { error, fields, retryAfterMs } = said.body as { error?: unknown; fields?: Record<string, string>; retryAfterMs?: unknown };
  if (error === "registration_closed" || said.status === 404) return { problem: { code: "closed" } };
  if (error === "mail_unavailable") return { problem: { code: "no_mail" } };
  if (error === "unconfirmed") return { problem: { code: "lost" } };
  const code = known.find(one => one === error);
  if (code) return { problem: { code, ...(fields && { fields }), ...(code === "too_many" && { ms: Number(retryAfterMs) || 60_000 }) } };
  // Our server names every one of its own refusals. Another 5xx comes from something in between, after which nobody knows.
  return { problem: { code: said.status >= 500 && error !== "unavailable" ? "lost" : "failed" } };
}
/** `next` is the only step that the answer may name. */
const stepped = (said: Said | null, next: string) =>
  said?.status === 200 && (said.body.result as { next?: unknown } | null)?.next === next ? said.body.result as Record<string, unknown> : null;

/** Asks for a mail with a code. The answer is the same for an address that has an account, which gets no mail. */
export async function askRegistration(email: string, password: string, send: Send = fetch): Promise<Answer<{ ticket: string | null }>> {
  const said = await call(send, "/api/account/register", null, { email: email.trim(), password });
  const result = stepped(said, "confirm");
  return result ? { ticket: typeof result.ticket === "string" ? result.ticket : null } : problemOf(said);
}

/** Confirms the account and signs in to it. The confirmation itself signs nobody in. */
export async function openAccount({ email, password, code, ticket }: { email: string; password: string; code: string; ticket: string | null },
  send: Send = fetch): Promise<Answer<{ accountId: string }>> {
  const said = await call(send, "/api/account/register/confirm", null, { code, password, ...(ticket !== null && { ticket }) });
  const confirmed = stepped(said, "sign-in") !== null;
  const { problem } = problemOf(said);
  // A used code answers `refused`. After a lost answer only signing in tells whether the code was used.
  if (!confirmed && problem.code !== "lost") return { problem };
  const login = await signIn(email.trim(), password, send);
  if (login.kind === "done") {
    const account = await whoIsIn(send);
    // The account is open and signed in. Without its number the next page asks again.
    return { accountId: account ?? "" };
  }
  if (!confirmed) return { problem };
  return { problem: login.kind === "wait" ? { code: "too_many", ms: login.ms } : { code: "signed_out" } };
}

/** The same answer for every address, with an account or without. */
export async function askRecovery(email: string, send: Send = fetch): Promise<Answer<{ sent: true }>> {
  const said = await call(send, "/api/account/recovery", null, { email: email.trim() });
  return stepped(said, "reset") ? { sent: true } : problemOf(said);
}

/** Every session of the account ends with the old password. After a lost answer signing in tells whether it worked. */
export async function changePassword({ email, code, password }: { email: string; code: string; password: string },
  send: Send = fetch): Promise<Answer<{ changed: true }>> {
  const said = await call(send, "/api/account/recovery/reset", null, { code, password });
  if (stepped(said, "sign-in")) return { changed: true };
  const { problem } = problemOf(said);
  if (problem.code === "lost") {
    const login = await signIn(email.trim(), password, send);
    // `code`: the password was right and the account also wants a code.
    if (login.kind === "done" || login.kind === "code") return { changed: true };
  }
  return { problem };
}

/** The number of the account that is signed in on this browser. Null when nobody is, or when nobody can say. */
export async function whoIsIn(send: Send = fetch): Promise<string | null> {
  const said = await call(send, "/api/account", null);
  const { accountId } = (said?.body.result ?? {}) as { accountId?: unknown };
  return said?.status === 200 && typeof accountId === "string" ? accountId : null;
}

/** What these pages write into the profile. The phone number needs a code from an SMS, so it is not here. */
export type Details = Partial<Pick<Profile, "fullName" | "country" | "language" | "birthDate" | "interests">>;

// The server keeps a name on one line. The order of the interests says nothing.
const plain = (value: unknown) => Array.isArray(value) ? [...value].sort().join() : typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value ?? null;
const holds = (stored: object, wanted: object) => Object.entries(wanted).every(([name, value]) => plain((stored as Record<string, unknown>)[name]) === plain(value));

/** Writes only the given fields. After a lost answer it looks first and writes only what is not there yet. */
export async function saveDetails(account: string, details: Details, send: Send = fetch): Promise<Answer<{ profile: Profile }>> {
  const path = "/api/account/profile";
  let last: Problem = { code: "failed" };
  for (let tries = 0; tries < 3; tries++) {
    const read = await call(send, path, account);
    const profile = (read?.body.result as { profile?: Profile } | null | undefined)?.profile;
    if (read?.status !== 200 || !profile) {
      const { problem } = problemOf(read);
      // Nothing was written yet, so a lost answer to this question is only a failure.
      return { problem: tries === 0 && problem.code === "lost" ? { code: "failed" } : problem };
    }
    if (holds(profile, details)) return { profile };
    const saved = await call(send, path, account, { revision: profile.revision, profile: details });
    const after = (saved?.body.result as { profile?: Profile } | null | undefined)?.profile;
    if (saved?.status === 200 && after) return { profile: after };
    last = problemOf(saved).problem;
    if (last.code !== "lost" && last.code !== "stale") break;
  }
  return { problem: last };
}

export type Kind = Application["kind"];
/** The page that says how an application stands. */
export const statusPage = (kind: Kind) => `/${kind}/start`;
export type Applicant = { fullName: string; phone: string; language: Locale };
const isApplication = (value: unknown): value is Application =>
  !!value && typeof value === "object" && typeof (value as Application).revision === "string" && !!(value as Application).steps;

/** Starts the application of a person, or goes on with the one they have: there is one open application for each person.
 * An application that is already with Souqak's staff comes back as it is. `chosen` is false when nobody named the kind:
 * then `kind` counts only for a new application, and an open one keeps its own. */
export async function applyAs(account: string, kind: Kind, person: Applicant, send: Send = fetch, chosen = true): Promise<Answer<{ application: Application }>> {
  const path = "/api/applications";
  let last: Problem = { code: "failed" };
  for (let tries = 0; tries < 3; tries++) {
    // Starting again answers with the open one, so it is also the way to look after a lost answer.
    const started = await call(send, path, account, { kind });
    let application = started?.status === 200 || started?.status === 201 ? started.body.result : null;
    if (!isApplication(application)) {
      last = problemOf(started).problem;
      if (last.code !== "lost") break;
      continue;
    }
    if (application.status !== "draft" && application.status !== "more") return { application };
    // The person said now what they want, and that counts more than an older start. Once staff asked for more, the kind stays.
    for (const [step, value, there] of [
      ["kind", kind, !chosen || application.kind === kind || application.status === "more"],
      ["person", person, holds((application.steps.person ?? {}) as object, person)],
    ] as const) {
      if (there) continue;
      const saved: Said | null = await call(send, `${path}/${(application as Application).id}`, account,
        { action: "save", revision: (application as Application).revision, step, value });
      if (saved?.status !== 200 || !isApplication(saved.body.result)) {
        last = problemOf(saved).problem;
        application = null;
        break;
      }
      application = saved.body.result;
    }
    if (isApplication(application)) return { application };
    if (last.code !== "lost" && last.code !== "stale") break;
  }
  return { problem: last };
}

// What is typed

const latinDigits = (typed: string) => typed.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) & 15));
/** Arabic and Persian digits become 0-9, and only digits stay. */
export const onlyDigits = (typed: string) => latinDigits(typed).replace(/\D/g, "");

/** The code of the registration mail. A pasted mail can hold other numbers, so a number of just this length goes first. */
export function shortCode(typed: string, digits: number): string {
  const latin = latinDigits(typed);
  return new RegExp(`(?<!\\d)\\d{${digits}}(?!\\d)`).exec(latin)?.[0] ?? latin.replace(/\D/g, "").slice(0, digits);
}

/** The code of the recovery mail: 64 characters, 0-9 and a-f. People copy the whole mail, or get line breaks and
 * invisible marks into it. Empty when there is no such code in the text. */
export function recoveryCode(typed: string): string {
  const alone = /(?<![0-9a-z])[0-9a-f]{64}(?![0-9a-z])/i.exec(typed)?.[0] ?? typed.replace(/[\p{Cf}\s]/gu, "");
  return /^[0-9a-f]{64}$/i.test(alone) ? alone.toLowerCase() : "";
}

/** The rule of the server for an address, so that a wrong one is marked before the last step. */
export const emailFits = (typed: string) => typed.length <= 254 && /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(typed.trim());

/** A Saudi mobile number behind the fixed +966, or empty. */
export function saudiPhone(typed: string): string {
  const [, number] = /^(?:(?:00)?966)?0?(5\d{8})$/.exec(onlyDigits(typed)) ?? [];
  return number ? "+966" + number : "";
}

/** Null when nothing was typed, and undefined when it is no day from 1900 until today in Riyadh. */
export function birthDate(year: string, month: string, day: string): string | null | undefined {
  if (!year && !month && !day) return null;
  const date = `${year.padStart(4, "0")}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const read = /^\d{4}-\d\d-\d\d$/.test(date) ? new Date(date) : null;
  // 30 February becomes a day in March, so the text must come back unchanged.
  if (!read || Number.isNaN(read.getTime()) || read.toISOString().slice(0, 10) !== date) return undefined;
  return date >= "1900-01-01" && date <= new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10) ? date : undefined;
}

// The email typed on W016, on its way to the account page of a seller or an investor. Reading it removes it.
const typedEmail = "souqak.register.email";
export function passEmail(email: string) {
  try { sessionStorage.setItem(typedEmail, email.trim()); } catch { /* Then it is typed again. */ }
}
export function takeEmail(): string {
  try {
    const email = sessionStorage.getItem(typedEmail) ?? "";
    sessionStorage.removeItem(typedEmail);
    return email;
  } catch { return ""; }
}

// Countries

// The approved page and everyday speech use these names, Intl the full or another one.
const usualNames: Record<string, Words> = { SA: ["السعودية", "Saudi Arabia"], AE: ["الإمارات", "United Arab Emirates"], PS: ["فلسطين", "Palestine"] };
const intlName = (code: string, lang: Locale) => new Intl.DisplayNames(lang, { type: "region" }).of(code) ?? code;
export const countryName = (code: string, lang: Locale) => usualNames[code]?.[lang === "ar" ? 0 : 1] ?? intlName(code, lang);

/** What people leave out or write in another way when they look for a name: marks, forms of one letter, capitals. */
export const folded = (text: string) => text.normalize("NFKD").replace(/[\p{M}\u0640]/gu, "").replaceAll("ة", "ه").replaceAll("ى", "ي").toLowerCase().trim();

/** Saudi Arabia first, then by name. `words` is for searching, in both languages and with the full names. */
export function namedCountries(codes: readonly string[], lang: Locale): { code: string; name: string; words: string }[] {
  const order = new Intl.Collator(lang);
  return codes.map(code => ({
    code, name: countryName(code, lang), words: folded([code, ...(["ar", "en"] as const).flatMap(one => [countryName(code, one), intlName(code, one)])].join(" ")),
  })).sort((a, b) => Number(b.code === "SA") - Number(a.code === "SA") || order.compare(a.name, b.name));
}

// What the person reads

export const interestWords: Record<NonNullable<Profile["interests"]>[number], Words> = {
  electronics: ["الإلكترونيات", "Electronics"], fashion: ["الأزياء والإكسسوارات", "Fashion and accessories"], home: ["المنزل والمعيشة", "Home and living"],
  sports: ["الرياضة في الهواء الطلق", "Outdoor sports"], beauty: ["الجمال والصحة", "Beauty and health"], grocery: ["البقالة", "Groceries"],
  toys: ["ألعاب الأطفال", "Toys and baby"],
};

export function waitWords(ms: number, lang: Locale): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const [amount, unit] = seconds < 100 ? [seconds, "second"] : seconds < 5400 ? [Math.ceil(seconds / 60), "minute"] : [Math.ceil(seconds / 3600), "hour"];
  return new Intl.NumberFormat(lang === "ar" ? "ar-u-nu-latn" : "en", { style: "unit", unit: unit as string, unitDisplay: "long" }).format(amount as number);
}

/** Arabic counts from 3 to 10 with one form of the word and from 11 to 99 with another. */
export function counted(amount: number, what: "letters" | "digits", lang: Locale): string {
  if (lang === "en") return `${amount} ${what === "letters" ? "characters" : "digits"}`;
  return `${amount} ${what === "letters" ? amount < 11 ? "أحرف" : "حرفًا" : amount < 11 ? "أرقام" : "رقمًا"}`;
}

/** What was being done, because the same refusal means something else at every step. */
export type Doing = "register" | "code" | "recovery" | "reset" | "profile" | "application";

export function problemWords({ code, ms = 60_000 }: Problem, doing: Doing, lang: Locale): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (code) {
    case "invalid": return t("راجع الحقول المحددة.", "Look at the marked fields.");
    case "refused": return doing === "code"
      ? t("هذا الرمز غير صحيح أو انتهت مدته. راجع آخر رسالة وصلتك، أو اطلب رمزًا جديدًا.", "This code is wrong or has ended. Look at the newest mail, or ask for a new code.")
      : t("هذا الرمز غير صحيح أو انتهت مدته أو استُخدم من قبل. اطلب رمزًا جديدًا.", "This code is wrong, has ended or was used before. Ask for a new one.");
    case "too_many": return t(`محاولات كثيرة. انتظر ${waitWords(ms, lang)} ثم حاول مرة أخرى.`, `Too many tries. Wait ${waitWords(ms, lang)}, then try again.`);
    case "closed": return doing === "recovery" || doing === "reset"
      ? t("استعادة كلمة المرور غير متاحة هنا بعد.", "Recovering a password is not available here yet.")
      : doing === "application" ? t("التسجيل كنشاط تجاري غير متاح هنا بعد.", "Registering a business is not available here yet.")
        : t("إنشاء حساب جديد غير متاح هنا بعد.", "Creating an account is not available here yet.");
    case "mail_off": return doing === "recovery" || doing === "reset"
      ? t("لا يمكن استعادة كلمة المرور هنا بعد: إرسال البريد متوقف، والرمز يصل بالبريد.", "No password can be recovered here yet: sending mail is off, and the code comes by mail.")
      : t("لا يمكن إنشاء حساب هنا بعد: إرسال البريد متوقف، ورمز التحقق يصل بالبريد.", "No account can be made here yet: sending mail is off, and the code to confirm it comes by mail.");
    case "no_mail": return t("لا يمكننا إرسال البريد الآن، فلم يُرسل أي رمز. ما كتبته ما زال هنا، حاول مرة أخرى بعد قليل.",
      "We cannot send mail right now, so no code was sent. What you typed is still here. Try again in a little while.");
    case "signed_out": return doing === "code"
      ? t("حسابك جاهز، لكن تسجيل الدخول لم ينجح. سجّل الدخول ببريدك وكلمة المرور.", "Your account is ready, but signing in did not work. Sign in with your email and password.")
      : t("انتهت جلستك. سجّل الدخول ثم حاول مرة أخرى.", "Your session has ended. Sign in, then try again.");
    case "other_account": return t("سُجّل الدخول الآن بحساب آخر في هذا المتصفح. لم يُحفظ شيء.", "Another account is signed in on this browser now. Nothing was saved.");
    case "denied": return t("لا يمكن لهذا الحساب حفظ هذه البيانات.", "This account cannot save these details.");
    case "stale": return t("تغيّرت بياناتك في صفحة أخرى في الوقت نفسه. ما كتبته ما زال هنا، احفظ مرة أخرى.",
      "Your details were changed on another page at the same time. What you typed is still here. Save again.");
    // The ticket of a registration got lost with the answer, so the code of that mail no longer counts.
    case "lost": return doing === "register" || doing === "recovery"
      ? t("انقطع الاتصال. ما كتبته ما زال هنا، حاول مرة أخرى واستخدم رمز آخر رسالة تصلك.", "The connection broke. What you typed is still here. Try again, and use the code from the newest mail.")
      : doing === "code" || doing === "reset"
        ? t("انقطع الاتصال قبل أن نعرف النتيجة. ما كتبته ما زال هنا، حاول مرة أخرى.", "The connection broke before we knew the result. What you typed is still here. Try again.")
        : t("انقطع الاتصال، وقد تكون بياناتك حُفظت. احفظ مرة أخرى، ولن يتكرر شيء.", "The connection broke, so your details may have been saved. Save again: nothing is added twice.");
    case "failed": return t("لم ينجح ذلك الآن. ما كتبته ما زال هنا، حاول مرة أخرى.", "This did not work just now. What you typed is still here. Try again.");
  }
}

/** The error under one field. `least` is the shortest password that the server takes. */
export function fieldWords(name: string, error: string, lang: Locale, least = closedRules.passwordLength): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  if (error === "required") return name === "country" ? t("اختر من القائمة.", "Choose from the list.") : t("هذا الحقل مطلوب.", "This field is required.");
  if (name === "password" && error === "too_short") return t(`كلمة المرور قصيرة. اكتب ${counted(least, "letters", lang)} على الأقل.`, `This password is too short. Use at least ${counted(least, "letters", lang)}.`);
  if (error === "too_long") return t("النص أطول من المسموح.", "This is too long.");
  if (name === "password") return t("فيها حرف لا يمكن استخدامه. اكتب كلمة مرور أخرى.", "It has a character that cannot be used. Choose another password.");
  if (name === "again") return t("كلمتا المرور غير متطابقتين.", "The two passwords are not the same.");
  if (name === "email") return t("اكتب بريدًا إلكترونيًا كاملًا، مثل name@example.com.", "Enter a full email address, such as name@example.com.");
  if (name === "phone") return t("اكتب رقم جوال سعوديًا، مثل 50 123 4567.", "Enter a Saudi mobile number, such as 50 123 4567.");
  if (name === "birthDate") return t("اكتب تاريخًا صحيحًا لا يتجاوز اليوم.", "Enter a real date that is not after today.");
  if (name === "code") return t("الصق الرمز كاملًا كما وصلك في الرسالة: 64 حرفًا ورقمًا.", "Paste the whole code from the mail: 64 letters and numbers.");
  return t("راجع هذا الحقل.", "Check this field.");
}
