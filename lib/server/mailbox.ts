// Where codes for people go. Server only. No mail company is connected: the only mailbox is Mailpit on this
// computer (compose.local.yaml), which shows mails in a page and never sends them on.
//
//   SOUQAK_LOCAL_MAILBOX=http://127.0.0.1:18025   the page of Mailpit. Only an address of this computer, and only
//                                                 while the app itself is served from this computer
//   SOUQAK_CODE_DIGITS=8                          codes for a new account of 8 to 12 digits. Without it a code has
//                                                 64 characters, for a link
import { setTimeout as pause } from "node:timers/promises";
import type { Purpose } from "./account-store.ts";
import type { CodeRules } from "./auth.ts";
import type { Mail } from "./integrations.ts";

type Env = Record<string, string | undefined>;

const here = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}$/;
const wrong = (code: string, message: string) => Object.assign(new Error(message), { code });

const texts: Record<Purpose, readonly [subject: string, line: string]> = {
  confirmation: ["رمز التسجيل في سوقك · Your Souqak code", "رمز تأكيد حسابك · The code that confirms your account:"],
  recovery: ["كلمة مرور جديدة في سوقك · A new Souqak password",
    "رمز كلمة المرور الجديدة · The code for a new password:"],
};

// The answer goes out first. Otherwise the work of sending could make it slower for an address without an account.
const afterAnswerMs = 50;

/** Hands a code to the mail server of SOUQAK_SMTP_URL. */
export function codeMailbox(mail: Mail) {
  const deliver = async (recipient: string, purpose: Purpose, code: string): Promise<void> => {
    const [subject, line] = texts[purpose];
    await pause(afterAnswerMs);
    try {
      await mail.send({ to: recipient, subject, text: `${line}\n\n${code}\n` });
    } catch (error) {
      // The errors of mail.ts hold neither the address nor the code.
      console.error("The mail server did not take a mail:", (error as { code?: unknown }).code);
      throw error;
    }
  };
  return { deliver, ready: mail.ready };
}

/** Hands a code to the mailbox of this computer. Null without one. Throws when the setting points anywhere else. */
export function localMailbox(env: Env, origin: string) {
  const address = env.SOUQAK_LOCAL_MAILBOX;
  if (!address) return null;
  if (!here.test(address) || !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)) {
    throw wrong("SOUQAK_LOCAL_MAILBOX", "SOUQAK_LOCAL_MAILBOX is for an app and a mailbox on this computer only");
  }
  const deliver = async (recipient: string, purpose: Purpose, code: string): Promise<void> => {
    const [subject, line] = texts[purpose];
    await pause(afterAnswerMs);
    try {
      const response = await fetch(address + "/api/v1/send", {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(5_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ From: { Email: "no-reply@souqak.invalid", Name: "Souqak" }, To: [{ Email: recipient }],
          Subject: subject, Text: `${line}\n\n${code}\n` }),
      });
      await response.arrayBuffer();
      if (!response.ok) throw wrong(String(response.status), "Refused");
    } catch (error) {
      // Without the address and the code. fetch says why only in the cause.
      const { code: own, cause, name } = error as { code?: unknown; cause?: { code?: unknown }; name: string };
      console.error("The local mailbox did not take a mail:", own ?? cause?.code ?? name);
      throw error;
    }
  };
  /** Asked before a mail is counted, for every address alike: whether the mailbox takes mails now. */
  const ready = async (): Promise<boolean> => {
    try {
      const response = await fetch(address + "/readyz", { redirect: "manual", signal: AbortSignal.timeout(2_000) });
      await response.arrayBuffer();
      return response.ok;
    } catch {
      return false;
    }
  };
  return { deliver, ready };
}

export function readCodeRules(env: Env): CodeRules {
  const text = env.SOUQAK_CODE_DIGITS;
  if (!text) return {};
  const digits = Number(text);
  if (!/^\d{1,2}$/.test(text) || digits < 8 || digits > 12) {
    throw wrong("SOUQAK_CODE_DIGITS", "SOUQAK_CODE_DIGITS must be a number from 8 to 12");
  }
  return { digits };
}
