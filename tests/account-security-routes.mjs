// Password change, two-step sign-in and own sessions through the routes and the server, on embedded
// PostgreSQL and through the app's one limited login.
// Run with: node --test tests/account-security-routes.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { guarded, signIn, signOut, whoAmI } from "../lib/server/account.ts";
import { limits } from "../lib/server/auth.ts";
import { createAccounts } from "../lib/server/request.ts";
import * as http from "../lib/server/security-http.ts";
import { createAccountSecurity, securityLimits } from "../lib/server/security.ts";
import { appCode } from "../lib/server/two-step.ts";
import { openSecurityDatabase } from "./fixtures/security-database.mjs";

const origin = "https://shop.example";
const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
const halfMinute = 30_000;

const opened = await openSecurityDatabase();
const { database, as, notices } = opened;
after(() => opened.close());

let time = Date.now();
const tick = ms => { time += ms; };
const sent = [];
const serverKey = randomBytes(32);
const serve = (over = {}) => createAccounts(database, { origin, addressHeader: "x-caller" }, {
  security: createAccountSecurity({
    database, key: serverKey, clock: () => time,
    deliver: (_to, _purpose, code) => { sent.push(code); }, contactInbox: (_to, code) => { sent.push(code); }, ...over,
  }),
});
const shop = serve();
const auth = shop.authFor(new Headers());

const routes = {
  signIn: ["POST", signIn], signOut: ["POST", signOut], whoAmI: ["GET", whoAmI], page: ["GET", http.securityPage],
  code: ["POST", http.finishSignIn], password: ["POST", http.changePassword], begin: ["POST", http.beginTwoStep],
  confirm: ["POST", http.confirmTwoStep], off: ["POST", http.endTwoStep], codes: ["POST", http.renewRecoveryCodes],
  end: ["POST", http.endSessions],
};
const bodies = {
  code: { code: "123456" }, password: { password: "x".repeat(12), newPassword: "y".repeat(12) }, begin: { password: "x".repeat(12) },
  confirm: { code: "123456" }, off: { password: "x".repeat(12), code: "123456" }, codes: { password: "x".repeat(12), code: "123456" },
  end: { end: "all" },
};

let callers = 0;
const accountOf = async cookie => (cookie && (await shop.who.person(new Headers({ cookie })))?.accountId) || undefined;
/** A browser: it keeps the cookie that an answer sets, and sends our origin and the account its page was opened for. */
function browser({ agent = chrome, from = `198.51.100.${++callers}`, parts = shop, cookie = "" } = {}) {
  return {
    cookie,
    get headers() { return new Headers(this.cookie ? { cookie: this.cookie } : {}); },
    get session() { return this.cookie.split("=")[1]; },
    async send(route, body, headers = {}) {
      const [method, step] = routes[route];
      const write = method === "POST";
      const account = write && await accountOf(this.cookie);
      const response = await guarded(parts, method, step)(new Request(origin + "/api/account/security", {
        method,
        headers: { host: "shop.example", "user-agent": agent, "x-caller": from,
          ...(write && { origin, "content-type": "application/json" }), ...(this.cookie && { cookie: this.cookie }),
          ...(account && { "x-souqak-account": account }), ...headers },
        body: write ? JSON.stringify(body ?? {}) : undefined,
      }));
      const set = response.headers.get("set-cookie");
      if (set) this.cookie = set.includes("Max-Age=0") ? "" : set.split(";")[0];
      const answer = await response.json();
      return { status: response.status, set, retry: response.headers.get("retry-after"), body: answer, result: answer.result };
    },
  };
}

const fresh = () => randomBytes(12).toString("hex");
const address = () => fresh() + "@example.invalid";

/** Registered and confirmed, not signed in. */
async function person() {
  const known = { email: address(), password: fresh() };
  assert.ok((await auth.register(known.email, known.password)).ok);
  assert.ok((await auth.confirm(sent.at(-1), known.password)).ok);
  return known;
}
async function signedIn(known, options) {
  const own = browser(options);
  const { status, result } = await own.send("signIn", { email: known.email, password: known.password });
  assert.deepEqual([status, result], [200, { next: "done" }]);
  return own;
}
const idOf = async own => (await shop.who.person(own.headers))?.accountId;
const lines = async id => (await as(null,
  "SELECT event, detail, device FROM auth_private.history WHERE account_id = $1 ORDER BY id", [id]))
  .map(line => [line.event, line.detail].filter(Boolean).join(" "));

/** What an authenticator app does with the secret from the screen. */
function authenticator(secret) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map(letter => letters.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const at = moment => appCode(bytes, Math.floor(moment / halfMinute));
  return {
    code: () => at(time),
    // Not the code of this half minute, nor of the one before or after.
    wrong() {
      const right = [-2, -1, 0, 1, 2].map(steps => at(time + steps * halfMinute));
      return ["000000", "111111", "222222", "333333", "444444", "555555"].find(code => !right.includes(code));
    },
  };
}
async function withTwoStep() {
  const known = await person();
  const own = await signedIn(known);
  const { result: { secret } } = await own.send("begin", { password: known.password });
  const app = authenticator(secret);
  const { result: { recoveryCodes } } = await own.send("confirm", { code: app.code() });
  tick(halfMinute);
  return { ...known, own, app, secret, recoveryCodes, id: await idOf(own) };
}
async function waiting(known, options) {
  const other = browser(options);
  assert.deepEqual((await other.send("signIn", { email: known.email, password: known.password })).result, { next: "code" });
  return other;
}

test("a new password keeps this browser signed in and ends all others", async () => {
  const known = await person();
  const [own, other] = [await signedIn(known), await signedIn(known, { agent: iphone })];
  const id = await idOf(own);
  const next = fresh();

  const wrong = await own.send("password", { password: fresh(), newPassword: next });
  assert.deepEqual([wrong.status, wrong.set, wrong.body], [403, null, { error: "wrong", field: "password" }]);
  for (const [newPassword, error] of [["short", "too_short"], ["x".repeat(257), "too_long"], ["\ud800".repeat(12), "invalid"],
    [known.password, "same"]]) {
    const refused = await own.send("password", { password: known.password, newPassword });
    assert.deepEqual([refused.status, refused.body], [400, { error: "invalid", fields: { newPassword: error } }]);
  }
  assert.ok(await idOf(other), "nothing has changed yet");

  const before = own.cookie;
  const done = await own.send("password", { password: known.password, newPassword: next });
  assert.deepEqual([done.status, done.result], [200, { next: "done" }], "the new session is only in the cookie");
  assert.match(done.set, /^__Host-souqak-session=[a-f0-9]{64}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(await idOf(own), id);
  assert.equal(await idOf(other), undefined);

  // The second click of a double click carries the cookie from before. It must not take the new one away.
  const second = await browser({ cookie: before }).send("password", { password: known.password, newPassword: next });
  assert.deepEqual([second.status, second.set, second.body], [401, null, { error: "signed_out" }]);
  assert.equal(await idOf(own), id);

  assert.equal((await browser().send("signIn", known)).status, 401);
  await signedIn({ ...known, password: next });
  assert.deepEqual(await lines(id), ["signed_in", "signed_in", "password_changed", "signed_in"]);
  assert.deepEqual((await notices(id)).map(notice => notice.kind), ["account.sign-in.new", "account.password.changed"]);
});

test("two-step from the first secret to a sign-in with a code", async () => {
  const known = await person();
  const own = await signedIn(known);
  assert.deepEqual((await own.send("begin", { password: fresh() })).body, { error: "wrong", field: "password" });
  assert.deepEqual((await own.send("confirm", { code: "123456" })).body, { error: "off" });
  const begun = await own.send("begin", { password: known.password });
  assert.equal(begun.status, 200);
  const { next, secret, link, expiresAt } = begun.result;
  assert.equal(next, "done");
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(link, `otpauth://totp/Souqak?secret=${secret}&issuer=Souqak&algorithm=SHA1&digits=6&period=30`);
  assert.equal(expiresAt, new Date(time + securityLimits.setupMs).toISOString());
  await signedIn(known);

  const app = authenticator(secret);
  assert.deepEqual((await own.send("confirm", { code: app.wrong() })).body, { error: "wrong", field: "code" });
  for (const code of ["12345", "abcdef", "ABCDEFGHJK"])
    assert.deepEqual((await own.send("confirm", { code })).body, { error: "invalid", fields: { code: "invalid" } });
  const { status, result } = await own.send("confirm", { code: app.code() });
  assert.equal(status, 200);
  assert.equal(new Set(result.recoveryCodes).size, 10);
  for (const code of result.recoveryCodes) assert.match(code, /^[2-9A-HJ-NP-Z]{10}$/);
  assert.deepEqual((await own.send("confirm", { code: app.code() })).body, { error: "on" });
  assert.deepEqual((await own.send("begin", { password: known.password })).body, { error: "on" });

  // The right password alone opens nothing, and the code that turned it on is used up.
  const phone = await waiting(known, { agent: iphone });
  const held = phone.cookie;
  assert.equal(await idOf(phone), undefined);
  assert.deepEqual([(await phone.send("whoAmI")).status, (await phone.send("page")).status], [401, 401]);
  assert.deepEqual((await phone.send("code", { code: app.code() })).body, { error: "wrong", field: "code" });
  tick(halfMinute);
  // Typed on an Arabic keyboard, with a space and a direction mark.
  const typed = "\u200f" + app.code().replace(/(...)/, "$1 ").replace(/[0-9]/g, digit => "٠١٢٣٤٥٦٧٨٩"[digit]);
  const finished = await phone.send("code", { code: typed });
  assert.deepEqual([finished.status, finished.result], [200, { next: "done" }]);
  assert.notEqual(phone.cookie, held);
  assert.equal(await idOf(phone), await idOf(own));
  const second = await browser({ cookie: held }).send("code", { code: app.code() });
  assert.deepEqual([second.status, second.set], [401, null], "a double click keeps the new cookie");
  assert.deepEqual((await lines(await idOf(own))).slice(2), ["two_step_on", "signed_in"]);
});

test("a recovery code signs in once", async () => {
  const known = await withTwoStep();
  const [code] = known.recoveryCodes;
  const first = await waiting(known);
  assert.equal((await first.send("code", { code: `${code.slice(0, 5).toLowerCase()}-${code.slice(5)}` })).status, 200);
  assert.equal(await idOf(first), known.id);
  const again = await waiting(known);
  assert.deepEqual((await again.send("code", { code })).body, { error: "wrong", field: "code" });
  assert.equal((await known.own.send("page")).result.twoStep.recoveryCodesLeft, 9);
});

test("a right password waits ten minutes for its code", async () => {
  const known = await withTwoStep();
  const late = await waiting(known);
  tick(securityLimits.codeMs);
  assert.deepEqual((await late.send("code", { code: known.app.code() })).body, { error: "signed_out" });
  assert.equal((await browser().send("code", { code: "123456" })).status, 401, "no cookie at all");
  assert.equal((await known.own.send("code", { code: known.app.code() })).status, 401, "already signed in");
  assert.equal(await idOf(known.own), known.id);
});

test("two-step ends only with the password and a code", async () => {
  const known = await withTwoStep();
  const { own, app, password } = known;
  const wrongPassword = { password: fresh(), code: app.code() };
  const wrongCode = { password, code: app.wrong() };
  for (const route of ["off", "codes"]) {
    assert.deepEqual((await own.send(route, wrongPassword)).body, { error: "wrong", field: "password" });
    assert.deepEqual((await own.send(route, wrongCode)).body, { error: "wrong", field: "code" });
    assert.deepEqual((await own.send(route, { password })).body, { error: "invalid", fields: { code: "required" } });
  }
  assert.equal((await own.send("page")).result.twoStep.on, true);

  const renewed = (await own.send("codes", { password, code: app.code() })).result.recoveryCodes;
  assert.equal(renewed.length, 10);
  assert.deepEqual((await own.send("off", { password, code: known.recoveryCodes[0] })).body, { error: "wrong", field: "code" });
  const off = await own.send("off", { password, code: renewed[0] });
  assert.deepEqual([off.status, off.result], [200, { next: "done" }]);
  assert.deepEqual((await own.send("off", { password, code: renewed[1] })).body, { error: "off" });
  await signedIn(known);
  assert.deepEqual((await lines(known.id)).filter(line => line !== "signed_in"),
    ["two_step_on", "recovery_codes_renewed", "recovery_code_used 9", "two_step_off"]);
});

test("the page lists the own sessions, and they end one by one or together", async () => {
  const known = await person();
  const [own, phone, stranger] = [await signedIn(known), await signedIn(known, { agent: iphone }), await signedIn(await person())];
  const { status, result } = await own.send("page");
  assert.equal(status, 200);
  assert.deepEqual(result.twoStep, { on: false, since: null, recoveryCodesLeft: 0, available: true });
  assert.equal(result.passwordChangedAt, null);
  assert.deepEqual(result.sessions.map(item => [item.device, item.current]), [["chrome/windows", true], ["safari/ios", false]]);
  assert.deepEqual(result.history.map(line => [line.event, line.device]), [["signed_in", "safari/ios"], ["signed_in", "chrome/windows"]]);
  assert.match(result.history[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

  const foreign = (await stranger.send("page")).result.sessions[0].id;
  for (const end of [foreign, randomUUID()])
    assert.deepEqual((await own.send("end", { end })).result, { next: "done", ended: 0 });
  assert.ok(await idOf(stranger));
  assert.deepEqual((await own.send("end", { end: "' OR true --" })).body, { error: "invalid", fields: { end: "invalid" } });
  assert.deepEqual((await own.send("end", { end: result.sessions[1].id })).result, { next: "done", ended: 1 });
  assert.deepEqual([await idOf(phone), Boolean(await idOf(own))], [undefined, true]);

  const third = await signedIn(known);
  assert.deepEqual((await own.send("end", { end: "others" })).result, { next: "done", ended: 1 });
  assert.equal(await idOf(third), undefined);
  const all = await own.send("end", { end: "all" });
  assert.deepEqual(all.result, { next: "sign-in", ended: 1 });
  assert.match(all.set, /^__Host-souqak-session=; .*Max-Age=0/);
  assert.ok(await idOf(stranger));
});

test("nobody gets in without an open session of our own pages", async () => {
  const known = await withTwoStep();
  const held = await waiting(known);
  const made = browser({ cookie: "__Host-souqak-session=" + "0".repeat(64) });
  const { cookie } = known.own;
  for (const [route, body] of [["page"], ...Object.entries(bodies).filter(([name]) => name !== "code")]) {
    for (const [who, asker] of Object.entries({ nobody: browser(), "a made-up session": made, "a session that waits": held })) {
      const refused = await asker.send(route, body);
      assert.deepEqual([refused.status, refused.set, refused.body], [401, null, { error: "signed_out" }], `${route} for ${who}`);
    }
  }
  for (const [route, body] of Object.entries(bodies)) {
    const refused = await known.own.send(route, body, { origin: "https://evil.example" });
    assert.deepEqual([refused.status, refused.body], [403, { error: "denied" }], route);
    assert.deepEqual((await known.own.send(route, { ...body, admin: "yes" })).status, 400, route);
  }
  assert.equal(known.own.cookie, cookie);
  assert.equal(await idOf(known.own), known.id);
});

test("wrong passwords are limited for fifteen minutes, right ones are not counted", async () => {
  const known = await person();
  const own = await signedIn(known);
  const id = await idOf(own);
  // A password of the wrong length is counted without the cost of a hash.
  const wrong = () => own.send("begin", { password: "wrong" });
  for (let i = 1; i < securityLimits.password; i++) assert.equal((await wrong()).status, 403);
  for (let i = 0; i < 3; i++) assert.equal((await own.send("begin", { password: known.password })).status, 200);
  assert.equal((await wrong()).status, 403);
  const blocked = await own.send("begin", { password: known.password });
  assert.deepEqual([blocked.status, blocked.retry, blocked.body],
    [429, "900", { error: "too_many", retryAfterMs: securityLimits.windowMs }]);
  assert.equal((await own.send("password", { password: known.password, newPassword: fresh() })).status, 429, "one limit for all steps");
  assert.deepEqual(await lines(id), ["signed_in", "tries_blocked password"]);
  tick(securityLimits.windowMs);
  assert.equal((await own.send("begin", { password: known.password })).status, 200);
});

test("wrong codes are limited together, and a new password does not give more tries", async () => {
  const known = await withTwoStep();
  const { own, app, password } = known;
  const phone = await waiting(known);
  for (let i = 0; i < 3; i++) assert.equal((await phone.send("code", { code: app.wrong() })).status, 403);
  const next = fresh();
  assert.equal((await own.send("password", { password, newPassword: next })).status, 200);
  for (let i = 0; i < 2; i++) assert.equal((await own.send("off", { password: next, code: app.wrong() })).status, 403);
  const blocked = await own.send("off", { password: next, code: app.code() });
  assert.deepEqual([blocked.status, blocked.body.error], [429, "too_many"]);
  const again = await waiting({ ...known, password: next });
  assert.equal((await again.send("code", { code: known.recoveryCodes[0] })).status, 429);
  assert.ok((await lines(known.id)).includes("tries_blocked code"));
  tick(securityLimits.windowMs);
  assert.equal((await own.send("off", { password: next, code: app.code() })).status, 200);
});

test("a caller stays blocked for a known and an unknown address alike, and the owner gets in from elsewhere", async () => {
  const known = await person();
  const answers = {};
  const guests = {};
  // The known one comes last, so that its block is still fresh below. The clock never goes back.
  for (const [who, email] of [["unknown", address()], ["known", known.email]]) {
    const guest = guests[who] = browser();
    answers[who] = [];
    for (let i = 0; i < securityLimits.signIn + 2; i++) {
      if (i && i % limits.attempts === 0) tick(limits.windowMs);
      const { status, body, retry } = await guest.send("signIn", { email, password: i ? "wrong" : fresh() });
      answers[who].push([status, body, retry]);
    }
  }
  assert.deepEqual(answers.known, answers.unknown);
  assert.deepEqual(answers.known.map(([status]) => status), [...Array(10).fill(401), 429, 429]);
  assert.equal(answers.known.at(-1)[1].retryAfterMs, securityLimits.windowMs - 2 * limits.windowMs);

  tick(3 * limits.windowMs);
  assert.equal((await guests.known.send("signIn", known)).status, 429, "the right password waits too");
  await signedIn(known);
  const next = fresh();
  assert.ok((await auth.requestRecovery(known.email)).ok);
  assert.ok((await auth.reset(sent.at(-1), next)).ok);
  assert.equal((await guests.known.send("signIn", { email: known.email, password: next })).status, 200,
    "a new password forgets the wrong ones of every caller");
  assert.deepEqual(await lines(await idOf(guests.known)),
    ["tries_blocked signIn", "signed_in", "password_reset", "signed_in"]);
});

test("one network address has fifty wrong tries for all accounts together", async () => {
  const known = await person();
  const from = "203.0.113.7";
  for (let i = 0; i < securityLimits.from; i++) {
    if (i && i % limits.addressAttempts === 0) tick(limits.windowMs);
    assert.equal((await browser({ from }).send("signIn", { email: address(), password: "wrong" })).status, 401);
  }
  tick(limits.windowMs);
  assert.equal((await browser({ from }).send("signIn", known)).status, 429);
  const elsewhere = await signedIn(known);
  // The same address is stopped inside an open session too, and elsewhere nothing is.
  assert.equal((await browser({ from, cookie: elsewhere.cookie }).send("begin", { password: known.password })).status, 429);
  assert.equal((await elsewhere.send("begin", { password: known.password })).status, 200);
});

test("a person whose tries are blocked does not use up the tries of the whole office", async () => {
  const known = await person();
  const from = "203.0.113.8";
  const own = await signedIn(known, { from });
  for (let i = 0; i < securityLimits.password; i++) await own.send("begin", { password: "wrong" });
  for (let i = 0; i < securityLimits.from; i++) assert.equal((await own.send("begin", { password: "wrong" })).status, 429);
  await signedIn(await person(), { from });
});

test("without the server's key two-step cannot start, and with another key nothing opens", async t => {
  const known = await withTwoStep();
  const without = serve({ key: null });
  const plain = browser({ parts: without, cookie: known.own.cookie });
  assert.equal((await plain.send("page")).result.twoStep.available, false);
  for (const [route, body] of [["begin", { password: known.password }], ["off", { password: known.password, code: "123456" }]])
    assert.deepEqual([(await plain.send(route, body)).status, (await plain.send(route, body)).body], [503, { error: "unavailable" }]);
  const held = await waiting(known);
  assert.equal((await browser({ parts: without, cookie: held.cookie }).send("code", { code: known.app.code() })).status, 503);

  const log = t.mock.method(console, "error", () => {});
  const other = browser({ parts: serve({ key: randomBytes(32) }), cookie: held.cookie });
  assert.equal((await other.send("code", { code: known.app.code() })).status, 503);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual((await other.send("code", { code: known.recoveryCodes[0] })).body, { error: "wrong", field: "code" });
  assert.equal((await held.send("code", { code: known.app.code() })).status, 200, "the right key still works");
});

test("a sensitive change of another piece runs only after the password, and as a whole", async () => {
  const known = await person();
  const own = await signedIn(known);
  const [one, caller] = [await shop.who.person(own.headers), { device: "chrome/windows", from: undefined }];
  const change = (password, account, step = "payout", work) => shop.security.withPassword(one, own.session, { password, step }, caller,
    work ?? (async query => (await query("SELECT other_piece.set_payout($1) AS saved", [account])).rows[0].saved));
  const saved = () => as(null, "SELECT account FROM other_piece.payout WHERE owner_id = $1", [one.accountId]);

  assert.deepEqual(await change(fresh(), "A", "payout", () => assert.fail("no password, no work")),
    { ok: false, code: "wrong", field: "password" });
  assert.deepEqual(await change(known.password, "A", "phone"), { ok: true, value: false }, "a password for another step");
  assert.equal((await one.query("SELECT other_piece.set_payout('A') AS saved")).rows[0].saved, false, "without asking");
  await assert.rejects(change(known.password, "A", "payout", async query => {
    assert.equal((await query("SELECT other_piece.set_payout('A') AS saved")).rows[0].saved, true);
    throw Error("A later step failed");
  }), /A later step failed/);
  assert.deepEqual([await saved(), await lines(one.accountId)], [[], ["signed_in", "password_confirmed phone"]]);
  assert.deepEqual(await change(known.password, "B"), { ok: true, value: true });
  assert.deepEqual(await saved(), [{ account: "B" }]);
  assert.deepEqual(await shop.security.withPassword(one, "0".repeat(64), { password: known.password, step: "payout" }, caller,
    () => assert.fail("not this session")), { ok: false, code: "signed_out" });
});

test("a change that fails on the way leaves everything as it was", async t => {
  const known = await person();
  const [own, other] = [await signedIn(known), await signedIn(known)];
  const id = await idOf(own);
  const log = t.mock.method(console, "error", () => {});
  await opened.breakNotices(id);
  try {
    const failed = await own.send("password", { password: known.password, newPassword: fresh() });
    assert.deepEqual([failed.status, failed.set, failed.body], [503, null, { error: "unavailable" }]);
  } finally {
    await opened.mendNotices();
  }
  assert.ok(!JSON.stringify(log.mock.calls.map(call => call.arguments)).includes(id), "the log names nobody");
  assert.deepEqual([await idOf(own), await idOf(other)], [id, id]);
  await signedIn(known);
  assert.deepEqual(await lines(id), ["signed_in", "signed_in", "signed_in"]);
});

test("when nobody knows whether a change was saved, the person is asked to look", async () => {
  const known = await person();
  const own = await signedIn(known);
  const unsure = createAccounts({
    ...database,
    async transaction(...params) {
      await database.transaction(...params);
      throw Object.assign(Error("The change may or may not be saved"), { code: "COMMIT_UNKNOWN" });
    },
  }, { origin }, { security: shop.security });
  const answer = await browser({ parts: unsure, cookie: own.cookie }).send("password", { password: known.password, newPassword: fresh() });
  assert.deepEqual([answer.status, answer.set, answer.body], [503, null, { error: "unconfirmed" }]);
});

test("a right that the database does not know is refused there", async () => {
  const known = await person();
  const own = await signedIn(known);
  await as(null, "DELETE FROM souqak.permissions WHERE name = 'shopper.password.change'");
  try {
    const refused = await own.send("password", { password: known.password, newPassword: fresh() });
    assert.deepEqual([refused.status, refused.body], [403, { error: "denied" }]);
  } finally {
    await as(null, "INSERT INTO souqak.permissions VALUES ('shopper.password.change','shopper')");
  }
  await signedIn(known);
});

test("requests at the same moment keep their own device", async () => {
  const [one, two] = [await person(), await person()];
  const [first, second] = await Promise.all([signedIn(one), signedIn(two, { agent: iphone })]);
  assert.equal((await first.send("page")).result.sessions[0].device, "chrome/windows");
  assert.equal((await second.send("page")).result.sessions[0].device, "safari/ios");
});

test("two answers with one code at the same moment let only one in", async () => {
  const known = await withTwoStep();
  const [one, two] = [await waiting(known), await waiting(known)];
  const code = known.app.code();
  const statuses = (await Promise.all([one, two].map(own => own.send("code", { code })))).map(answer => answer.status);
  assert.deepEqual(statuses.sort(), [200, 403]);
});

test("the database alone reveals no secret, code, password, session, address or browser text", async () => {
  const known = await withTwoStep();
  await known.own.send("codes", { password: known.password, code: known.app.code() });
  const dump = [];
  for (const table of ["accounts", "sessions", "budgets", "two_step", "history"])
    dump.push(JSON.stringify(await as(null, `SELECT t::text AS row FROM auth_private.${table} t`)));
  const stored = dump.join("").toLowerCase();
  assert.ok(stored.includes(known.id) && stored.includes("recovery_codes_renewed"), "the dump holds this person");
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const raw = Buffer.from([...known.secret].map(letter => letters.indexOf(letter).toString(2).padStart(5, "0")).join("")
    .match(/.{8}/g).map(byte => parseInt(byte, 2))).toString("hex");
  for (const secret of [known.email, known.password, known.secret, raw, known.own.session, ...known.recoveryCodes, "mozilla", "198.51.100"])
    assert.ok(!stored.includes(secret.toLowerCase()), secret);
});
