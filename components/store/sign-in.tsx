"use client";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { signIn, signInWords, type SignInAnswer } from "../../lib/sign-in";
import css from "./sign-in.module.css";

// The approved wall: a product with its place in the tile, or a photo that fills it. No picture with the
// name of another company, until the owner decides.
const tiles: [string, string?][] = [
  ["produce", "o1"], ["market"], ["living"], ["chair", "o2"], ["dairy", "o3"],
  ["bags"], ["cup"], ["hoodie", "o4"], ["chair", "o5"], ["cases"],
];

/** W011, and W012 after a refusal. `open` is false when this app runs without accounts. */
export function SignIn({ lang, next, open, ended = false, answer: first = null }: {
  lang: Locale;
  /** The page to open afterwards, already checked by nextPage. */
  next: string;
  open: boolean;
  /** The person was signed in and is asked again. */
  ended?: boolean;
  answer?: SignInAnswer | null;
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
    // A normal navigation: every page is drawn again for the signed-in person.
    if (result.kind === "done") return location.assign(next);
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
    <div className={css.split}>
      <main className={css.main}>
        <form ref={form} className={css.card} method="post" noValidate onSubmit={submit}
          onInput={() => { look(); if (!holding || typed().email !== held.current) setAnswer(null); }}>
          <a className={css.mark} href="/" aria-label={t("سوقك، الصفحة الرئيسية", "Souqak, home page")}>
            <img src="/design/sign-in-demo/mark.webp" alt="" width="34" height="37" />
          </a>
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

          {/* Recovery (W013) and registration (W016) are closed on the server, so these are words, not links. */}
          <p className={css.forgot}>{t("نسيت كلمة المرور ؟", "Forgot password?")}</p>
          <div className={css.under}>
            <button type="submit" className={css.button} disabled={!open || !filled} aria-disabled={busy || holding || undefined} aria-describedby="sign-in-reason">
              {busy ? t("جارٍ تسجيل الدخول…", "Signing in…") : t("تسجيل الدخول", "Sign in")}
            </button>
            <p className={css.reason} id="sign-in-reason" role="status">{reason}</p>
          </div>
          <p className={css.switch}><span>{t("لم يكن لديك حساب؟", "No account yet?")}</span> <span>{t("تسجيل", "Sign up")}</span></p>
          <p className={css.reason}>{t("إنشاء الحساب واستعادة كلمة المرور غير متاحين بعد.",
            "Creating an account and recovering a password are not available yet.")}</p>
        </form>
      </main>
      <div className={css.wall} aria-hidden="true">
        <div className={css.grid}>
          {tiles.map(([picture, place], i) => (
            <div key={i} className={place ? css.product : css.photo}>
              <img className={place && css[place]} src={`/design/${picture}.webp`} alt="" loading="lazy" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
