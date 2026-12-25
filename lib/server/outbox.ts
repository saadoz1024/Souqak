// Sends the notices that souqak.notify() queued, by mail and SMS. Server only. The worker calls it.
//
// What is due, the pauses between tries and the quiet hours are decided in the database (the outbox
// migration). One notice at a time is claimed, and the claim is saved before anything leaves. So two
// senders never hold the same notice, and one that stops halfway leaves a notice nobody sends again.
//
// Push has no company and no sender. Its rows stay "off" in the table.
import { setTimeout as pause } from "node:timers/promises";
import type { Query } from "./db.ts";
import { wrongSetting, type Mail, type Sms } from "./integrations.ts";

/**
 * Why a message did not leave.
 *   later       it was not taken, so another try is safe
 *   refused     it was not taken and never will be
 *   unanswered  it may have been taken. Never sent again: it could arrive twice
 */
export type Outcome = "later" | "refused" | "unanswered";

/** The error of an adapter. `code` goes to the log, so it must never hold an address, a text or a setting. */
export const notSent = (code: string, outcome: Outcome) =>
  Object.assign(new Error("The message was not sent"), { code, outcome });

/**
 * Whether the app is served from this computer. `origin` is SOUQAK_ORIGIN as typed. Mail, SMS and delivery ask this before
 * they use a test company: Mailpit's page shows every message, so in an app that others reach the codes of real people
 * would stand there. A name without a dot is not enough here: others in the same network can open http://office-pc:3000.
 */
export const servedHere = (origin = "") =>
  URL.canParse(origin) && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(origin).hostname);

/** An error without an outcome counts as unanswered, because repeating it could send twice. */
const outcomeOf = (error: unknown): Outcome => {
  const { outcome } = (error ?? {}) as { outcome?: unknown };
  return outcome === "later" || outcome === "refused" ? outcome : "unanswered";
};

const codeOf = (error: unknown) => {
  const { code } = (error ?? {}) as { code?: unknown };
  return typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : "no code";
};

type Channel = "email" | "sms";
type Notice = Readonly<{
  id: number;
  claim: string;
  channel: Channel;
  address: string;
  /** Null when the person did not choose one. */
  language: "ar" | "en" | null;
  titleAr: string;
  titleEn: string;
  textAr: string;
  textEn: string;
}>;

function mailOf(notice: Notice) {
  const { address: to, language, titleAr, titleEn, textAr, textEn } = notice;
  if (language === "ar") return { to, subject: titleAr, text: textAr + "\n" };
  if (language === "en") return { to, subject: titleEn, text: textEn + "\n" };
  return { to, subject: `${titleAr} · ${titleEn}`, text: `${textAr}\n\n${textEn}\n` };
}

// One language only, because each part of an SMS costs money. Arabic until the person chooses.
const smsOf = ({ language, textAr, textEn }: Notice) =>
  language === "en" ? `Souqak: ${textEn}` : `سوقك: ${textAr}`;

// A company that is down should not use up a try of every notice that waits.
const failuresInARow = 3;

/**
 * SOUQAK_SMS_PER_DAY: the most SMS for one person in 24 hours, because each costs money. 10 without it, 0 for none.
 * A fifth is kept for safety, such as a changed password. What is over the limit stays in the app and in the mail.
 */
export function readSmsPerDay(env: Record<string, string | undefined>): number {
  const text = env.SOUQAK_SMS_PER_DAY || "10";
  if (!/^\d{1,3}$/.test(text)) throw wrongSetting("SOUQAK_SMS_PER_DAY", "must be a whole number from 0 to 999");
  return Number(text);
}

export type Sent = Readonly<{ sent: number; later: number; failed: number }>;

/**
 * `query` must run each statement in its own transaction, as Database.query does, on the login of the
 * worker. Inside one long transaction the claim would not be saved before the message leaves.
 */
export function createOutbox({ query, mail, sms, smsPerDay }: Readonly<{
  query: Query; mail: Mail | null; sms: Sms | null; smsPerDay: number;
}>) {
  async function claim(channels: readonly Channel[]): Promise<Notice | null> {
    const { rows } = await query("SELECT souqak.claim_outbox($1::text[], $2::integer) AS notice", [channels, smsPerDay]);
    return (rows[0]?.notice ?? null) as Notice | null;
  }

  // Both marks are safe to repeat. Without the mark the database ends the claim as unanswered.
  async function mark(sql: string, values: unknown[]) {
    for (let attempt = 1; ; attempt++) {
      try {
        await query(sql, values);
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await pause(attempt * 200);
      }
    }
  }

  async function send(notice: Notice): Promise<Outcome | "sent"> {
    try {
      if (notice.channel === "email") await mail!.send(mailOf(notice));
      else await sms!.send(notice.address, smsOf(notice));
    } catch (error) {
      const outcome = outcomeOf(error);
      console.error("Outbox: a notice was not sent:", notice.channel, codeOf(error), outcome);
      await mark("SELECT souqak.mark_outbox_failed($1::bigint,$2::uuid,$3)", [notice.id, notice.claim, outcome]);
      return outcome;
    }
    await mark("SELECT souqak.mark_outbox_sent($1::bigint,$2::uuid)", [notice.id, notice.claim]);
    return "sent";
  }

  return {
    /** Sends what is due, at most `most` notices. Call it again after a pause. Rejects when the database is away. */
    async sendDue({ most = 100, signal }: Readonly<{ most?: number; signal?: AbortSignal }> = {}): Promise<Sent> {
      const count = { sent: 0, later: 0, failed: 0 };
      const failures: Record<Channel, number> = { email: 0, sms: 0 };
      for (let turn = 0; turn < most && !signal?.aborted; turn++) {
        const open = ([mail && "email", sms && "sms"] as const)
          .filter(channel => channel !== null && failures[channel] < failuresInARow) as Channel[];
        if (!open.length) break;
        const notice = await claim(open);
        if (!notice) break;
        const result = await send(notice);
        failures[notice.channel] = result === "later" ? failures[notice.channel] + 1 : 0;
        count[result === "sent" || result === "later" ? result : "failed"]++;
      }
      return count;
    },
  };
}
