// The real route files with their settings, on embedded PostgreSQL.
// Run with: node --test tests/account-routes.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET } from "../app/api/account/route.ts";
import { GET as profile } from "../app/api/account/profile/route.ts";
import { POST as requestContact } from "../app/api/account/profile/email/route.ts";
import { POST as confirmContact } from "../app/api/account/profile/email/confirm/route.ts";
import { POST as register } from "../app/api/account/register/route.ts";
import { POST as confirmRegistration } from "../app/api/account/register/confirm/route.ts";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as signOut } from "../app/api/account/sign-out/route.ts";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth, limits } from "../lib/server/auth.ts";
import { createDatabase } from "../lib/server/db.ts";
import { app, createAccounts, readSettings } from "../lib/server/request.ts";
import { createAccountSecurity } from "../lib/server/security.ts";
import { prepare } from "./fixtures/app-database.mjs";
import { embeddedPool } from "./fixtures/embedded-pool.mjs";

const origin = "https://shop.example";
const fresh = () => randomBytes(24).toString("hex");
const ask = (route, method, { cookie, body } = {}) => route(new Request(origin + "/api/account", {
  method, headers: { host: "shop.example", "x-caller": "192.0.2.1", ...(cookie && { cookie }),
    ...(method === "POST" && { origin, "content-type": "application/json" }) },
  body: body && JSON.stringify(body),
}));
const read = async response => [response.status, await response.json()];
const verificationRoutes = [register, confirmRegistration, requestContact, confirmContact];
const routes = [[GET, "GET"], [signIn, "POST"], [signOut, "POST"], ...verificationRoutes.map(route => [route, "POST"])];

test("without a database every account route is closed", async () => {
  delete process.env.SOUQAK_DATABASE_URL;
  for (const [route, method] of routes) assert.deepEqual(await read(await ask(route, method)), [404, { error: "missing" }]);
  assert.equal(await app(), null);
});

test("the settings are refused unless they are safe", () => {
  const header = "x-caller";
  const accepted = (SOUQAK_ORIGIN, SOUQAK_ADDRESS_HEADER) => readSettings({ SOUQAK_ORIGIN, SOUQAK_ADDRESS_HEADER });
  assert.deepEqual(accepted(origin, header), { origin, addressHeader: header });
  for (const here of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"])
    assert.deepEqual(accepted(here), { origin: here, addressHeader: undefined });
  for (const wrong of [undefined, "", "shop.example", origin + "/", origin + "/shop", origin + ":443", "HTTPS://shop.example",
    "http://shop.example", "http://localhost.evil.example", "ftp://localhost", "null"])
    assert.throws(() => accepted(wrong, header), { code: "SOUQAK_ORIGIN" }, String(wrong));
  for (const wrong of [undefined, "", "x caller", "x-caller,x-other"])
    assert.throws(() => accepted(origin, wrong), { code: "SOUQAK_ADDRESS_HEADER" }, String(wrong));
});

test("callers are told apart by network, and cookies have a name for each local server", () => {
  const { address } = createAccounts({}, { origin, addressHeader: "x-caller" }, {});
  const of = value => address(new Headers(value === undefined ? {} : { "x-caller": value }));
  assert.equal(of(" 192.0.2.1 "), "192.0.2.1");
  assert.equal(of("::ffff:192.0.2.1"), "192.0.2.1");
  // One customer has a whole /64.
  assert.equal(of("2001:db8:1:2::1"), of("2001:0DB8:1:2:ffff:ffff:ffff:ffff"));
  assert.notEqual(of("2001:db8:1:2::1"), of("2001:db8:1:3::1"));
  assert.equal(of("fe80::1%eth0"), of("fe80::2"));
  assert.equal(of("::1"), "0:0:0:0");
  for (const odd of [undefined, "", "192.0.2.1, 192.0.2.2", "192.0.2.1:80", "someone"]) assert.equal(of(odd), "unknown", odd);
  assert.equal(createAccounts({}, { origin }, {}).address(new Headers({ "x-caller": "192.0.2.1" })), undefined);

  const local = createAccounts({}, { origin: "http://localhost:3000" }, {});
  assert.match(local.cookie.write("a".repeat(64)), /^souqak-session-3000=a{64}; /);
  assert.match(local.device.write(null), /^souqak-device-3000=; Path=\/; Max-Age=0; HttpOnly; /);
});

test("with a database the route files sign in, answer and sign out", async t => {
  const pglite = new PGlite();
  after(() => pglite.close());
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, randomUUID(), randomUUID());
  const { pool } = embeddedPool(pglite, "souqak_app");
  // Loses the connection at the COMMIT of the statements that a test names.
  let losing;
  const database = createDatabase({ ...pool, async connect() {
    const client = await pool.connect();
    let hit = false;
    return { ...client, async query(sent) {
      if (losing?.test(sent.text)) hit = true;
      if (hit && sent.text === "COMMIT") throw Error("Connection terminated");
      return client.query(sent);
    }, async release() {
      // The one embedded connection goes on, so what was lost must be closed here.
      if (hit) await pglite.exec("ROLLBACK");
      client.release();
    } };
  } });
  let code;
  const auth = createStoredAuth(Date.now, (_to, _purpose, proof) => { code = proof; },
    createPostgresAccountStore((sql, values) => database.query(null, sql, values)));
  const known = { email: fresh() + "@example.invalid", password: fresh() };
  await auth.register(known.email, known.password);
  assert.ok((await auth.confirm(code, known.password)).ok);

  const log = t.mock.method(console, "error", () => {});
  globalThis.souqakDatabase = Promise.resolve(database);
  Object.assign(process.env, { SOUQAK_DATABASE_URL: "postgres://unused.invalid/unused", SOUQAK_ORIGIN: origin });
  t.after(() => {
    delete globalThis.souqakDatabase;
    for (const name of ["SOUQAK_DATABASE_URL", "SOUQAK_ORIGIN", "SOUQAK_ADDRESS_HEADER"]) delete process.env[name];
  });
  // A missing setting is an answer of ours, and the log names the setting.
  assert.deepEqual(await read(await ask(GET, "GET")), [503, { error: "unavailable" }]);
  assert.deepEqual(log.mock.calls.at(-1).arguments, ["A route failed:", "SOUQAK_ADDRESS_HEADER"]);
  process.env.SOUQAK_ADDRESS_HEADER = "x-caller";

  assert.deepEqual(await read(await ask(GET, "GET")), [401, { error: "signed_out" }]);
  const login = await ask(signIn, "POST", { body: known });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(";")[0];
  const [status, { result }] = await read(await ask(GET, "GET", { cookie }));
  assert.deepEqual([status, result.businesses, result.staff], [200, [], []]);
  // Signing in hands the typed address to the profile, which has no other way to know it.
  const shown = await ask(profile, "GET", { cookie });
  assert.equal(shown.status, 200);
  assert.ok(JSON.stringify(await shown.json()).includes(`"email":"${known.email}"`));

  // Nothing is written by asking, so nobody is told that something may be saved.
  for (const lost of [/\.session\(/, /my_memberships/, /my_staff_rights/]) {
    losing = lost;
    assert.deepEqual(await read(await ask(GET, "GET", { cookie })), [503, { error: "unavailable" }], String(lost));
  }
  losing = /\.end_session\(/;
  assert.deepEqual(await read(await ask(signOut, "POST", { cookie })), [503, { error: "unconfirmed" }]);
  losing = undefined;
  assert.equal((await ask(signOut, "POST", { cookie })).status, 200);
  assert.equal((await ask(GET, "GET", { cookie })).status, 401);
});

test("the local verification routes use a private inbox and the stored account lifecycle", async t => {
  const pglite = new PGlite();
  const localOrigin = "http://127.0.0.1:4371";
  const settings = { origin: localOrigin };
  const savedUrl = process.env.SOUQAK_DATABASE_URL;
  const savedOrigin = process.env.SOUQAK_ORIGIN;
  t.after(async () => {
    delete globalThis.souqakAccounts;
    delete globalThis.souqakDatabase;
    if (savedUrl === undefined) delete process.env.SOUQAK_DATABASE_URL;
    else process.env.SOUQAK_DATABASE_URL = savedUrl;
    if (savedOrigin === undefined) delete process.env.SOUQAK_ORIGIN;
    else process.env.SOUQAK_ORIGIN = savedOrigin;
    await pglite.close();
  });
  await prepare({ exec: sql => pglite.exec(sql), query: (sql, values) => pglite.query(sql, values) }, randomUUID(), randomUUID());
  const { pool, as } = embeddedPool(pglite, "souqak_app");
  const database = createDatabase(pool);
  globalThis.souqakDatabase = Promise.resolve(database);
  Object.assign(process.env, { SOUQAK_DATABASE_URL: "postgres://unused.invalid/unused", SOUQAK_ORIGIN: localOrigin });

  const post = (route, path, body, { cookie, accountId, sentOrigin = localOrigin } = {}) =>
    route(new Request(localOrigin + "/api/account" + path, {
      method: "POST",
      headers: {
        host: new URL(localOrigin).host, origin: sentOrigin, "content-type": "application/json",
        ...(cookie && { cookie }), ...(accountId && { "x-souqak-account": accountId }),
      },
      body: JSON.stringify(body),
    }));
  const send = (route, path, body, actor) => post(route, path, body, actor).then(read);
  const current = cookie => GET(new Request(localOrigin + "/api/account", {
    headers: { host: new URL(localOrigin).host, cookie },
  })).then(read);
  const newAddress = () => fresh() + "@example.invalid";
  const known = () => ({ email: newAddress(), password: fresh() });
  const confirmation = { next: "confirm" };
  const confirmed = { next: "sign-in" };

  assert.deepEqual(await send(register, "/register", known()), [503, { error: "registration_closed" }]);
  assert.deepEqual(await send(confirmRegistration, "/register/confirm", {}), [503, { error: "registration_closed" }]);
  assert.deepEqual(await send(requestContact, "/profile/email", {}), [503, { error: "unavailable" }]);
  assert.deepEqual(await send(confirmContact, "/profile/email/confirm", {}), [503, { error: "unavailable" }]);

  let time = Date.now();
  const inbox = [];
  const security = createAccountSecurity({
    database,
    clock: () => time,
    deliver: (to, purpose, code) => { inbox.push({ to, purpose, code }); },
    contactInbox: (to, code) => { inbox.push({ to, purpose: "contact", code }); },
  });
  const parts = { security, testVerification: true };
  assert.equal(createAccounts(database, { origin }, parts).testVerification, false);
  globalThis.souqakAccounts = { database, accounts: createAccounts(database, settings, parts) };
  const proofFor = (to, purpose) => {
    const message = inbox.at(-1);
    assert.equal(message?.to, to);
    assert.equal(message.purpose, purpose);
    return message.code;
  };

  assert.deepEqual(await send(register, "/register", known(), { sentOrigin: origin }), [403, { error: "denied" }]);
  assert.deepEqual(await send(register, "/register", { email: "outside@example.com", password: fresh() }),
    [400, { error: "invalid", fields: { email: "invalid" } }]);
  assert.equal(inbox.length, 0);

  const begin = ({ email, password }) => send(register, "/register", { email, password });
  const finish = (code, password) => send(confirmRegistration, "/register/confirm", { code, password });
  const login = async credentials => {
    const response = await post(signIn, "/sign-in", credentials);
    assert.deepEqual(await read(response), [200, { result: { next: "done" } }]);
    const cookie = response.headers.getSetCookie()[0].split(";")[0];
    const [status, body] = await current(cookie);
    assert.equal(status, 200);
    return { cookie, accountId: body.result.accountId };
  };
  const owner = known();
  assert.deepEqual(await begin(owner), [200, { result: confirmation }]);
  const expired = proofFor(owner.email, "confirmation");
  assert.deepEqual(await send(signIn, "/sign-in", owner), [401, { error: "refused" }]);
  time += limits.confirmationMs;
  assert.deepEqual(await finish(expired, owner.password), [401, { error: "refused" }]);
  assert.deepEqual(await begin(owner), [200, { result: confirmation }]);
  const ready = proofFor(owner.email, "confirmation");
  assert.ok(ready !== expired, "reissuing produces a different proof");
  assert.deepEqual(await finish(ready, fresh()), [401, { error: "refused" }]);
  assert.deepEqual(await finish(ready, owner.password), [200, { result: confirmed }]);
  assert.deepEqual(await finish(ready, owner.password), [401, { error: "refused" }]);

  const control = known();
  assert.deepEqual(await begin(control), [200, { result: confirmation }]);
  assert.deepEqual(await finish(proofFor(control.email, "confirmation"), control.password), [200, { result: confirmed }]);
  const first = await login(owner);
  const second = await login(owner);
  const other = await login(control);
  assert.equal(first.accountId, second.accountId);
  assert.notEqual(first.accountId, other.accountId);

  const requestChange = (actor, email) =>
    send(requestContact, "/profile/email", { email, password: owner.password }, actor);
  const verifyChange = (actor, code) => send(confirmContact, "/profile/email/confirm", { code }, actor);
  const earlierAddress = newAddress();
  const nextAddress = newAddress();
  assert.deepEqual(await requestChange(undefined, earlierAddress), [401, { error: "signed_out" }]);
  assert.deepEqual(await requestChange({ ...first, accountId: other.accountId }, earlierAddress), [409, { error: "other_account" }]);
  assert.equal(inbox.length, 3);
  assert.deepEqual(await requestChange(first, earlierAddress), [200, { result: confirmation }]);
  const earlier = proofFor(earlierAddress, "contact");
  assert.deepEqual(await requestChange(second, nextAddress), [200, { result: confirmation }]);
  const newest = proofFor(nextAddress, "contact");
  assert.deepEqual(await verifyChange(first, earlier), [401, { error: "refused" }]);
  assert.deepEqual(await verifyChange(other, newest), [401, { error: "refused" }]);
  assert.deepEqual(await verifyChange({ ...second, accountId: other.accountId }, newest), [409, { error: "other_account" }]);
  assert.deepEqual(await verifyChange(first, newest), [401, { error: "refused" }]);
  assert.deepEqual(await send(signIn, "/sign-in", { ...owner, email: nextAddress }), [401, { error: "refused" }]);
  const changed = await post(confirmContact, "/profile/email/confirm", { code: newest }, second);
  assert.deepEqual(await read(changed), [200, { result: confirmed }]);
  assert.match(changed.headers.getSetCookie()[0], /Max-Age=0/);
  for (const { cookie } of [first, second]) assert.deepEqual(await current(cookie), [401, { error: "signed_out" }]);
  assert.equal((await current(other.cookie))[1].result.accountId, other.accountId);
  assert.deepEqual(await as(null, "SELECT account_id FROM auth_private.sessions ORDER BY account_id"), [{ account_id: other.accountId }]);
  assert.deepEqual(await send(signIn, "/sign-in", owner), [401, { error: "refused" }]);
  const updated = await login({ ...owner, email: nextAddress });
  assert.equal(updated.accountId, first.accountId);
  assert.deepEqual(await verifyChange(updated, newest), [401, { error: "refused" }]);
});
