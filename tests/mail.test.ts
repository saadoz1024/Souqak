import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { inspect } from "node:util";
import { smtpMail, type MailLimits } from "../lib/server/mail.ts";
import type { MailMessage } from "../lib/server/integrations.ts";

const message: MailMessage = { to: "buyer@example.com", subject: "رمزك · Your code", text: "The code: 12345678\n" };
const from = "Souqak <no-reply@example.com>";
const home = "http://127.0.0.1:3000"; // Where the app is served.
const quick: MailLimits = { connectMs: 300, silentMs: 300, sendMs: 600, readyMs: 400, yesMs: 60_000, noMs: 60_000 };

/** What the server says to a command. "" says nothing, "hang up" closes. Left out: the ordinary answer. */
type Answers = Partial<Record<"greeting" | "EHLO" | "AUTH" | "MAIL" | "RCPT" | "DATA" | "text", string>>;

/** An SMTP server in this process that remembers what it was told. */
async function fakeServer(t: TestContext, answers: Answers = {}) {
  const heard: string[] = [];
  const texts: string[] = [];
  const sockets = new Set<Socket>();
  const usual = { greeting: "220 ready", EHLO: "250-fake\r\n250 AUTH PLAIN", AUTH: "235 welcome", MAIL: "250 ok",
    RCPT: "250 ok", DATA: "354 go on", text: "250 taken" };
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on("error", () => {}).on("close", () => sockets.delete(socket));
    let left = "", inText = false;
    const say = (name: keyof typeof usual) => {
      const answer = answers[name] ?? usual[name];
      if (answer === "hang up") socket.destroy();
      else if (answer) socket.write(answer + "\r\n");
    };
    say("greeting");
    socket.on("data", chunk => {
      left += chunk;
      for (;;) {
        const end = left.indexOf(inText ? "\r\n.\r\n" : "\r\n");
        if (end < 0) return;
        const line = left.slice(0, end);
        left = left.slice(end + (inText ? 5 : 2));
        if (inText) {
          inText = false;
          texts.push(line);
          say("text");
          continue;
        }
        heard.push(line);
        const word = line.split(" ")[0]!;
        if (word === "QUIT") socket.end("221 bye\r\n");
        else if (word === "DATA") {
          inText = !answers.DATA;
          say("DATA");
        } else say(word as keyof typeof usual);
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return { heard, texts, port: (server.address() as AddressInfo).port };
}

/** Sending must fail with this code and outcome, and the error must hold nothing private. */
async function fails(url: string, code: string, outcome: string, sent = message) {
  await assert.rejects(smtpMail({ url, from }, home, quick).send(sent), (error: Error & { code: string; outcome: string }) => {
    assert.deepEqual([error.code, error.outcome], [code, outcome]);
    for (const secret of ["buyer", "12345678", "Your code", "robot", "s3cret", "no-reply", "127.0.0.1"])
      assert.ok(!inspect(error, { depth: 9, showHidden: true }).includes(secret), `${secret} is in the error`);
    return true;
  });
}

/** Everything written to the console while `work` runs. */
async function logged(t: TestContext, work: () => Promise<unknown>) {
  const lines: string[] = [];
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const mocks = names.map(name => t.mock.method(console, name, (...parts: unknown[]) => { lines.push(inspect(parts)); }));
  try {
    await work();
  } finally {
    for (const mock of mocks) mock.mock.restore();
  }
  return lines;
}

test("a mail reaches the server whole, after signing in with the login from the address", async t => {
  const server = await fakeServer(t);
  const mail = smtpMail({ url: `smtp://robot%40example.com:s3cret%2F%25@127.0.0.1:${server.port}`, from }, home, quick);
  assert.deepEqual(await logged(t, () => mail.send({ ...message, html: "<b>Hello</b>" })), []);
  const login = server.heard.find(line => line.startsWith("AUTH PLAIN"))!;
  assert.equal(Buffer.from(login.split(" ")[2]!, "base64").toString(), "\0robot@example.com\0s3cret/%");
  assert.ok(server.heard.some(line => line.startsWith("MAIL FROM:<no-reply@example.com>")));
  assert.deepEqual(server.heard.filter(line => line.startsWith("RCPT")), ["RCPT TO:<buyer@example.com>"]);
  const [text] = server.texts;
  assert.match(text!, /^From: Souqak <no-reply@example\.com>$/m);
  assert.match(text!, /^To: buyer@example\.com\r$/m);
  assert.match(text!, /The code: 12345678/);
  assert.match(text!, /<b>Hello<\/b>/);
  assert.match(text!, /^Subject: =\?UTF-8\?/m);
});

test("what the server says decides whether another try is safe", async t => {
  for (const [name, answers, code, outcome] of [
    ["a full mailbox", { RCPT: "452 buyer@example.com is full" }, "SMTP_452", "later"],
    ["an unknown address", { RCPT: "550 no buyer@example.com here" }, "SMTP_550", "refused"],
    ["a sender that is not allowed is our setting", { MAIL: "550 not no-reply" }, "SMTP_550", "later"],
    ["a wrong password is our setting", { AUTH: "535 wrong s3cret" }, "SMTP_535", "later"],
    ["a text that is refused", { text: "554 looks like spam: 12345678" }, "SMTP_554", "refused"],
    ["a text for later", { text: "451 try again" }, "SMTP_451", "later"],
    ["closed before the text", { RCPT: "hang up" }, "SMTP_ECONNECTION", "later"],
    ["silent from the start", { greeting: "" }, "SMTP_ETIMEDOUT", "later"],
    ["closed after the text", { text: "hang up" }, "SMTP_ECONNECTION", "unanswered"],
    ["silent after the text", { text: "" }, "SMTP_ETIMEDOUT", "unanswered"],
  ] as const) await t.test(name, async t => {
    const server = await fakeServer(t, answers);
    const url = `smtp://robot:s3cret@127.0.0.1:${server.port}`;
    assert.deepEqual(await logged(t, () => fails(url, code, outcome)), []);
  });
});

test("a server that keeps talking without an end is left after the time for one mail", async t => {
  const server = await fakeServer(t, { text: "" });
  const mail = smtpMail({ url: `smtp://127.0.0.1:${server.port}`, from }, home, { ...quick, silentMs: 60_000 });
  const start = Date.now();
  await assert.rejects(mail.send(message), { code: "SMTP_ETIMEDOUT", outcome: "unanswered" });
  assert.ok(Date.now() - start < 3_000);
});

test("one mail has one receiver, whatever stands in the address", async t => {
  const server = await fakeServer(t);
  const url = `smtp://127.0.0.1:${server.port}`;
  for (const to of ["", "nobody", "a@example.com, b@example.com", "A <a@example.com>", "a@example.com\r\nBcc: b@example.com"])
    await fails(url, "MAIL_ADDRESS", "refused", { ...message, to });
  assert.equal(server.heard.length, 0);
  await smtpMail({ url, from }, home, quick).send({ ...message, subject: "Hello\r\nBcc: other@example.com" });
  assert.equal(server.heard.filter(line => line.startsWith("RCPT")).length, 1);
  assert.doesNotMatch(server.texts[0]!, /^Bcc:/m);
});

test("ready says whether the server takes mails, and never rejects", async t => {
  const ready = async (answers: Answers) =>
    smtpMail({ url: `smtp://robot:s3cret@127.0.0.1:${(await fakeServer(t, answers)).port}`, from }, home, quick).ready();
  assert.equal(await ready({}), true);
  assert.equal(await ready({ AUTH: "535 no" }), false);
  assert.equal(await ready({ greeting: "" }), false);
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  const { port } = closed.address() as AddressInfo;
  await new Promise(resolve => closed.close(resolve));
  assert.equal(await smtpMail({ url: `smtp://127.0.0.1:${port}`, from }, home, quick).ready(), false);
  await fails(`smtp://127.0.0.1:${port}`, "SMTP_ESOCKET", "later");
});

test("all who ask share one sign-in for a while, and only a mail that did not get through asks again", async t => {
  const start = async (answers: Answers, limits = quick) => {
    const { heard, port } = await fakeServer(t, answers);
    return { mail: smtpMail({ url: `smtp://robot:s3cret@127.0.0.1:${port}`, from }, home, limits),
      logins: () => heard.filter(line => line.startsWith("AUTH")).length };
  };
  const good = await start({});
  assert.deepEqual(await Promise.all(Array.from({ length: 20 }, () => good.mail.ready())), Array(20).fill(true));
  assert.equal(await good.mail.ready(), true);
  assert.equal(good.logins(), 1);

  const away = await start({ AUTH: "535 no" }, { ...quick, noMs: 150 });
  for (let n = 0; n < 5; n++) assert.equal(await away.mail.ready(), false);
  assert.equal(away.logins(), 1, "a server that is away is not asked by every guest either");
  await pause(200);
  await away.mail.ready();
  assert.equal(away.logins(), 2, "it may be back");

  const full = await start({ MAIL: "451 later" });
  await full.mail.ready();
  await assert.rejects(full.mail.send({ to: "buyer@example.com", subject: "Hello", text: "Hello" }));
  await full.mail.ready();
  assert.equal(full.logins(), 3, "one for the mail and one to ask again");
});

test("a wrong setting stops the start, names the setting and repeats nothing", () => {
  const refuses = (url: string, sender: string, code: string) =>
    assert.throws(() => smtpMail({ url, from: sender }, home), (error: Error & { code: string }) => {
      assert.equal(error.code, code);
      for (const part of ["robot", "s3cret", "mail.example.com", "other"])
        assert.ok(!inspect(error).split("\n    at ")[0]!.includes(part), `${part} is in: ${error.message}`);
      return true;
    });
  for (const url of ["s3cret", "http://robot:s3cret@mail.example.com", "smtp://robot@mail.example.com",
    "smtps://robot:s3cret%@mail.example.com", "smtps://robot:s3cret@mail.example.com/?tls.rejectUnauthorized=false",
    "smtps://robot:s3cret@mail.example.com/other"]) refuses(url, from, "SOUQAK_SMTP_URL");
  for (const sender of ["other", "other@example.com, robot@example.com", "Other <other>", "a\nb <other@example.com>"])
    refuses("smtps://robot:s3cret@mail.example.com", sender, "SOUQAK_MAIL_FROM");
  for (const sender of ["no-reply@example.com", '"Souqak" <no-reply@example.com>'])
    smtpMail({ url: "smtps://robot:s3cret@mail.example.com", from: sender }, home);
});

test("a public app cannot start with a mailbox nearby, whose page shows the codes of real people", () => {
  const elsewhere = [undefined, "", "https://souqak.example.com", "http://192.168.1.4:3000", "https://127.example.com",
    "http://[2001:db8::1]:3000", "http://office-pc:3000", "https://office-pc"];
  for (const url of ["smtp://mailpit:1025", "smtp://localhost:1025", "smtp://127.0.0.1:1025", "smtp://[::1]:1025", "smtps://mailpit"]) {
    for (const origin of ["http://localhost:3000", home, "http://[::1]:3000"]) smtpMail({ url, from }, origin);
    for (const origin of elsewhere)
      assert.throws(() => smtpMail({ url, from }, origin), { code: "SOUQAK_SMTP_URL" }, `${url} for ${origin}`);
  }
  for (const origin of elsewhere) smtpMail({ url: "smtps://robot:s3cret@mail.example.com", from }, origin); // A real one.
});
