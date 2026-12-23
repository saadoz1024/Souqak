// What only two real connections can show: two changes of one person at the very same moment.
// The rest is in tests/addresses.mjs and tests/profile.mjs, where everybody waits for one connection.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/people-lists-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { addAddress, addressLimit, changeAddress } from "../lib/server/addresses.ts";
import { setWatched } from "../lib/server/lists.ts";
import { createDatabase } from "../lib/server/db.ts";
import { confirmPhone, requestPhoneCode } from "../lib/server/profile.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";
const home = {
  country: "SA", firstName: "Sample", lastName: "Shopper", region: "riyadh", city: "Riyadh",
  buildingType: "villa", postalCode: "00000", phone: "0500000000", fullAddress: "Sample street",
};

test("two changes of one person at the same moment", { timeout: 90_000 }, async t => {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-lists-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const appPassword = randomBytes(32).toString("hex");
  let server, log, admin, pool;
  t.after(async () => {
    try {
      await Promise.all([admin?.end(), pool?.end()]);
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
          await exited;
        }
      } finally {
        await log?.close();
      }
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");
  const connection = { host, port, database: "postgres", ssl: false,
    connectionTimeoutMillis: 3_000, query_timeout: 10_000 };
  for (let attempt = 0; !admin; attempt++) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || attempt === 60) throw error;
      await delay(150);
    }
  }
  const { a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4 });
  const db = createDatabase(pool);
  const person = {
    accountId: a.id,
    query: (sql, values) => db.query({ personId: a.id }, sql, values),
  };
  const together = (...work) => Promise.all(work);
  const count = async table => (await admin.query(`SELECT count(*)::int AS n FROM souqak.${table}`)).rows[0].n;

  // The same key twice: one address.
  const key = randomUUID();
  const clicks = await together(addAddress(person, key, home), addAddress(person, key, home));
  assert.deepEqual(clicks.map(answer => answer.ok), [true, true]);
  assert.equal(await count("shopper_addresses"), 1);

  // Two edits of the same version: one is saved.
  const edits = await together(...["Abha", "Dammam"].map(city =>
    changeAddress(person, key, "edit", "1", { ...home, city })));
  assert.deepEqual(edits.map(answer => answer.ok ? "saved" : answer.code).sort(), ["saved", "stale"]);

  // Two more for the last free place: one is added.
  for (let held = 1; held < addressLimit - 1; held++) assert.ok((await addAddress(person, randomUUID(), home)).ok);
  const last = await together(addAddress(person, randomUUID(), home), addAddress(person, randomUUID(), home));
  assert.deepEqual(last.map(answer => answer.ok ? "added" : answer.code).sort(), ["added", "full"]);
  assert.equal(await count("shopper_addresses"), addressLimit);

  // A double click on "send me a code": one message. A double click on the code: saved once.
  const sent = [];
  const send = async (_phone, code) => { sent.push(code); };
  const asked = randomUUID();
  const requests = await together(requestPhoneCode(person, send, asked, "0500000001"),
    requestPhoneCode(person, send, asked, "0500000001"));
  assert.deepEqual(requests.map(answer => answer.ok), [true, true]);
  assert.equal(sent.length, 1);
  const confirmed = await together(confirmPhone(person, asked, sent[0]), confirmPhone(person, asked, sent[0]));
  assert.deepEqual(confirmed.map(answer => answer.value?.profile.phone), ["+966500000001", "+966500000001"]);

  // Two hearts for the last free place of the 500: one is kept.
  await admin.query("UPDATE souqak.memberships SET permissions = ARRAY['investor.watchlist.own'] WHERE user_id=$1", [a.id]);
  await admin.query("INSERT INTO souqak.stores (id, active) SELECT 'many-' || n, true FROM generate_series(1, 501) n");
  // An investor sees only a store that agreed.
  await admin.query(`INSERT INTO souqak.investor_consent
    SELECT unnest(ARRAY['many-500', 'many-501']), true, true, true, true, 1, now()`);
  await admin.query(`INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id)
    SELECT $1, 'shop-a', 'investment', 'many-' || n FROM generate_series(1, 499) n`, [a.id]);
  const member = {
    accountId: a.id, merchantId: "shop-a",
    memberships: [{ userId: a.id, merchantId: "shop-a", active: true, permissions: ["investor.watchlist.own"] }],
    query: (sql, values) => db.query({ personId: a.id, businessId: "shop-a" }, sql, values),
  };
  const hearts = await together(setWatched(member, "many-500", true), setWatched(member, "many-501", true));
  assert.deepEqual(hearts.map(answer => answer.ok ? "kept" : answer.code).sort(), ["full", "kept"]);
  assert.equal(await count("business_hearts"), 500);
});
