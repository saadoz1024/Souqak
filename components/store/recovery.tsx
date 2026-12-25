"use client";
// W013 to W015: a forgotten password. The email, the code of the mail and the new password are steps of one page, because the
// code must stay in its memory. Nothing here tells whether an address has an account.
import { useEffect, useState } from "react";
import type { Locale } from "../../lib/catalog";
import {
  askRecovery, changePassword, counted, emailFits, fieldWords, isProblem, problemWords, recoveryCode, type Doing, type Problem, type Rules,
} from "../../lib/register";
import { Card, EmailField, Links, LongCodeField, Onward, PasswordField, Press, SendAgain, SentTo, StepPage, Trouble, useStep } from "./register-steps";
import css from "./recovery.module.css";

type Step = "email" | "code" | "password" | "done";
const fields = ["email", "code", "password", "again"];

/** `begin` is for a drawing without a browser, which cannot type its way to a later step. */
export function Recovery({ lang, rules, begin = { step: "email", email: "", code: "" } }: {
  lang: Locale; rules: Rules; begin?: { step: Step; email: string; code: string };
}) {
  const [asked, go, moved] = useStep<Step>(begin.step);
  const [email, setEmail] = useState(begin.email);
  const [code, setCode] = useState(begin.code);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  /** When the last mail went out. */
  const [sent, setSent] = useState(0);
  const [done, setDone] = useState(begin.step === "done");
  /** By field: the code of the error, so that it follows the language. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [trouble, setTrouble] = useState<{ problem: Problem; doing: Doing } | null>(null);
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    // A page kept for the Back button must not keep a password or a code.
    const forget = () => { setPassword(""); setAgain(""); setCode(""); setBusy(false); };
    addEventListener("pagehide", forget);
    return () => removeEventListener("pagehide", forget);
  }, []);

  // The Back and Forward buttons can ask for a step whose code was forgotten since.
  const step: Step = done ? "done" : !email ? "email" : asked !== "email" && !recoveryCode(code) ? "code" : asked;
  const clear = () => { setErrors({}); setTrouble(null); };
  const open = (next: Step) => { clear(); if (next !== step) go(next); };
  const wrong = (found: Record<string, string>) => {
    setErrors(found);
    // The error under the field is drawn first, so that it is read together with the field.
    requestAnimationFrame(() => document.getElementById(fields.find(name => found[name]) ?? "")?.focus());
  };
  const said = (name: string) => errors[name] && fieldWords(name, errors[name], lang, rules.passwordLength);
  const correct = (name: string) => { if (errors[name]) setErrors({ ...errors, [name]: "" }); };
  const words = trouble && problemWords(trouble.problem, trouble.doing, lang);

  async function send() {
    if (busy) return;
    if (!emailFits(email)) return wrong({ email: email.trim() ? "invalid" : "required" });
    clear();
    setBusy(true);
    const answer = await askRecovery(email);
    setBusy(false);
    if (!isProblem(answer)) {
      setCode("");
      setSent(Date.now());
      return open("code");
    }
    const { fields: found } = answer.problem;
    if (found) { open("email"); wrong(found); }
    setTrouble({ problem: answer.problem, doing: "recovery" });
  }

  async function change() {
    if (busy) return;
    const found = {
      ...(!password ? { password: "required" } : password.length < rules.passwordLength && { password: "too_short" }),
      ...(!again ? { again: "required" } : again !== password && { again: "invalid" }),
    };
    if (Object.keys(found).length) return wrong(found);
    clear();
    setBusy(true);
    const answer = await changePassword({ email, code: recoveryCode(code), password });
    setBusy(false);
    if (!isProblem(answer)) {
      setPassword("");
      setAgain("");
      setCode("");
      setDone(true);
      return go("done");
    }
    // The server reads the code only together with the new password. A refused one is of no more use.
    if (answer.problem.code === "refused") { setCode(""); open("code"); }
    if (answer.problem.fields) wrong(answer.problem.fields);
    setTrouble({ problem: answer.problem, doing: "reset" });
  }

  const card = {
    email: (
      <Card key="email" moved={moved} onSubmit={send} width={264} title={t("نسيت كلمة المرور؟", "Forgot your password?")}
        lead={t("اكتب بريدك الإلكتروني لنرسل إليه رمزًا تعيّن به كلمة مرور جديدة.", "Enter your email. We send it a code for a new password.")}>
        <EmailField lang={lang} value={email} error={said("email")} onChange={value => { setEmail(value); correct("email"); }} />
        <Trouble>{rules.open ? words : problemWords({ code: "closed" }, "recovery", lang)}</Trouble>
        <Press busy={busy} disabled={!rules.open}>{busy ? t("جارٍ إرسال الرمز…", "Sending the code…") : t("إرسال الرمز", "Send the code")}</Press>
        <Links><span>{t("تذكرت كلمة المرور؟", "Remembered it?")}</span><a href="/sign-in">{t("تسجيل الدخول", "Sign in")}</a></Links>
      </Card>
    ),
    code: (
      <Card key="code" moved={moved} onSubmit={() => recoveryCode(code) ? open("password") : wrong({ code: "invalid" })} width={264}
        title={<>{t("أدخل رمز", "Enter the")} <bdi>OTP</bdi>{t("", " code")}</>}
        lead={t("سنرسل رمز OTP إلى بريدك الإلكتروني لإعادة تعيين كلمة المرور الخاصة بك.", "We will send an OTP code to your email to reset your password.")}>
        <SentTo lang={lang} email={email.trim()} onEdit={() => open("email")} />
        {/* The approved page has five boxes. The code of a recovery mail has 64 characters, so it is one field to paste into. */}
        <LongCodeField lang={lang} value={code} error={said("code")} onChange={value => { setCode(recoveryCode(value) || value); clear(); }}
          note={t("تصل الرسالة إذا كان لهذا البريد حساب لدينا، والرمز صالح لمدة 15 دقيقة.", "The mail comes if this address has an account with us. The code works for 15 minutes.")} />
        <Trouble>{words}</Trouble>
        <Press>{t("استمرار", "Continue")}</Press>
        <SendAgain lang={lang} busy={busy} sent={sent} onSend={send} />
      </Card>
    ),
    password: (
      <Card key="password" moved={moved} onSubmit={change} width={240} title={t("إنشاء كلمة مرور جديدة", "Create a new password")}
        lead={t("قم بإنشاء كلمة مرور قوية ولا تنسها مرة أخرى، حسنًا؟", "Create a strong password and do not forget it again, okay?")}>
        {/* The approved list of capitals, numbers and symbols is left out: the server asks for a length and nothing else. */}
        <PasswordField lang={lang} value={password} error={said("password")} onChange={value => { setPassword(value); correct("password"); }}
          note={t(`${counted(rules.passwordLength, "letters", lang)} على الأقل.`, `At least ${counted(rules.passwordLength, "letters", lang)}.`)} />
        <PasswordField again lang={lang} value={again} error={said("again")} onChange={value => { setAgain(value); correct("again"); }} />
        <Trouble>{words}</Trouble>
        <Press busy={busy}>{busy ? t("جارٍ الحفظ…", "Saving…") : t("تأكيد", "Confirm")}</Press>
      </Card>
    ),
    done: (
      <Card key="done" size="small" moved={moved} width={268} title={t("تم التغيير بنجاح", "Password changed")}
        lead={t("الآن يمكنك تسجيل الدخول مرة أخرى باستخدام كلمة المرور الجديدة الخاصة بك.", "You can now sign in again with your new password.")}
        picture={<img className={css.rocket} src="/design/recovery-demo/complete.webp" alt="" width="184" height="184" />}>
        <Onward href="/sign-in">{t("سجل الدخول مرة أخرى", "Sign in again")}</Onward>
      </Card>
    ),
  }[step];
  return <StepPage tinted lang={lang}>{card}</StepPage>;
}
