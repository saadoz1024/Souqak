// Signing in with a company on embedded PostgreSQL, through the app's one limited login, against the test company.
// What the company may answer wrongly is in tests/openid.test.ts. This is about accounts, passwords and sessions.
// Run with: node --test tests/openid-accounts.mjs
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, test } from "node:test";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { guarded, signIn } from "../lib/server/account.ts";
import { createOpenIdDoor } from "../lib/server/openid.ts";
import { rememberEmail } from "../lib/server/profile.ts";
import { createAccounts } from "../lib/server/request.ts";
import * as http from "../lib/server/security-http.ts";
import { createAccountSecurity, securityLimits } from "../lib/server/security.ts";
import { appCode } from "../lib/server/two-step.ts";
import { startSignInCompany, testClients } from "../tools/test-sign-in-company.mjs";
import { openSecurityDatabase } from "./fixtures/security-database.mjs";

const origin = "http://127.0.0.1:3000";
const opened = await openSecurityDatabase();
const { database, as } = opened;
let time = Date.now();
const clock = () => time;
const company = await startSignInCompany({ app: origin, clock });
after(async () => { await company.close(); await opened.close(); });

const sent = [];
/** Runs at the moment when the server is about to save the address of a person who signs in. */
let beforeAddress = async () => {};
const shop = createAccounts(database, { origin }, {
  security: createAccountSecurity({ database, key: randomBytes(32), clock,
    deliver: (_to, _purpose, code) => { sent.push(code); }, contactInbox: (_to, code) => { sent.push(code); } }),
  rememberEmail: async (...step) => { await beforeAddress(); return rememberEmail(...step); },
  mail: { ready: async () => true },
});
const auth = shop.authFor(new Headers());
const companies = ["google", "apple"].map(name => ({ name, issuer: `${company.url}/${name}`, clientId: testClients[name].id,
  clientSecret: testClients[name].secret, scopes: ["openid", "email"] }));
const doorWith = registration => createOpenIdDoor(companies, { clock, registration: () => registration });
const door = doorWith(true);

const digest = value => createHash("sha256").update(value).digest("hex");
const fresh = () => randomBytes(12).toString("hex");
const address = () => fresh() + "@example.invalid";
const steps = {
  "sign-in": signIn, code: http.finishSignIn, begin: http.beginTwoStep, confirm: http.confirmTwoStep, password: http.changePassword,
  join: (parts, request) => door.join(parts, request), waiting: (parts, request) => door.waiting(parts, request),
  links: (parts, request) => door.links(parts, request), unlink: (parts, request) => door.unlink(parts, request),
};

function browser(used = door) {
  const cookies = new Map();
  const own = {
    cookies,
    get headers() { return new Headers({ cookie: [...cookies].map(pair => pair.join("=")).join("; ") }); },
    get session() { return cookies.get("souqak-session-3000"); },
    who: async () => (await shop.who.person(own.headers))?.accountId,
    async send(method, path, step, body) {
      const account = method === "POST" && await own.who();
      const response = await guarded(shop, method, step)(new Request(origin + path, { method,
        headers: { ...Object.fromEntries(own.headers), host: "127.0.0.1:3000", "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0",
          ...(method === "POST" && { origin, "content-type": "application/json" }), ...(account && { "x-souqak-account": account }) },
        body: body && JSON.stringify(body) }));
      for (const line of response.headers.getSetCookie()) {
        const [, key, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (value) cookies.set(key, value); else cookies.delete(key);
      }
      return response;
    },
    async post(step, body) {
      const response = await own.send("POST", "/api/account/x", steps[step], body);
      return [response.status, await response.json()];
    },
    async get(step) {
      const response = await own.send("GET", "/api/account/x", steps[step]);
      return [response.status, await response.json()];
    },
    /** From our button to the address that the company sends the browser to. */
    async ask({ subject, email, verified = "1", next = "/basket" }, name = "google") {
      const page = (await own.send("POST", "/x?next=" + next, (parts, request) => used.start(parts, request, name))).headers.get("location");
      const pressed = await fetch(page.replace(/\/authorize.*/, "/decide"), { method: "POST", redirect: "manual",
        body: new URLSearchParams({ ...Object.fromEntries(new URL(page).searchParams), subject, email, verified, answer: "right" }) });
      if (name === "google") return pressed.headers.get("location").slice(origin.length);
      // Apple's page sends a form, and forward() makes this address of it.
      const fields = [...(await pressed.text()).matchAll(/name="(state|code)" value="([^"]*)"/g)].map(([, key, value]) => [key, value]);
      return "/api/account/openid/apple/callback?" + new URLSearchParams(fields);
    },
    async comeBack(path) {
      const [, name] = /openid\/(\w+)\/callback/.exec(path);
      const to = (await own.send("GET", path, (parts, request) => used.callback(parts, request, name))).headers.get("location");
      return new URL(to, origin).searchParams.get("answer") ?? to;
    },
    enter: async (person, name) => own.comeBack(await own.ask(person, name)),
  };
  return own;
}

async function registered() {
  const known = { email: address(), password: fresh() };
  assert.ok((await auth.register(known.email, known.password)).ok);
  assert.ok((await auth.confirm(sent.at(-1), known.password)).ok);
  return known;
}
/** The same with Google joined to the account. */
async function joined() {
  const known = await registered(), person = { subject: fresh(), email: known.email }, own = browser();
  assert.equal(await own.enter(person), "join");
  assert.equal((await own.post("join", { password: known.password }))[0], 200);
  return { ...known, person, own, id: await own.who() };
}
const linked = async (subject, name = "google") => (await as(null, "SELECT account_id FROM auth_private.openid_links WHERE subject = $1",
  [digest(name + ":" + subject)]))[0]?.account_id;
const lines = async id => (await as(null, "SELECT event, detail FROM auth_private.history WHERE account_id = $1 ORDER BY id", [id]))
  .map(line => [line.event, line.detail].filter(Boolean).join(" "));

/** Turns two-step on. Answers what the authenticator app shows. */
async function withTwoStep(own, password) {
  const [, { result: { secret } }] = await own.post("begin", { password });
  const bits = [...secret].map(letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("");
  const bytes = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const code = () => appCode(bytes, Math.floor(time / 30_000));
  assert.equal((await own.post("confirm", { code: code() }))[0], 200);
  time += 30_000;
  return code;
}

test("a new address becomes an account, with its profile, history and session", async () => {
  const person = { subject: fresh(), email: address() };
  const own = browser();
  assert.equal(await own.enter(person), "/basket");
  const id = await own.who();
  assert.equal(await linked(person.subject), id);
  assert.deepEqual(await lines(id), ["company_linked google", "signed_in"]);
  const [{ email }] = await as(null, "SELECT email FROM souqak.shopper_profiles WHERE account_id = $1", [id]);
  assert.equal(email, person.email);
  const [{ device }] = await as(null, "SELECT device FROM auth_private.sessions WHERE key = $1", [digest(own.session)]);
  assert.equal(device, "chrome/windows");
  const again = browser();
  assert.equal(await again.enter({ ...person, email: address() }), "/basket");
  assert.equal(await again.who(), id);
});

test("a state opens one session, also when it comes twice at once", async () => {
  const own = browser();
  const path = await own.ask({ subject: fresh(), email: address() });
  const twin = browser();
  for (const pair of own.cookies) twin.cookies.set(...pair);
  assert.deepEqual((await Promise.all([own.comeBack(path), twin.comeBack(path)])).sort(), ["/basket", "again"]);
  assert.deepEqual(await as(null, "SELECT state FROM auth_private.openid_asks WHERE state = $1",
    [digest(new URL(path, origin).searchParams.get("state"))]), []);
});

test("two first sign-ins of one person make one account", async () => {
  const person = { subject: fresh(), email: address() };
  const both = [browser(), browser()];
  const paths = [await both[0].ask(person), await both[1].ask(person)];
  assert.deepEqual(await Promise.all(both.map((own, i) => own.comeBack(paths[i]))), ["/basket", "/basket"]);
  assert.equal(await both[0].who(), await both[1].who());
});

test("a foreign address opens nothing, and its password joins the account", async () => {
  const known = await registered();
  const person = { subject: fresh(), email: known.email };
  const own = browser();
  assert.equal(await own.enter(person), "join");
  assert.equal(await own.who(), undefined);
  assert.deepEqual(await own.post("join", { password: fresh() }), [401, { error: "refused" }]);
  assert.equal(await linked(person.subject), undefined);
  assert.deepEqual(await own.post("join", { password: known.password }), [200, { result: { next: "done" } }]);
  const id = await own.who();
  assert.equal(await linked(person.subject), id);
  assert.deepEqual(await lines(id), ["signed_in", "company_linked google"]);
  assert.deepEqual(await own.post("join", { password: known.password }), [409, { error: "expired" }]);
});

test("no account without a checked address or while registration is closed, but a known person still gets in", async () => {
  const person = { subject: fresh(), email: address() };
  assert.equal(await browser().enter({ ...person, verified: "" }), "email");
  assert.equal(await browser(doorWith(false)).enter(person), "closed");
  assert.equal(await linked(person.subject), undefined);
  assert.equal(await browser().enter(person), "/basket");
  assert.equal(await browser(doorWith(false)).enter({ ...person, verified: "" }), "/basket");
});

test("two-step sign-in is asked after the company too, and joining waits for its code", async () => {
  const known = await registered();
  const first = browser();
  assert.equal((await first.post("sign-in", known))[0], 200);
  const id = await first.who();
  const code = await withTwoStep(first, known.password);
  const person = { subject: fresh(), email: known.email };

  const own = browser();
  assert.equal(await own.enter(person), "join");
  assert.deepEqual(await own.post("join", { password: known.password }), [200, { result: { next: "code" } }]);
  assert.equal(await own.who(), undefined);
  assert.equal(await linked(person.subject), undefined, "the password alone leaves no way in behind");
  assert.equal((await own.post("code", { code: code() }))[0], 200);
  assert.equal(await own.who(), id);
  assert.equal(await linked(person.subject), id);

  time += 30_000;
  const later = browser();
  assert.equal(await later.enter(person), "code");
  assert.equal(await later.who(), undefined);
  assert.equal((await later.post("code", { code: code() }))[0], 200);
  assert.equal(await later.who(), id);
});

test("a new password from the mailbox ends the company's way in, a changed one does not", async () => {
  // Somebody made the account with an address that has another owner by now.
  const person = { subject: fresh(), email: address() };
  const own = browser();
  await own.enter(person);
  const id = await own.who();
  assert.ok((await auth.requestRecovery(person.email)).ok);
  const password = fresh();
  assert.ok((await auth.reset(sent.at(-1), password)).ok);
  assert.equal(await own.who(), undefined);
  assert.equal(await linked(person.subject), undefined);
  assert.ok((await lines(id)).includes("company_unlinked google"));
  const again = browser();
  assert.equal(await again.enter(person), "join");
  assert.deepEqual(await again.post("join", { password }), [200, { result: { next: "done" } }]);
  assert.equal((await again.post("password", { password, newPassword: fresh() }))[0], 200);
  assert.equal(await linked(person.subject), id);
});

test("a new address ends the company's way in, whoever makes the change", async () => {
  // Today the server names nobody for it. Its page may name the person later, as every other change does.
  for (const named of [false, true]) {
    const { password, person, own, id } = await joined(), target = address();
    assert.ok((await auth.requestContactChange(own.session, password, target)).ok);
    const change = createPostgresAccountStore((sql, values) => database.query(named ? { personId: id } : null, sql, values));
    assert.equal(await change.applyChange(digest(own.session), digest(sent.at(-1)), time), true);
    assert.equal(await linked(person.subject), undefined);
    assert.deepEqual((await lines(id)).slice(-2), ["company_unlinked google", "email_changed"]);
    // The company still says the old address. That is a stranger's by now, and with the new one the password is asked.
    const later = browser();
    assert.equal(await later.enter(person), "/basket");
    assert.notEqual(await later.who(), id);
    const moved = { subject: fresh(), email: target }, again = browser();
    assert.equal(await again.enter(moved), "join");
    assert.deepEqual(await again.post("join", { password }), [200, { result: { next: "done" } }]);
    assert.equal(await again.who(), id);
  }
});

test("the person sees the companies and removes one with the password, which ends every other session", async () => {
  const stranger = await joined(), { password, person, own, id } = await joined(), other = browser(), done = { result: { next: "done" } };
  const apple = { subject: fresh(), email: person.email };
  assert.equal(await own.enter(apple, "apple"), "join");
  assert.equal((await own.post("join", { password }))[0], 200);
  assert.equal(await other.enter(person), "/basket");
  const companies = async () => (await own.get("links"))[1].result.links.map(link => link.company);
  assert.deepEqual(await companies(), ["apple", "google"]);
  assert.match((await own.get("links"))[1].result.links[0].linkedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

  const remove = more => own.post("unlink", { company: "google", password, ...more });
  assert.deepEqual(await remove({ company: "facebook" }), [400, { error: "invalid", fields: { company: "invalid" } }]);
  assert.deepEqual(await remove({ password: fresh() }), [403, { error: "wrong", field: "password" }]);
  await assert.rejects(database.query({ personId: id }, "SELECT auth_private.openid_unlink($1, 'google', $2)", [digest(own.session), time]),
    { code: "42501" }, "not without the password, whoever calls it");
  assert.deepEqual([await linked(person.subject), await other.who()], [id, id]);

  assert.deepEqual(await remove(), [200, done]);
  assert.deepEqual([await linked(person.subject), await own.who(), await other.who()], [undefined, id, undefined]);
  assert.deepEqual([await companies(), await linked(apple.subject, "apple")], [["apple"], id]);
  assert.deepEqual((await lines(id)).slice(-3), ["password_confirmed company-unlink", "company_unlinked google", "sessions_ended others"]);
  // A second press removes nothing more, and a session that is new since then stays.
  assert.equal((await other.post("sign-in", { email: person.email, password }))[0], 200);
  assert.deepEqual(await remove(), [200, done]);
  assert.deepEqual([(await lines(id)).at(-1), await other.who()], ["password_confirmed company-unlink", id]);
  assert.equal(await linked(stranger.person.subject), stranger.id);
  assert.equal(await browser().enter(person), "join");
});

test("only the signed-in person sees or removes a company, with the right for it and not without end", async () => {
  const { password, person, own, id } = await joined(), body = { company: "google", password };
  for (const step of [() => browser().get("links"), () => browser().post("unlink", body)])
    assert.deepEqual(await step(), [401, { error: "signed_out" }]);
  const allow = (name, to) => as(null, "UPDATE souqak.permissions SET name = $2 WHERE name = $1", [name, to]);
  for (const [right, step] of [["shopper.security.read", () => own.get("links")], ["shopper.session.end", () => own.post("unlink", body)]]) {
    await allow(right, right + ".closed");
    try { assert.deepEqual(await step(), [403, { error: "denied" }], right); } finally { await allow(right + ".closed", right); }
  }
  for (let n = 0; n < securityLimits.password; n++) assert.equal((await own.post("unlink", { ...body, password: fresh() }))[0], 403);
  const [status, refused] = await own.post("unlink", body);
  assert.deepEqual([status, refused.error, refused.retryAfterMs > 0], [429, "too_many", true]);
  assert.equal(await linked(person.subject), id);
});

test("every new link is told once, and is not made when it cannot be told", async t => {
  const told = async id => (await opened.notices(id)).filter(({ kind }) => kind === "account.company.linked");
  const lineOf = async id => (await as(null, "SELECT id::text FROM auth_private.history WHERE account_id = $1 AND event = 'company_linked'", [id])).map(line => line.id);
  const own = browser(), person = { subject: fresh(), email: address() };
  await own.enter(person);
  const id = await own.who();
  await browser().enter(person);
  assert.deepEqual(await told(id), [{ kind: "account.company.linked", subject_id: id, step: (await lineOf(id))[0] }]);

  const { password, id: other, own: again } = await joined(), apple = { subject: fresh(), email: "" };
  apple.email = (await as(null, "SELECT email FROM souqak.shopper_profiles WHERE account_id = $1", [other]))[0].email;
  assert.equal(await again.enter(apple, "apple"), "join");
  const logged = t.mock.method(console, "error", () => {});
  await opened.breakNotices(other);
  assert.equal((await again.post("join", { password }))[0], 503);
  await opened.mendNotices();
  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [["A route failed:", "23514"]]);
  assert.deepEqual([await linked(apple.subject, "apple"), (await told(other)).length], [undefined, 1]);
  assert.equal((await again.post("join", { password }))[0], 200);
  assert.deepEqual([await linked(apple.subject, "apple"), (await told(other)).map(notice => notice.step)], [other, await lineOf(other)]);
});

test("the mail about a new link finds its address, also when the mail worker looks before the server has saved it", async t => {
  const mails = [];
  // All that is due. The worker closes a mail without an address for good.
  const look = async () => {
    for (let mail; (mail = (await as(null, "SELECT souqak.claim_outbox('{email}') AS mail"))[0].mail);) mails.push(mail);
  };
  const to = email => mails.filter(mail => mail.address === email).map(mail => mail.titleEn);
  await look();
  beforeAddress = look;
  t.after(() => { beforeAddress = async () => {}; });
  await t.test("of a new account", async () => {
    const person = { subject: fresh(), email: address() };
    assert.equal(await browser().enter(person), "/basket");
    await look();
    assert.deepEqual(to(person.email), ["New way to sign in"]);
  });
  await t.test("of an account that nobody had signed in to yet", async () => {
    const { email } = await joined();
    await look();
    assert.deepEqual(to(email), ["New way to sign in"]);
  });
});

test("an account without a password gets one from the mailbox, and the other company joins at the same place", async () => {
  const email = address(), google = { subject: fresh(), email }, apple = { subject: fresh(), email }, first = browser(), own = browser();
  assert.equal(await first.enter(google), "/basket");
  const id = await first.who();
  assert.equal(await own.enter(apple, "apple"), "join");
  assert.deepEqual(await own.get("waiting"), [200, { result: { company: "apple", email, next: "/basket", recovery: true } }]);
  assert.ok((await auth.requestRecovery(email)).ok);
  const password = fresh();
  assert.ok((await auth.reset(sent.at(-1), password)).ok);
  assert.deepEqual(await own.post("join", { password }), [200, { result: { next: "done" } }]);
  assert.deepEqual([await own.who(), await linked(apple.subject, "apple"), await linked(google.subject)], [id, id, undefined]);
});

test("the app's login reads no table and links nothing by itself", async () => {
  for (const table of ["openid_links", "openid_asks", "openid_waiting"])
    await assert.rejects(database.query(null, `SELECT * FROM auth_private.${table}`), { code: "42501" });
  await assert.rejects(database.query(null, "SELECT auth_private.openid_link('google', $1, 'x')", [digest("x")]), { code: "42501" });
  await assert.rejects(database.query(null, "SELECT auth_private.openid_end('x', NULL)"), { code: "42501" });
  // Of the two sign-ins only the one that saves the address with the account.
  assert.deepEqual(await as(null, `SELECT pronargs::int AS given, has_function_privilege('sq_accounts', oid, 'EXECUTE') AS open
    FROM pg_proc WHERE proname = 'openid_sign_in' ORDER BY pronargs`), [{ given: 14, open: false }, { given: 15, open: true }]);
});
