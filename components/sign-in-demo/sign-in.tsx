"use client";

import { type FormEvent, useState } from "react";
import styles from "./sign-in.module.css";

const artwork = "/design/sign-in-demo";
const sampleEmail = "shopper@example.invalid";
const samplePassword = "demo-example";
const copy = {
  ar: {
    title: "مرحبًا بعودتك!",
    intro: "قم بتسجيل الدخول الآن واشتري العناصر التي قمت بحفظها في سلة التسوق الخاصة بك.",
    google: "تسجيل الدخول باستخدام جوجل",
    apple: "تسجيل الدخول باستخدام آبل",
    divider: "أو تابع مع",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    remember: "تذكرني",
    recovery: "نسيت كلمة المرور؟",
    submit: "تسجيل الدخول",
    noAccount: "لم يكن لديك حساب؟",
    register: "تسجيل",
    show: "إظهار كلمة المرور",
    hide: "إخفاء كلمة المرور",
    error: "كلمة المرور غير صحيحة في هذه المحاكاة. جرّب مرة أخرى.",
    sample: "عرض محلي. استخدم بيانات المثال فقط.",
    unavailable: "الدخول عبر جوجل وآبل، وتذكّر الدخول، والتسجيل غير متاحة في هذا العرض.",
    recoveryUnavailable: "استعادة كلمة المرور غير متاحة في هذا العرض.",
  },
  en: {
    title: "Welcome back!",
    intro: "Sign in to buy the items you saved in your shopping bag.",
    google: "Sign in with Google",
    apple: "Sign in with Apple",
    divider: "Or continue with",
    email: "Email address",
    password: "Password",
    remember: "Remember me",
    recovery: "Forgot password?",
    submit: "Sign in",
    noAccount: "Don’t have an account?",
    register: "Register",
    show: "Show password",
    hide: "Hide password",
    error: "Incorrect password in this demo. Try again.",
    sample: "Local demo. Use the sample details only.",
    unavailable: "Google and Apple sign-in, remembering sign-in, and registration are unavailable in this demo.",
    recoveryUnavailable: "Password recovery is unavailable in this demo.",
  },
};

type Locale = keyof typeof copy;

export function SignInDemo({
  initialLocale,
  recoveryEnabled,
}: {
  initialLocale: Locale;
  recoveryEnabled: boolean;
}) {
  const [locale, setLocale] = useState(initialLocale);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = copy[locale];
  const ready = email.trim().length > 0 && password.length > 0;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready) {
      setVisible(false);
      setFailed(true);
    }
  }

  return (
    <main className={styles.demo} dir={locale === "ar" ? "rtl" : "ltr"} lang={locale}>
      <div className={styles.artwork} aria-hidden="true" />
      <section className={styles.content} aria-labelledby="sign-in-title">
        <button
          className={styles.language}
          type="button"
          lang={locale === "ar" ? "en" : "ar"}
          onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
        >
          {locale === "ar" ? "English" : "العربية"}
        </button>

        <div className={styles.panel}>
          <div className={styles.mark} aria-hidden="true">
            <img src={artwork + "/mark.webp"} width={32} height={36} alt="" />
          </div>
          <header className={styles.heading}>
            <h1 id="sign-in-title">{text.title}</h1>
            <p>{text.intro}</p>
          </header>

          <div className={styles.providers}>
            <button type="button" disabled aria-describedby="sign-in-unavailable">
              <img src={artwork + "/google.webp"} width={20} height={20} alt="" />
              {text.google}
            </button>
            <button type="button" disabled aria-describedby="sign-in-unavailable">
              <img src={artwork + "/apple.webp"} width={20} height={20} alt="" />
              {text.apple}
            </button>
          </div>

          <p className={styles.divider}>{text.divider}</p>
          <form className={styles.form} onSubmit={submit} autoComplete="off">
            <div className={styles.fields}>
              <div className={styles.field}>
                <label htmlFor="sign-in-email">{text.email}</label>
                <input
                  id="sign-in-email"
                  type="email"
                  dir="ltr"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={sampleEmail}
                  aria-describedby="sign-in-sample"
                  required
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setFailed(false);
                  }}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="sign-in-password">{text.password}</label>
                <div className={styles.password} data-failed={failed}>
                  <input
                    id="sign-in-password"
                    type={visible ? "text" : "password"}
                    dir="ltr"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="••••••••"
                    required
                    value={password}
                    aria-invalid={failed || undefined}
                    aria-describedby={failed ? "sign-in-error sign-in-sample" : "sign-in-sample"}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setFailed(false);
                    }}
                  />
                  <button
                    type="button"
                    aria-label={visible ? text.hide : text.show}
                    aria-controls="sign-in-password"
                    onClick={() => setVisible(!visible)}
                  >
                    <img
                      src={artwork + (visible || failed ? "/eye-off.webp" : "/eye.webp")}
                      width={20}
                      height={20}
                      alt=""
                    />
                  </button>
                </div>
                <div role="alert">
                  {failed && (
                    <p className={styles.error} id="sign-in-error">
                      <img src={artwork + "/error.webp"} width={16} height={16} alt="" />
                      <span>{text.error}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className={styles.options}>
              <label>
                <input type="checkbox" disabled aria-describedby="sign-in-unavailable" />
                {text.remember}
              </label>
              {recoveryEnabled ? (
                <a className={styles.recoveryLink} href={`/demo/recovery?lang=${locale}`}>
                  {text.recovery}
                </a>
              ) : (
                <button type="button" disabled aria-describedby="sign-in-unavailable">
                  {text.recovery}
                </button>
              )}
            </div>

            <button className={styles.submit} type="submit" disabled={!ready}>
              {text.submit}
            </button>
          </form>

          <div className={styles.footer}>
            <span>{text.noAccount}</span>
            <button type="button" disabled aria-describedby="sign-in-unavailable">
              {text.register}
            </button>
          </div>
        </div>

        <aside className={styles.notes}>
          <p id="sign-in-sample">
            {text.sample} <bdi>{sampleEmail}</bdi> · <bdi>{samplePassword}</bdi>
          </p>
          <p id="sign-in-unavailable">
            {text.unavailable}{!recoveryEnabled && ` ${text.recoveryUnavailable}`}
          </p>
        </aside>
      </section>
    </main>
  );
}
