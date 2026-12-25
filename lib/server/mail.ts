// Mail through an SMTP server. Server only. Settings: SOUQAK_SMTP_URL and SOUQAK_MAIL_FROM (integrations.ts).
// A server on this computer or beside the app is Mailpit, which sends nothing on. It is taken only while the app itself
// is served from this computer (SOUQAK_ORIGIN).
//
// Nothing here logs. An error carries a code such as SMTP_550 and nothing the server or nodemailer said,
// because that text can quote the address, the message or the login.
//
// It speaks through nodemailer's SMTPConnection and not its transporter: only so is it known whether the
// server already had the text when a connection broke. Then the mail may have arrived and is not repeated.
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { isLocal, readAddress, wrongSetting, type Mail, type MailMessage, type MailSettings } from "./integrations.ts";
import { notSent, servedHere } from "./outbox.ts";

export type MailLimits = Readonly<{
  /** Each for the connection and for the server's greeting. */
  connectMs: number;
  /** Silence in the middle. */
  silentMs: number;
  /** One whole mail. */
  sendMs: number;
  readyMs: number;
  /** How long a yes and a no of ready() count. */
  yesMs: number;
  noMs: number;
}>;
const usual: MailLimits = { connectMs: 10_000, silentMs: 20_000, sendMs: 45_000, readyMs: 5_000,
  yesMs: 600_000, noMs: 60_000 };

// One plain address, so that no text can name a second receiver.
const plain = /^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+$/;

function readServer(value: string, origin: string | undefined) {
  const setting = "SOUQAK_SMTP_URL";
  const url = readAddress(setting, value, ["smtp:", "smtps:"]);
  const near = isLocal(url);
  if (near && !servedHere(origin)) {
    throw wrongSetting(setting, "can be on this computer or beside the app only while SOUQAK_ORIGIN is this computer");
  }
  // nodemailer would read options from there, one of which switches off the check of the certificate.
  if (url.search || url.hash || !["", "/"].includes(url.pathname)) {
    throw wrongSetting(setting, "must end after the host and port. Write special letters of the password as %XX");
  }
  if (Boolean(url.username) !== Boolean(url.password)) throw wrongSetting(setting, "needs both login and password, or none");
  const secure = url.protocol === "smtps:";
  try {
    return {
      host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || (secure ? 465 : 587), secure,
      // Without this a server, or someone in between, could ask for the password unencrypted. Nearby it crosses no
      // network that others share.
      requireTLS: !secure && !near,
      login: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : null,
    };
  } catch {
    throw wrongSetting(setting, "has a login or password with a % that is not written as %25");
  }
}

function readSender(value: string) {
  const [, name = "", inside] = /^([^<>\r\n]*)<([^<>]*)>$/.exec(value.trim()) ?? [];
  const address = inside ?? value.trim();
  if (!plain.test(address)) throw wrongSetting("SOUQAK_MAIL_FROM", "must be one address, such as Souqak <no-reply@example.com>");
  return { name: name.trim().replace(/^"(.*)"$/, "$1"), address };
}

type Failure = { code?: unknown; command?: unknown; responseCode?: unknown };

function translate(error: unknown, textLeft: boolean) {
  const { code, command, responseCode } = (error ?? {}) as Failure;
  const answer = typeof responseCode === "number" && responseCode >= 400 ? responseCode : null;
  const name = answer ?? (typeof code === "string" && /^[A-Z]{2,20}$/.test(code) ? code : "FAILED");
  // A 5xx to the login or the sender is about our settings, not about this mail. It may work later.
  const refused = answer !== null && answer >= 500 && (textLeft || command === "RCPT TO");
  return notSent("SMTP_" + name, refused ? "refused" : textLeft && answer === null ? "unanswered" : "later");
}

/** Built without calling the server. `origin` is where the app is served. `limits` is for tests. */
export function smtpMail({ url, from }: MailSettings, origin: string | undefined, limits: MailLimits = usual): Mail {
  const { login, ...server } = readServer(url, origin);
  const sender = readSender(from);

  /** Connects, signs in and hands over to `work`. The connection is closed in every case. */
  function talk(ms: number, work: (connection: SMTPConnection, done: (error?: unknown) => void) => void) {
    return new Promise<void>((resolve, reject) => {
      const connection = new SMTPConnection({ ...server, logger: false,
        dnsTimeout: limits.connectMs, connectionTimeout: limits.connectMs, greetingTimeout: limits.connectMs,
        socketTimeout: limits.silentMs });
      const done = (error?: unknown) => {
        clearTimeout(timer);
        if (error) {
          connection.close();
          reject(error);
        } else {
          connection.quit();
          resolve();
        }
      };
      const timer = setTimeout(() => done({ code: "ETIMEDOUT" }), ms);
      // Stays for the whole life of the connection: unheard, a late error would stop the process.
      connection.on("error", done);
      connection.connect(error => {
        if (error) done(error);
        else if (login && connection.allowsAuth) {
          connection.login({ credentials: login }, failed => failed ? done(failed) : work(connection, done));
        } else work(connection, done);
      });
    });
  }

  // Signing in for every guest who asks for a code could use up the login at the mail company. So all who ask share
  // one answer for a while, and only a mail that did not get through makes the next one ask again.
  let known: { answer: Promise<boolean>; until: number } | undefined;
  function ask() {
    const mine: NonNullable<typeof known> = { until: Infinity,
      answer: talk(limits.readyMs, (_, done) => done()).then(() => true, () => false).then(yes => {
        mine.until = performance.now() + (yes ? limits.yesMs : limits.noMs);
        return yes;
      }) };
    return mine;
  }

  return {
    async send({ to, subject, text, html }: MailMessage) {
      if (!plain.test(to)) throw notSent("MAIL_ADDRESS", "refused");
      let textLeft = false;
      try {
        const composed = new MailComposer({ from: sender, to: { name: "", address: to }, subject, text, html,
          disableFileAccess: true, disableUrlAccess: true }).compile();
        const content = await composed.build();
        // Read only when the server has said that it takes the text.
        const body = new Readable({ read() {
          textLeft = true;
          this.push(content);
          this.push(null);
        } });
        await talk(limits.sendMs, (connection, done) =>
          connection.send(composed.getEnvelope(), body, error => done(error ?? undefined)));
      } catch (error) {
        const failure = translate(error, textLeft);
        if (failure.outcome !== "refused") known = undefined;
        throw failure;
      }
    },
    ready() {
      if (!known || performance.now() >= known.until) known = ask();
      return known.answer;
    },
  };
}
