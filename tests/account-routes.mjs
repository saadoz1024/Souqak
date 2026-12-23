// The real route files with their settings, on embedded PostgreSQL.
// Run with: node --test tests/account-routes.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET } from "../app/api/account/route.ts";
import { GET as profile } from "../app/api/account/profile/route.ts";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as signOut } from "../app/api/account/sign-out/route.ts";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth } from "../lib/server/auth.ts";
import { createDatabase } from "../lib/server/db.ts";
import { app, createAccounts, readSettings } from "../lib/server/request.ts";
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
const routes = [[GET, "GET"], [signIn, "POST"], [signOut, "POST"]];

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
