// A new account and a forgotten password, through the routes, on embedded PostgreSQL with the app's limited login.
// The mailbox is a small server on this computer that takes what Mailpit takes. Synthetic people only.
// Run with: node --test tests/registration.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, afterEach, test } from "node:test";
import { guarded, signIn } from "../lib/server/account.ts";
import { leastPassword, limits } from "../lib/server/auth.ts";
import { localMailbox, readCodeRules } from "../lib/server/mailbox.ts";
import { confirmRegistration, register, registrationRules, requestRecovery, resetPassword } from "../lib/server/registration.ts";
import { createAccounts } from "../lib/server/request.ts";
import { createAccountSecurity } from "../lib/server/security.ts";
import { openSecurityDatabase } from "./fixtures/security-database.mjs";

const origin = "http://127.0.0.1:3000";
const inbox = [];
let refuses = false;
const mailpit = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  if (!refuses) inbox.push({ path: request.url, ...JSON.parse(body) });
  response.writeHead(refuses ? 500 : 200).end("{}");
}).listen(0, "127.0.0.1");
await once(mailpit, "listening");
const mailAddress = `http://127.0.0.1:${mailpit.address().port}`;
after(() => mailpit.close());

const opened = await openSecurityDatabase();
after(() => opened.close());

let time = Date.now();
const work = [];
const shop = codes => createAccounts(opened.database, { origin, addressHeader: "x-caller" }, {
  mail: codes,
  security: createAccountSecurity({ database: opened.database, clock: () => time, codes,
    deliver: localMailbox({ SOUQAK_LOCAL_MAILBOX: mailAddress }, origin),
    contactInbox: () => { throw Error("not used"); }, background: job => { work.push(job); } }),
});
const long = shop({}), short = shop({ digits: 6 });
const closedShop = createAccounts(opened.database, { origin }, { security: long.security });

process.env.SOUQAK_REGISTRATION = "1";
afterEach(() => {
  process.env.SOUQAK_REGISTRATION = "1";
  delete process.env.SOUQAK_PASSWORD_LENGTH;
  refuses = false;
});

let callers = 0;
async function send(parts, step, body, { from = `198.51.100.${++callers % 250}`, method = "POST", headers = {} } = {}) {
  const response = await guarded(parts, method, step)(new Request(origin + "/api/account", { method,
    headers: { host: "127.0.0.1:3000", "x-caller": from, ...(method === "POST" && { origin, "content-type": "application/json" }), ...headers },
    body: method === "POST" ? JSON.stringify(body) : undefined }));
  while (work.length) await work.shift();
  return { status: response.status, cookies: response.headers.getSetCookie(), ...await response.json() };
}
const person = () => ({ email: `${randomUUID()}@example.invalid`, password: randomBytes(12).toString("hex") });
const mailsTo = email => inbox.filter(({ To }) => To[0].Email === email);
const codeIn = ({ Text }) => Text.trim().split("\n").at(-1);
const accounts = async () => Number((await opened.as(null, "SELECT count(*) AS n FROM auth_private.accounts"))[0].n);

async function registered(parts = long) {
  const who = person();
  const { result } = await send(parts, register, who);
  const code = codeIn(mailsTo(who.email)[0]);
  assert.equal((await send(parts, confirmRegistration, { code, password: who.password, ...(result.ticket && { ticket: result.ticket }) })).status, 200);
  return who;
}

test("closed for every value but 1, and without a mailbox: nothing is read, saved or sent", async () => {
  const before = await accounts(), who = person();
  const steps = [[register, who], [confirmRegistration, { code: "a".repeat(64), password: who.password }],
    [requestRecovery, { email: who.email }], [resetPassword, { code: "a".repeat(64), password: who.password }]];
  for (const value of [undefined, "", "0", "true", "1 "]) {
    if (value === undefined) delete process.env.SOUQAK_REGISTRATION; else process.env.SOUQAK_REGISTRATION = value;
    for (const [step, body] of steps) {
      const { status, error } = await send(long, step, body);
      assert.deepEqual([status, error], [503, "registration_closed"], `${step.name} ${value}`);
    }
    assert.equal((await send(long, registrationRules, null, { method: "GET" })).result.open, false);
  }
  process.env.SOUQAK_REGISTRATION = "1";
  for (const [step, body] of steps) assert.equal((await send(closedShop, step, body)).error, "registration_closed", "no mailbox");
  assert.equal((await send(closedShop, registrationRules, null, { method: "GET" })).result.open, false);
  assert.deepEqual([await accounts(), inbox.length], [before, 0]);
});

test("the mailbox can only be on this computer, and the settings are checked", async () => {
  assert.equal(localMailbox({}, origin), null);
  for (const address of ["https://mail.example", "http://mail.example:18025", "http://127.0.0.1:18025/x", "http://127.0.0.1:18025@mail.example",
    "http://127.0.0.1.mail.example:18025", "http://10.0.0.1:18025"])
    assert.throws(() => localMailbox({ SOUQAK_LOCAL_MAILBOX: address }, origin), { code: "SOUQAK_LOCAL_MAILBOX" }, address);
  assert.throws(() => localMailbox({ SOUQAK_LOCAL_MAILBOX: mailAddress }, "https://shop.example"), { code: "SOUQAK_LOCAL_MAILBOX" });
  assert.deepEqual([readCodeRules({}), readCodeRules({ SOUQAK_CODE_DIGITS: "8" })], [{}, { digits: 8 }]);
  for (const digits of ["5", "13", "six", "-6", "6.5"]) assert.throws(() => readCodeRules({ SOUQAK_CODE_DIGITS: digits }), { code: "SOUQAK_CODE_DIGITS" });
  assert.equal(leastPassword({}), 12);
  for (const length of ["7", "65", "x", "1e1"]) assert.throws(() => leastPassword({ SOUQAK_PASSWORD_LENGTH: length }), { code: "SOUQAK_PASSWORD_LENGTH" });
});

test("register, read the mail, confirm, sign in", async () => {
  const who = person();
  assert.deepEqual((await send(long, registrationRules, null, { method: "GET" })).result, { open: true, passwordLength: 12, codeDigits: null });
  assert.deepEqual((await send(long, register, who)).result, { next: "confirm" });
  const [mail, ...more] = mailsTo(who.email);
  assert.deepEqual([mail.path, mail.From.Email, more.length], ["/api/v1/send", "no-reply@souqak.invalid", 0]);
  const code = codeIn(mail);
  assert.match(code, /^[a-f0-9]{64}$/);
  assert.equal((await send(long, signIn, who)).status, 401, "not before the yes from the mailbox");
  assert.equal((await send(long, confirmRegistration, { code, password: "another password" })).status, 401, "a stranger's password");
  assert.deepEqual((await send(long, confirmRegistration, { code, password: who.password })).result, { next: "sign-in" });
  assert.equal((await send(long, confirmRegistration, { code, password: who.password })).status, 401, "once");
  assert.deepEqual((await send(long, signIn, who)).result, { next: "done" });
});

test("a taken address gets the same answer and no mail", async () => {
  for (const parts of [long, short]) {
    const who = await registered(parts), sent = inbox.length;
    const again = await send(parts, register, { email: who.email.toUpperCase(), password: "a different password" });
    const fresh = await send(parts, register, person());
    assert.equal(inbox.length, sent + 1, "only the new address");
    const shape = ({ result, status }) => [status, result.next, typeof result.ticket, result.ticket?.length];
    assert.deepEqual(shape(again), shape(fresh));
    assert.deepEqual((await send(parts, signIn, who)).result, { next: "done" }, "the old password still works");
  }
});

test("what was typed is checked before anything is sent", async () => {
  const sent = inbox.length;
  const { status, fields } = await send(long, register, { email: "nobody", password: "short" });
  assert.deepEqual([status, fields], [400, { email: "invalid", password: "too_short" }]);
  assert.deepEqual((await send(long, register, { ...person(), role: "staff" })).fields, { role: "not_supported" });
  assert.deepEqual((await send(long, requestRecovery, { email: "nobody" })).fields, { email: "invalid" });
  assert.deepEqual((await send(long, resetPassword, { code: "a".repeat(64), password: "short" })).fields, { password: "too_short" });
  assert.equal((await send(long, register, person(), { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal(inbox.length, sent);
});

test("short codes: only with the ticket of the same registration, and only a few tries", async () => {
  const who = person();
  assert.equal((await send(short, registrationRules, null, { method: "GET" })).result.codeDigits, 6);
  const { result: { ticket } } = await send(short, register, who);
  const code = codeIn(mailsTo(who.email)[0]);
  assert.match(code, /^\d{6}$/);
  assert.deepEqual((await send(short, confirmRegistration, { code, password: who.password })).fields, { ticket: "required" });
  const { result: other } = await send(short, register, person());
  assert.equal((await send(short, confirmRegistration, { code, password: who.password, ticket: other.ticket })).status, 401, "another ticket");
  assert.equal((await send(short, confirmRegistration, { code, password: who.password, ticket })).status, 200);

  // A stranger registers somebody's address and guesses. Every caller and every minute counts together.
  const target = person();
  const { result: mine } = await send(short, register, target);
  const right = codeIn(mailsTo(target.email)[0]);
  const wrong = String((Number(right) + 1) % 1e6).padStart(6, "0");
  const guess = value => send(short, confirmRegistration, { code: value, password: target.password, ticket: mine.ticket });
  for (let n = 0; n < limits.shortCodeTries; n++) {
    assert.equal((await guess(wrong)).status, 401, `try ${n}`);
    if (n % 4 === 3) time += limits.windowMs + 1;
  }
  time += limits.windowMs + 1;
  assert.deepEqual([(await guess(right)).status, (await guess(right)).error], [429, "too_many"], "the right code comes too late");
});

test("one address gets only a few mails an hour, and the answer does not change", async () => {
  const { email } = person();
  for (let n = 0; n < limits.confirmationMails + 3; n++) {
    assert.deepEqual((await send(long, register, { email, password: "a long password" })).result, { next: "confirm" });
    if (n % 4 === 3) time += limits.windowMs + 1;
  }
  assert.equal(mailsTo(email).length, limits.confirmationMails);
  time += limits.confirmationMs;
  await send(long, register, { email, password: "a long password" });
  assert.equal(mailsTo(email).length, limits.confirmationMails + 1);
});

test("a forgotten password: always the long code, once, and every session ends", async () => {
  const who = await registered(short);
  const session = (await send(short, signIn, who)).cookies[0].split(";")[0];
  const signedIn = async () => !!(await short.who.person(new Headers({ cookie: session })));
  assert.ok(await signedIn());
  const known = await send(short, requestRecovery, { email: who.email });
  const unknown = await send(short, requestRecovery, person().email ? { email: person().email } : {});
  assert.deepEqual([known.status, known.result], [unknown.status, unknown.result]);
  const code = codeIn(mailsTo(who.email).at(-1));
  assert.match(code, /^[a-f0-9]{64}$/);
  const password = "a completely new one";
  const done = await send(short, resetPassword, { code, password });
  assert.deepEqual(done.result, { next: "sign-in" });
  assert.match(done.cookies[0], /^souqak-device-3000=/);
  assert.equal(await signedIn(), false);
  assert.equal((await send(short, resetPassword, { code, password })).status, 401, "once");
  assert.equal((await send(short, signIn, who)).status, 401);
  assert.deepEqual((await send(short, signIn, { email: who.email, password })).result, { next: "done" });
});

test("a longer or shorter password by the setting, and nobody is locked out by a change of it", async () => {
  process.env.SOUQAK_PASSWORD_LENGTH = "8";
  const who = { ...person(), password: "8 signs!" };
  assert.equal((await send(long, register, { ...who, password: "7 signs" })).fields.password, "too_short");
  assert.deepEqual((await send(long, register, who)).result, { next: "confirm" });
  const code = codeIn(mailsTo(who.email)[0]);
  process.env.SOUQAK_PASSWORD_LENGTH = "16";
  assert.equal((await send(long, confirmRegistration, { code, password: who.password })).status, 200);
  assert.deepEqual((await send(long, signIn, who)).result, { next: "done" });
  assert.equal((await send(long, register, { ...person(), password: "fifteen letters" })).fields.password, "too_short");
});

test("a mailbox that fails: the same answer, no code is kept, and the log names nobody", async t => {
  const said = t.mock.method(console, "error", () => {});
  const who = person(), before = await accounts();
  refuses = true;
  assert.deepEqual((await send(long, register, who)).result, { next: "confirm" });
  assert.equal(await accounts(), before);
  const lines = JSON.stringify(said.mock.calls.map(call => call.arguments));
  assert.match(lines, /500/);
  assert.ok(!lines.includes(who.email) && !lines.includes(who.password));
});
