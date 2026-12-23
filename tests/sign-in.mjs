// Signing in for real, on embedded PostgreSQL, through the app's one limited login.
// Run with: node --test tests/sign-in.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { guarded, signIn, signOut, whoAmI } from "../lib/server/account.ts";
import { limits } from "../lib/server/auth.ts";
import { createDatabase } from "../lib/server/db.ts";
import { createVendorProducts } from "../lib/server/products.ts";
import { createAccounts } from "../lib/server/request.ts";
import { createAccountSecurity } from "../lib/server/security.ts";
import { prepare } from "./fixtures/app-database.mjs";
import { embeddedPool } from "./fixtures/embedded-pool.mjs";

const origin = "https://shop.example";
const pglite = new PGlite();
after(() => pglite.close());
// Two strangers with a store each, before anybody of these tests exists.
const [strangerA, strangerB] = [randomUUID(), randomUUID()];
await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, strangerA, strangerB);
const { pool, as } = embeddedPool(pglite, "souqak_app");
const database = createDatabase(pool);

let time = Date.now();
const codes = [];
const kept = [];
const security = createAccountSecurity({
  database, key: null, clock: () => time, deliver: (_to, _purpose, code) => { codes.push(code); }, contactInbox: () => {},
});
const auth = security.authFor(new Headers());
const parts = createAccounts(database, { origin, addressHeader: "x-caller" }, {
  security, rememberEmail: async (person, email) => { kept.push([person.accountId, email]); },
});
const { who } = parts;
const routes = {
  signIn: guarded(parts, "POST", signIn), signOut: guarded(parts, "POST", signOut), whoAmI: guarded(parts, "GET", whoAmI),
};

const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";
const withCookie = cookie => new Headers(cookie ? { cookie } : {});

/** A browser: it keeps the cookies that an answer sets, and sends our origin. */
function browser() {
  let cookie = "";
  let device = "";
  return {
    get cookie() { return cookie; },
    get device() { return device; },
    get headers() { return withCookie(cookie); },
    async send(route, body, headers = {}) {
      const method = route === "whoAmI" ? "GET" : "POST";
      const response = await routes[route](new Request(origin + "/api/account", {
        method,
        headers: { host: "shop.example", ...(method === "POST" && { origin, "content-type": "application/json" }),
          ...((cookie || device) && { cookie: [device, cookie].filter(Boolean).join("; ") }), ...headers },
        body: method === "POST" && body !== undefined ? JSON.stringify(body) : undefined,
      }));
      const [set = null, second] = response.headers.getSetCookie();
      if (second) device = second.split(";")[0];
      if (set) cookie = set.includes("Max-Age=0") ? "" : set.split(";")[0];
      return { status: response.status, set, retry: response.headers.get("retry-after"), body: await response.json() };
    },
  };
}

/** Registered and confirmed, not signed in. */
async function person() {
  const email = address();
  const password = fresh();
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes.at(-1), password)).ok);
  return { email, password };
}

async function signedIn() {
  const known = await person();
  const own = browser();
  assert.equal((await own.send("signIn", known)).status, 200);
  return { ...known, browser: own, id: (await who.person(own.headers)).accountId };
}

const join = (id, shop, permissions, active = true) => as(null,
  `INSERT INTO souqak.memberships VALUES ($1,$2,$4,$3)
   ON CONFLICT (user_id, merchant_id) DO UPDATE SET permissions = $3, active = $4`, [id, shop, permissions, active]);

test("a right sign-in sets a cookie that names the person, until sign-out", async () => {
  const known = await person();
  const own = browser();
  assert.equal(await who.person(own.headers), null);
  const login = await own.send("signIn", { email: " " + known.email.toUpperCase() + " ", password: known.password });
  assert.deepEqual([login.status, login.body], [200, { result: { next: "done" } }]);
  assert.match(login.set,
    /^__Host-souqak-session=[a-f0-9]{64}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/);

  const signed = await who.person(own.headers);
  // Both ways to the database carry this person and nobody else.
  const asked = "SELECT souqak.shopper_id() AS id";
  assert.equal((await signed.query(asked)).rows[0].id, signed.accountId);
  assert.equal(await signed.transaction(async query => (await query(asked)).rows[0].id), signed.accountId);
  assert.equal((await parts.guest(asked)).rows[0].id, null);
  // The profile gets the address in the form that is hashed.
  assert.deepEqual(kept.at(-1), [signed.accountId, known.email]);

  const session = own.cookie;
  const out = await own.send("signOut");
  assert.deepEqual([out.status, out.body], [200, { result: { next: "sign-in" } }]);
  assert.match(out.set, /^__Host-souqak-session=; Path=\/; Max-Age=0; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(await who.person(withCookie(session)), null, "the old cookie is worth nothing");
  assert.equal((await browser().send("signOut")).status, 200, "nobody signed in is no error");
});

test("a session opens its own person only, and only while it lives", async () => {
  const one = await signedIn();
  const two = await signedIn();
  assert.notEqual(one.id, two.id);
  assert.equal((await who.person(two.browser.headers)).accountId, two.id);

  const token = one.browser.cookie.split("=")[1];
  for (const [what, cookie] of Object.entries({
    "no cookie": "", "another name": "souqak-session=" + token, "a made-up session": "__Host-souqak-session=" + "0".repeat(64),
    "text that is no session": "__Host-souqak-session=' OR true --", "two of them": `${one.browser.cookie}; ${two.browser.cookie}`,
  })) assert.equal(await who.person(withCookie(cookie)), null, what);

  // Signing in again in the same browser closes the session it had.
  const earlier = one.browser.headers;
  assert.equal((await one.browser.send("signIn", { email: one.email, password: one.password })).status, 200);
  assert.equal(await who.person(earlier), null);
  assert.equal((await who.person(one.browser.headers)).accountId, one.id);

  // A new password ends every session of this person and of nobody else.
  await auth.requestRecovery(one.email);
  assert.ok((await auth.reset(codes.at(-1), fresh())).ok);
  assert.equal(await who.person(one.browser.headers), null);
  assert.ok(await who.person(two.browser.headers));

  time += limits.sessionMs - 1;
  assert.ok(await who.person(two.browser.headers));
  time += 1;
  assert.equal(await who.person(two.browser.headers), null);
  assert.deepEqual((await two.browser.send("whoAmI")).body, { error: "signed_out" });
});

test("everybody sees their own stores and rights, and nobody else's", async () => {
  const owner = await signedIn();
  const other = await signedIn();
  const nobody = browser();
  await as(null, "INSERT INTO souqak.stores (id, active, label) VALUES ('shop-closed',false,'متجر') ON CONFLICT DO NOTHING");
  await join(owner.id, "shop-a", ["vendor.catalog.read", "vendor.catalog.write"]);
  await join(owner.id, "shop-closed", ["vendor.catalog.read"]);
  await join(owner.id, "shop-b", ["vendor.catalog.read"], false);

  const stores = [
    { id: "shop-a", name: { ar: "store", en: "store" }, active: true, permissions: ["vendor.catalog.read", "vendor.catalog.write"] },
    { id: "shop-closed", name: { ar: "متجر", en: "متجر" }, active: false, permissions: ["vendor.catalog.read"] },
  ];
  assert.deepEqual(await who.businesses(owner.browser.headers), stores);
  assert.deepEqual(await who.businesses(other.browser.headers), []);
  assert.equal(await who.businesses(nobody.headers), null);
  assert.deepEqual((await owner.browser.send("whoAmI")).body, { result: { accountId: owner.id, businesses: stores, staff: [] } });
  assert.equal((await nobody.send("whoAmI")).status, 401);

  const member = await who.member(owner.browser.headers, "shop-a");
  assert.deepEqual(member.memberships, [{ userId: owner.id, merchantId: "shop-a", active: true, permissions: stores[0].permissions }]);
  const allowed = "SELECT souqak.allowed('shop-a','vendor.catalog.write') AS yes";
  assert.equal((await member.query(allowed)).rows[0].yes, true, "bound to the store");
  assert.equal((await (await who.person(owner.browser.headers)).query(allowed)).rows[0].yes, false, "no store chosen");
  for (const store of ["shop-b", "no-such-shop", "' OR true --"])
    assert.deepEqual((await who.member(owner.browser.headers, store)).memberships, [], store);
  assert.deepEqual((await who.member(other.browser.headers, "shop-a")).memberships, []);
  assert.equal(await who.member(nobody.headers, "shop-a"), null);

  // A name that only the database knows yet opens nothing and takes nothing away.
  await as(null, "INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.newer.write','business')");
  await join(owner.id, "shop-a", [...stores[0].permissions, "vendor.newer.write"]);
  assert.deepEqual(await who.businesses(owner.browser.headers), stores);

  // The database itself: only for the named person, and only for the role that members have.
  const own = "SELECT * FROM souqak.my_memberships()";
  assert.deepEqual((await parts.guest(own)).rows, []);
  assert.deepEqual((await database.query({ personId: "never-registered" }, own)).rows, []);
  assert.deepEqual((await database.query({ personId: strangerA }, own)).rows.map(row => row.merchant_id), ["shop-a"]);
  await as(null, `CREATE ROLE outsider IN ROLE sq_guest, sq_shopper, sq_accounts`);
  for (const name of ["my_memberships", "my_staff_rights"])
    await assert.rejects(as("outsider", `SELECT * FROM souqak.${name}()`), { code: "42501" });
  await assert.rejects(as("souqak_app", "SELECT * FROM souqak.memberships"), { code: "42501" });
});

test("staff rights are the person's own and end with the job", async () => {
  const clerk = await signedIn();
  const other = await signedIn();
  await as(null, "INSERT INTO souqak.permissions (name, kind) VALUES ('test.sign-in.read','staff')");
  await as(null, "INSERT INTO souqak.staff VALUES ($1,true,ARRAY['test.sign-in.read'])", [clerk.id]);
  assert.deepEqual((await who.staff(clerk.browser.headers)).granted, ["test.sign-in.read"]);
  assert.deepEqual((await who.staff(other.browser.headers)).granted, []);
  assert.deepEqual((await clerk.browser.send("whoAmI")).body.result.staff, ["test.sign-in.read"]);
  assert.equal(await who.staff(browser().headers), null);
  await as(null, "UPDATE souqak.staff SET active = false WHERE user_id = $1", [clerk.id]);
  assert.deepEqual((await who.staff(clerk.browser.headers)).granted, []);
});

test("from sign-in to a saved product, and a withdrawn right stops the next request", async () => {
  const owner = await signedIn();
  await join(owner.id, "shop-a", ["vendor.catalog.read", "vendor.catalog.write"]);
  const products = createVendorProducts(headers => who.member(headers, "shop-a"), origin);
  const create = ({ id, browser: { cookie } }) => products(new Request(origin + "/api/vendor/products/shop-a", {
    method: "POST", headers: { host: "shop.example", origin, "content-type": "application/json",
      ...(cookie && { cookie }), ...(id && { "x-souqak-account": id }) },
    body: JSON.stringify({ key: crypto.randomUUID(), product: { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب قهوة", descriptionEn: "Coffee cup",
      priceMinor: 4500, currency: "SAR" } }),
  }), "shop-a");
  const count = async () => Number((await as(null, "SELECT count(*) AS n FROM souqak.product_history WHERE actor = $1", [owner.id]))[0].n);

  const made = await create(owner);
  assert.equal(made.status, 201);
  assert.equal((await made.json()).result.nameEn, "Cup");
  assert.equal(await count(), 1);
  assert.equal((await create({ browser: browser() })).status, 401);
  assert.equal((await create(await signedIn())).status, 403);

  await join(owner.id, "shop-a", ["vendor.catalog.read"]);
  assert.equal((await create(owner)).status, 403, "the right is withdrawn");
  await join(owner.id, "shop-a", ["vendor.catalog.read", "vendor.catalog.write"], false);
  assert.equal((await create(owner)).status, 403, "the membership has ended");
  assert.deepEqual(await who.businesses(owner.browser.headers), []);
  assert.equal(await count(), 1);
});

test("a wrong password, an unknown address and an unconfirmed one get the same answer", async () => {
  const known = await person();
  const waiting = { email: address(), password: fresh() };
  assert.ok((await auth.register(waiting.email, waiting.password)).ok);
  const answers = [];
  for (const body of [{ ...known, password: fresh() }, { email: address(), password: known.password }, waiting,
    { ...known, password: "short" }, { email: "no address", password: known.password }])
    answers.push(await browser().send("signIn", body));
  for (const answer of answers)
    assert.deepEqual(answer, { status: 401, set: null, retry: null, body: { error: "refused" } });

  const { email, password } = known;
  for (const [body, fields] of [
    [{}, { email: "required", password: "required" }], [{ email, password: "" }, { password: "required" }],
    [{ email: 7, password }, { email: "invalid" }], [{ email, password, admin: true }, { admin: "not_supported" }],
  ]) assert.deepEqual((await browser().send("signIn", body)).body, { error: "invalid", fields });
  assert.equal((await browser().send("signIn", { email, password: "x".repeat(4096) })).status, 413);
});

test("tries are limited against the clock, per account and per network address", async () => {
  const known = await person();
  time += limits.windowMs;
  for (let i = 0; i < limits.attempts; i++)
    assert.equal((await browser().send("signIn", { ...known, password: fresh() })).status, 401);
  const blocked = await browser().send("signIn", known);
  assert.deepEqual([blocked.status, blocked.retry, blocked.body], [429, "60", { error: "too_many", retryAfterMs: 60_000 }]);
  time += limits.windowMs - 1;
  assert.deepEqual((await browser().send("signIn", known)).body, { error: "too_many", retryAfterMs: 1 });
  time += 1;
  assert.equal((await browser().send("signIn", known)).status, 200);

  // Many accounts from one address. The short password keeps this from hashing thirty times.
  const from = caller => ({ "x-caller": caller });
  for (let i = 0; i < limits.addressAttempts; i++)
    assert.equal((await browser().send("signIn", { email: address(), password: "short" }, from("192.0.2.1"))).status, 401);
  assert.equal((await browser().send("signIn", known, from("192.0.2.1"))).status, 429);
  assert.equal((await browser().send("signIn", known, { "x-forwarded-for": "192.0.2.1" })).status, 200, "another header is not read");
  assert.equal((await browser().send("signIn", known, from("192.0.2.2"))).status, 200);
});

test("strangers cannot keep an owner out by using up the tries", async () => {
  const from = caller => ({ "x-caller": caller });
  const known = await person();
  const home = browser();
  time += limits.windowMs;
  const wrong = () => ({ ...known, password: fresh() });
  for (let i = 0; i < limits.attempts; i++)
    assert.equal((await browser().send("signIn", wrong(), from("192.0.2.66"))).status, 401);
  assert.equal((await browser().send("signIn", wrong(), from("192.0.2.66"))).status, 429);
  assert.equal((await home.send("signIn", known, from("192.0.2.1"))).status, 200, "one stranger, and the owner elsewhere");
  assert.match(home.device, /^__Host-souqak-device=[a-f0-9]{32}\.[a-f0-9]{64}$/);
  await home.send("signOut");

  // Many networks together fill the account's own limit. The short password keeps this from hashing.
  for (let i = 0; i < limits.accountAttempts; i++)
    await browser().send("signIn", { ...known, password: "short" }, from("198.51.100." + i));
  assert.equal((await browser().send("signIn", known, from("192.0.2.2"))).status, 429, "a new browser has to wait");
  assert.equal((await home.send("signIn", known, from("192.0.2.2"))).status, 200, "a known one does not");

  // What a browser shows is good for one account and one password only, and nobody can make it up.
  const other = await signedIn();
  for (const cookie of [other.browser.device, home.device.slice(0, -1) + (home.device.endsWith("0") ? "1" : "0"),
    "__Host-souqak-device=" + "0".repeat(32) + "." + "0".repeat(64), "__Host-souqak-device=x"])
    assert.equal((await browser().send("signIn", known, { ...from("192.0.2.3"), cookie })).status, 429, cookie);

  // It has its own small limit, wherever it is.
  time += limits.windowMs;
  for (let i = 0; i < limits.attempts; i++)
    assert.equal((await home.send("signIn", wrong(), from("203.0.113." + i))).status, 401);
  assert.equal((await home.send("signIn", known, from("203.0.113.99"))).status, 429);
  assert.equal((await browser().send("signIn", known, from("192.0.2.4"))).status, 200);
});

test("trouble in the middle of a sign-in leaves the person with a session that works", async t => {
  const own = await signedIn();
  const log = t.mock.method(console, "error", () => {});
  const send = async over => {
    const troubled = createAccounts(database, { origin }, { security: { ...security, authFor: () => ({ ...auth, ...over }) } });
    const response = await guarded(troubled, "POST", signIn)(new Request(origin, {
      method: "POST", body: JSON.stringify({ email: own.email, password: own.password }),
      headers: { host: "shop.example", origin, "content-type": "application/json", cookie: own.browser.cookie },
    }));
    return { status: response.status, session: response.headers.getSetCookie()[0]?.split(";")[0] };
  };
  const lost = async () => { throw Error("Database unavailable"); };
  // Nothing was given to the browser, so what it has must still work.
  assert.deepEqual(await send({ resolve: lost }), { status: 503, session: undefined });
  assert.equal((await who.person(own.browser.headers)).accountId, own.id);
  // The new session works, although the earlier one could not be ended.
  const { status, session } = await send({ signOut: lost });
  assert.equal(status, 200);
  assert.equal((await who.person(withCookie(session))).accountId, own.id);
  assert.equal(log.mock.callCount(), 2);
});

test("a request from another site, another host or by another method changes nothing", async () => {
  const own = await signedIn();
  for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, { origin: "https://shop.example.evil.example" },
    { origin: "http://shop.example" }, { host: "evil.example" }]) {
    for (const route of ["signIn", "signOut"]) {
      const refused = await own.browser.send(route, { email: own.email, password: own.password }, headers);
      assert.deepEqual([refused.status, refused.set, refused.body], [403, null, { error: "denied" }], JSON.stringify(headers));
    }
  }
  const without = await routes.signOut(new Request(origin, { method: "POST", headers: { host: "shop.example", cookie: own.browser.cookie } }));
  assert.equal(without.status, 403, "a write without an origin");
  const read = await routes.signOut(new Request(origin, { headers: { host: "shop.example", cookie: own.browser.cookie } }));
  assert.deepEqual([read.status, read.headers.get("allow")], [405, "POST"]);
  assert.equal((await who.person(own.browser.headers)).accountId, own.id, "still signed in");
});

test("a sign-in that still waits for a code sets the cookie and opens nothing", async () => {
  // Stands in for the two-step sign-in: the password is right, but no session answers yet.
  const known = await person();
  const early = [];
  const waiting = createAccounts(database, { origin }, {
    security: { ...security, authFor: () => ({ ...auth, resolve: async () => null }) }, rememberEmail: async (_person, email) => { early.push(email); },
  });
  const response = await guarded(waiting, "POST", signIn)(new Request(origin, {
    method: "POST", headers: { host: "shop.example", origin, "content-type": "application/json" }, body: JSON.stringify(known),
  }));
  assert.deepEqual([response.status, await response.json()], [200, { result: { next: "code" } }]);
  assert.deepEqual(early, [], "the profile hears nothing before the code");
  const cookie = response.headers.get("set-cookie").split(";")[0];
  assert.equal(await waiting.who.person(withCookie(cookie)), null);
  assert.equal(await waiting.who.businesses(withCookie(cookie)), null);
});

test("the profile's trouble does not stop a sign-in, and no address reaches the log", async t => {
  const known = await person();
  const log = t.mock.method(console, "error", () => {});
  const troubled = createAccounts(database, { origin }, {
    security, rememberEmail: async (_person, email) => { throw new Error("cannot keep " + email); },
  });
  const response = await guarded(troubled, "POST", signIn)(new Request(origin, {
    method: "POST", headers: { host: "shop.example", origin, "content-type": "application/json" }, body: JSON.stringify(known),
  }));
  assert.equal(response.status, 200);
  assert.equal(log.mock.callCount(), 1);
  assert.ok(!JSON.stringify(log.mock.calls[0].arguments).includes(known.email));
});
