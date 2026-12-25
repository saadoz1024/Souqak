// Signing in with a company on embedded PostgreSQL, through the app's one limited login, against the test company.
// What the company may answer wrongly is in tests/openid.test.ts. This is about accounts, passwords and sessions.
// Run with: node --test tests/openid-accounts.mjs
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, test } from "node:test";
import { guarded, signIn } from "../lib/server/account.ts";
import { createOpenIdDoor } from "../lib/server/openid.ts";
import { rememberEmail } from "../lib/server/profile.ts";
import { createAccounts } from "../lib/server/request.ts";
import * as http from "../lib/server/security-http.ts";
import { createAccountSecurity } from "../lib/server/security.ts";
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
const shop = createAccounts(database, { origin }, {
  security: createAccountSecurity({ database, key: randomBytes(32), clock,
    deliver: (_to, _purpose, code) => { sent.push(code); }, contactInbox: () => {} }),
  rememberEmail,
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
    /** From our button to the address that the company sends the browser to. */
    async ask({ subject, email, verified = "1", next = "/basket" }) {
      const page = (await own.send("POST", "/x?next=" + next, (parts, request) => used.start(parts, request, "google"))).headers.get("location");
      const pressed = await fetch(page.replace(/\/authorize.*/, "/decide"), { method: "POST", redirect: "manual",
        body: new URLSearchParams({ ...Object.fromEntries(new URL(page).searchParams), subject, email, verified, answer: "right" }) });
      assert.equal(pressed.status, 303);
      return pressed.headers.get("location").slice(origin.length);
    },
    async comeBack(path) {
      const to = (await own.send("GET", path, (parts, request) => used.callback(parts, request, "google"))).headers.get("location");
      return new URL(to, origin).searchParams.get("answer") ?? to;
    },
    enter: async person => own.comeBack(await own.ask(person)),
  };
  return own;
}

async function registered() {
  const known = { email: address(), password: fresh() };
  assert.ok((await auth.register(known.email, known.password)).ok);
  assert.ok((await auth.confirm(sent.at(-1), known.password)).ok);
  return known;
}
const linked = async subject => (await as(null, "SELECT account_id FROM auth_private.openid_links WHERE subject = $1",
  [digest("google:" + subject)]))[0]?.account_id;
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

test("the app's login reads no table and links nothing by itself", async () => {
  for (const table of ["openid_links", "openid_asks", "openid_waiting"])
    await assert.rejects(database.query(null, `SELECT * FROM auth_private.${table}`), { code: "42501" });
  await assert.rejects(database.query(null, "SELECT auth_private.openid_link('google', $1, 'x')", [digest("x")]), { code: "42501" });
});
