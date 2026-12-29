"use client";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { sendCode, signIn, signInWords, type SignInAnswer } from "../../lib/sign-in";
import { Card, CodeField, Links, Mark, Press, SplitPage, TextField, Trouble, useStep } from "./register-steps";
import css from "./sign-in.module.css";

/** W011, W012 after a refusal, and the code for an account with two-step sign-in. One page, so that Back leads from the code to
 * the password. `open` is false when this app runs without accounts. */
export function SignIn({ lang, next, open, ended = false, answer = null, step: first = "password", register = "/register", recovery = "/recovery" }: {
  lang: Locale;
  /** The page to open afterwards, already checked by nextPage. */
  next: string;
  open: boolean;
  /** The person was signed in and is asked again. */
  ended?: boolean;
  answer?: SignInAnswer | null;
  /** `code` when the first step was done elsewhere, as after a company's own sign-in page. */
  step?: "password" | "code";
  /** Where somebody without an account goes. Null hides the link while the app has no such page. */
  register?: string | null;
  /** The same for a forgotten password. */
  recovery?: string | null;
}) {
  const [step, go, moved] = useStep<"password" | "code">(first);
  const [late, setLate] = useState(false);
  const to = (step: "password" | "code", late: boolean) => { setLate(late); go(step); };
  return <SplitPage>{step === "code"
    ? <CodeStep lang={lang} next={next} moved={moved} onBack={late => to("password", late)} />
    : <PasswordStep lang={lang} next={next} open={open} ended={ended} answer={late ? { kind: "late" } : answer} moved={moved}
      register={register} recovery={recovery} onCode={() => to("code", false)} />}</SplitPage>;
}

/** The right password opened a session that waits for its code. Only the server knows it, so the page asks for nothing else. */
function CodeStep({ lang, next, moved, onBack }: { lang: Locale; next: string; moved: boolean; onBack: (late: boolean) => void }) {
  const [code, setCode] = useState("");
  /** The phone is lost: one of the recovery codes instead of the app's 6 digits. */
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<SignInAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const holding = answer?.kind === "wait";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    // A page kept for the Back button must not keep a code.
    const forget = () => { setCode(""); setBusy(false); };
    addEventListener("pagehide", forget);
    return () => removeEventListener("pagehide", forget);
  }, []);
  useEffect(() => {
    if (answer?.kind !== "wait") return;
    const timer = setTimeout(() => setAnswer(null), Math.min(answer.ms, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [answer]);

  // The error under the field is drawn first, so that it is read together with the field.
  const focus = () => requestAnimationFrame(() => document.getElementById("code")?.focus());
  const wrong = (words: string) => { setError(words); focus(); };
  const type = (value: string) => { setCode(value); setError(""); if (!holding) setAnswer(null); };

  async function submit() {
    if (busy || holding) return;
    if (saved ? !code.trim() : code.length < 6) return wrong(saved ? t("اكتب رمز الاستعادة كاملًا: 10 أحرف وأرقام.", "Type the whole recovery code: 10 letters and digits.")
      : t("اكتب الأرقام الستة كلها.", "Type all 6 digits."));
    setBusy(true);
    setError("");
    setAnswer(null);
    const result = await sendCode(code);
    // A normal navigation, as after the password. The code step is not worth coming back to.
    if (result.kind === "done") return location.replace(next);
    if (result.kind === "late") return onBack(true);
    setBusy(false);
    if (result.kind !== "refused") return setAnswer(result);
    // The server takes a code once, so the same one never helps.
    setCode("");
    wrong(signInWords(result, lang, "code"));
  }

  const field = { value: code, onChange: type, error };
  return (
    <Card moved={moved} picture={<Mark lang={lang} />} onSubmit={submit} title={t("التحقق بخطوتين", "Two-step sign-in")}
      lead={saved ? t("اكتب أحد رموز الاستعادة التي حفظتها. كل رمز يعمل مرة واحدة.", "Type one of the recovery codes you saved. Each one works once.")
        : t("افتح تطبيق المصادقة في هاتفك واكتب الأرقام الستة التي يعرضها.", "Open the authenticator app on your phone and type the 6 digits it shows.")}>
      {saved ? <TextField id="code" label={t("رمز الاستعادة", "Recovery code")} {...field} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} dir={code ? "ltr" : undefined} />
        : <CodeField lang={lang} digits={6} {...field} />}
      <Trouble>{answer && signInWords(answer, lang, "code")}</Trouble>
      <Press busy={busy} disabled={holding}>{busy ? t("جارٍ تسجيل الدخول…", "Signing in…") : t("تسجيل الدخول", "Sign in")}</Press>
      <Links>
        <button type="button" onClick={() => { setSaved(!saved); setCode(""); setError(""); focus(); }}>{saved ? t("استخدام رمز التطبيق", "Use the app's code") : t("استخدام رمز استعادة", "Use a recovery code")}</button>
        <button type="button" onClick={() => onBack(false)}>{t("الدخول بحساب آخر", "Use another account")}</button>
      </Links>
    </Card>
  );
}

function PasswordStep({ lang, next, open, ended, answer: first, moved, register, recovery, onCode }: {
  lang: Locale; next: string; open: boolean; ended: boolean; answer: SignInAnswer | null;
  /** The person came back from the code. */
  moved: boolean; register: string | null; recovery: string | null; onCode: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [filled, setFilled] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(first);
  const [again, setAgain] = useState(false);
  // Too many tries: this address must wait. Another address may try at once.
  const held = useRef("");
  const holding = answer?.kind === "wait";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  const typed = () => {
    const data = new FormData(form.current!);
    return { email: String(data.get("email")).trim(), password: String(data.get("password")) };
  };
  const look = () => {
    const { email, password } = typed();
    setFilled(Boolean(email && password));
  };
  useEffect(() => {
    // The browser may have filled the fields before this code ran.
    look();
    if (moved) form.current?.querySelector<HTMLInputElement>("#email")?.focus();
    // A page kept for the Back button must not keep a password.
    const forget = () => { form.current?.reset(); setFilled(false); setShown(false); setBusy(false); };
    addEventListener("pagehide", forget);
    return () => removeEventListener("pagehide", forget);
  }, []);

  useEffect(() => {
    if (answer?.kind !== "wait") return;
    const timer = setTimeout(() => { setAnswer(null); setAgain(true); }, Math.min(answer.ms, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [answer]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { email, password } = typed();
    if (busy || holding || !open || !email || !password) return;
    held.current = email;
    setBusy(true);
    setAgain(false);
    setAnswer(null);
    const result = await signIn(email, password);
    // Back leads to the previous page instead of revisiting the completed sign-in.
    if (result.kind === "done") return location.replace(next);
    if (result.kind === "code") return onCode();
    setAnswer(result);
    setBusy(false);
    if (result.kind === "refused") form.current?.querySelector<HTMLInputElement>("#password")?.focus();
  }

  const refused = answer?.kind === "refused";
  const words = answer ? signInWords(answer, lang) : "";
  const reason = !open ? signInWords({ kind: "closed" }, lang)
    : !filled ? t("اكتب البريد وكلمة المرور أولًا.", "Enter your email and password first.")
    : again ? t("يمكنك المحاولة مرة أخرى الآن.", "You can try again now.") : "";

  return (
    <form ref={form} className={css.card} method="post" noValidate onSubmit={submit}
      onInput={() => { look(); if (!holding || typed().email !== held.current) setAnswer(null); }}>
      <Mark lang={lang} />
      <h1>{t("مرحبًا بعودتك !", "Welcome back!")}</h1>
      <p className={css.lead}>{ended ? t("انتهت جلستك. سجّل الدخول مرة أخرى للمتابعة.", "Your session has ended. Sign in again to go on.") : t("قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.",
        "Sign in now and buy the items you saved in your shopping cart.")}</p>

      {/* Google, Apple and "Remember me" are in the approved picture. They wait for the owner's decision. */}
      <div className={css.field}>
        <label htmlFor="email">{t("البريد الإلكتروني", "Email")}</label>
        <div className={css.control}>
          <input id="email" name="email" type="email" inputMode="email" autoComplete="username"
            autoCapitalize="none" spellCheck={false} placeholder={t("أدخل بريدك الإلكتروني", "Enter your email")} />
        </div>
      </div>
      <div className={css.field}>
        <label htmlFor="password">{t("كلمة المرور", "Password")}</label>
        <div className={css.control + (refused ? " " + css.wrong : "")}>
          <input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password"
            className={css.secret + (shown ? " " + css.shown : "")} autoCapitalize="none" spellCheck={false}
            placeholder={t("أدخل كلمة المرور الخاصة بك", "Enter your password")}
            aria-invalid={refused || undefined} aria-describedby={refused ? "sign-in-answer" : undefined} />
          <button type="button" className={css.eye} aria-pressed={shown} onClick={() => setShown(!shown)}
            aria-label={t("إظهار كلمة المرور", "Show password")}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
          </button>
        </div>
        <div role="alert">
          {words && (
            <p className={css.message} id="sign-in-answer">
              <span>{words}</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" /></svg>
            </p>
          )}
        </div>
      </div>

      {recovery && <p className={css.forgot}><a href={recovery}>{t("نسيت كلمة المرور ؟", "Forgot password?")}</a></p>}
      <div className={css.under}>
        <button type="submit" className={css.button} disabled={!open || !filled} aria-disabled={busy || holding || undefined} aria-describedby="sign-in-reason">
          {busy ? t("جارٍ تسجيل الدخول…", "Signing in…") : t("تسجيل الدخول", "Sign in")}
        </button>
        <p className={css.reason} id="sign-in-reason" role="status">{reason}</p>
      </div>
      {register && <p className={css.switch}><span>{t("لم يكن لديك حساب؟", "No account yet?")}</span> <a href={register}>{t("تسجيل", "Sign up")}</a></p>}
    </form>
  );
}
