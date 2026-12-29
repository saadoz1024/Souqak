// Signing in and out from a page: the calls to our own routes, and what the person reads. For the browser.
import type { Locale } from "./catalog.ts";
import { forgetSeen } from "./seen-prices.ts";
import { forgetUnsaved } from "./site-unsaved.ts";

export type SignInAnswer =
  /** `code`: the password was right and the account also wants its code. `late`: that code came too long after the password. */
  | { kind: "done" | "code" | "refused" | "late" | "closed" | "failed" }
  | { kind: "wait"; ms: number };

type Send = (address: string, init: RequestInit) => Promise<Response>;

const post = (send: Send, address: string, body: unknown) => send(address, {
  method: "POST",
  credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function signIn(email: string, password: string, send: Send = fetch): Promise<SignInAnswer> {
  try {
    const response = await post(send, "/api/account/sign-in", { email, password });
    const { result, retryAfterMs } = await response.json();
    if (response.ok && (result?.next === "done" || result?.next === "code")) return { kind: result.next };
    if (response.status === 429) return { kind: "wait", ms: Number(retryAfterMs) || 60_000 };
    // 413 is a text longer than any address and password together.
    if (response.status === 401 || response.status === 413) return { kind: "refused" };
    if (response.status === 404) return { kind: "closed" };
  } catch {
    // No connection, or an answer that is not ours.
  }
  return { kind: "failed" };
}

/** The second step for an account with two-step sign-in: the 6 digits of the app, or one of the recovery codes. */
export async function sendCode(code: string, send: Send = fetch): Promise<SignInAnswer> {
  try {
    const response = await post(send, "/api/account/security/code", { code });
    const { result, retryAfterMs } = await response.json();
    if (response.ok && result?.next === "done") return { kind: "done" };
    if (response.status === 429) return { kind: "wait", ms: Number(retryAfterMs) || 60_000 };
    // 400 is a text that cannot be a code, 403 a wrong or used one.
    if (response.status === 400 || response.status === 403 || response.status === 413) return { kind: "refused" };
    if (response.status === 401) return { kind: "late" };
    if (response.status === 404) return { kind: "closed" };
  } catch {
    // No connection, or an answer that is not ours.
  }
  return { kind: "failed" };
}

/** True once the server has ended the session. */
export async function signOut(send: Send = fetch): Promise<boolean> {
  try {
    const { ok } = await post(send, "/api/account/sign-out", {});
    if (ok) {
      forgetSeen();
      forgetUnsaved();
    }
    return ok;
  } catch {
    return false;
  }
}

/** What the page says. It never tells which part was wrong, because the server does not tell either. */
export function signInWords(answer: SignInAnswer, lang: Locale, step: "password" | "code" = "password"): string {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  switch (answer.kind) {
    case "done": case "code": return "";
    case "refused": return step === "code"
      ? t("هذا الرمز غير صحيح أو استُخدم من قبل. اكتب رمزًا جديدًا.", "This code is wrong or was used before. Type a new one.")
      : t("البريد الإلكتروني أو كلمة المرور غير صحيحة. حاول مرة أخرى.", "Wrong email or password. Try again.");
    case "wait": {
      const seconds = new Intl.NumberFormat(lang === "ar" ? "ar-u-nu-latn" : "en",
        { style: "unit", unit: "second", unitDisplay: "long" }).format(Math.max(1, Math.ceil(answer.ms / 1000)));
      return t(`محاولات كثيرة. انتظر ${seconds} ثم حاول مرة أخرى.`, `Too many tries. Wait ${seconds}, then try again.`);
    }
    case "late": return t("مرّ وقت طويل على كلمة المرور. اكتبها مرة أخرى.", "Too much time has passed since your password. Enter it again.");
    case "closed": return t("تسجيل الدخول غير متاح هنا بعد.", "Signing in is not available here yet.");
    case "failed": return t("تعذّر تسجيل الدخول الآن. ما كتبته ما زال هنا، حاول مرة أخرى.",
      "Signing in did not work just now. What you typed is still here. Try again.");
  }
}

/** Where to go after signing in: a page of this app only, never another site. */
export function nextPage(value: unknown): string {
  const here = "http://here.invalid";
  if (typeof value !== "string" || !value.startsWith("/") || !URL.canParse(value, here)) return "/";
  // The browser's own reading of the address: it drops tabs and turns \ into /.
  const { origin, pathname, search, hash } = new URL(value, here);
  // Written with %2F or %73 the same addresses would end on a page that does not exist.
  let read: string;
  try { read = decodeURIComponent(pathname); } catch { return "/"; }
  if (origin !== here || /\\|\/\//.test(read) || /^\/(?:sign-in|api)(?:\/|$)/.test(read)) return "/";
  return pathname + search + hash;
}
