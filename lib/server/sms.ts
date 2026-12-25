// SMS. Server only. No SMS company is connected: a real one is one more function here and one more entry in
// integrations.ts, and its errors come from notSent() as well.
//
// The test version shows each SMS as a mail in Mailpit and sends nothing on.
//   SOUQAK_SMS=test         only while the app itself is served from this computer (SOUQAK_ORIGIN)
//   SOUQAK_SMS_URL=http://mailpit:8025   the page of Mailpit, on this computer or a neighbour in Compose
// It uses Mailpit's own way to hand over a message (POST /api/v1/send), as mailbox.ts does, and not SMTP: the
// setting is the address of the page, and so SMS works in tests without the mail block.
import { readAddress, wrongSetting, type Sms, type SmsTestSettings } from "./integrations.ts";
import { notSent } from "./outbox.ts";
import type { SendSms } from "./profile.ts";

const near = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3}|[^.:[\]]+)$/;

const isNear = (address: string) => URL.canParse(address) && near.test(new URL(address).hostname);

/** Built without calling Mailpit. `origin` is where the app is served. `limitMs` is for tests. */
export function testSms({ url }: SmsTestSettings, origin: string | undefined, limitMs: number = 5_000): Sms {
  // In a public app a real person would wait for a text that only the page of Mailpit shows.
  if (!isNear(origin ?? "")) throw wrongSetting("SOUQAK_SMS", "can be test only while SOUQAK_ORIGIN is this computer");
  const setting = "SOUQAK_SMS_URL";
  const page = readAddress(setting, url, ["http:"]);
  // The texts hold codes, so they must not leave for a server elsewhere.
  if (!near.test(page.hostname)) throw wrongSetting(setting, "must be a Mailpit on this computer or beside the app");
  if (page.username || page.password || page.search || page.hash || page.pathname !== "/") {
    throw wrongSetting(setting, "must end after the host and port");
  }
  return {
    async send(phone, text) {
      if (!/^\+\d{8,15}$/.test(phone)) throw notSent("SMS_PHONE", "refused");
      let status: number;
      try {
        const response = await fetch(page.origin + "/api/v1/send", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(limitMs),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ From: { Email: "sms@souqak.invalid", Name: "Souqak SMS" },
            To: [{ Email: phone.slice(1) + "@sms.souqak.invalid" }], Subject: "SMS " + phone, Text: text }),
        });
        await response.arrayBuffer();
        status = response.status;
      } catch (error) {
        // fetch says why only in the cause. Without a connection nothing was handed over.
        const { code } = ((error as { cause?: unknown }).cause ?? {}) as { code?: unknown };
        const away = code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN";
        throw notSent(away ? "SMS_" + code : "SMS_FAILED", away ? "later" : "unanswered");
      }
      if (status !== 200) throw notSent("SMS_" + status, status < 500 ? "refused" : "later");
    },
  };
}

/** For createPhoneCodes in profile.ts. The code stands alone at the end, so that a phone can offer to fill it in. */
export const phoneCodeSms = (sms: Sms): SendSms => (phone, code) =>
  sms.send(phone, `رمز سوقك لتأكيد رقمك. لا تشاركه مع أحد.\nYour Souqak code: ${code}`);
