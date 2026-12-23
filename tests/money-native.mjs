// Two members of one store ask for the same money at the same moment. The embedded database has one
// connection and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/money-native.mjs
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
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { nameOwners } from "./fixtures/team-people.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

/** A new PostgreSQL in its own temporary folder, stopped and deleted after the test. */
async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-money-"));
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
  t.diagnostic("Native PostgreSQL " + (await admin.query("SHOW server_version")).rows[0].server_version);
  const { a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

test("two withdrawals of the same money", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  // Both are owners of shop-a, and the password step has its own tests.
  await admin(`CREATE OR REPLACE FUNCTION souqak.password_confirmed(step text) RETURNS boolean
    LANGUAGE sql STABLE AS 'SELECT true'`);
  const rights = ["vendor.money.read", "vendor.money.withdraw"];
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id=$2", [rights, a.id]);
  await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,$2) ON CONFLICT DO NOTHING", [b.id, rights]);
  await nameOwners(admin, { "shop-a": [a.id, b.id] });
  await admin(`INSERT INTO money.destinations VALUES ('shop-a','Main','Example Bank','4821',1)`);
  await admin(`WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
      VALUES ('test','withdrawal_cancelled','shop-a',gen_random_uuid(),1000,now(),'test') RETURNING id)
    INSERT INTO money.entries SELECT id, l.account, l.amount FROM made,
      (VALUES ('store',1000),('bank',-1000)) l(account, amount)`);

  const identity = person => ({ personId: person.id, businessId: "shop-a" });
  const withdraw = async (query, amount) =>
    (await query("SELECT souqak.money_withdraw($1,$2) AS answer", [randomUUID(), amount])).rows[0].answer.outcome;
  const balance = async () => Number((await one(
    "SELECT money.available('shop-a') AS available")).available);

  await t.test("the second one waits for the first and reads what it took", async () => {
    let finish, done;
    const mayEnd = new Promise(resolve => { finish = resolve; });
    const worked = new Promise((resolve, reject) => {
      done = db.transaction(identity(a), async query => {
        resolve(await withdraw(query, 700));
        await mayEnd;
      });
      done.catch(reject);
    });
    assert.equal(await worked, "ok");
    let settled = false;
    const waiting = db.transaction(identity(b), query => withdraw(query, 700)).finally(() => { settled = true; });
    waiting.catch(() => {});
    let blocked = false;
    try {
      for (let tries = 0; tries < 80 && !blocked && !settled; tries++) {
        blocked = (await one(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE usename='souqak_app' AND wait_event_type='Lock'`)).n > 0;
        if (!blocked) await delay(20);
      }
    } finally {
      finish();
    }
    await done;
    assert.equal(await waiting, "too_much");
    assert.ok(blocked, "the second one must wait for the first");
    assert.equal(await balance(), 300);
  });

  await t.test("25 times at once: never more than there is", async () => {
    for (let round = 0; round < 25; round++) {
      // Put back what is there to 1000.
      await admin(`WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
          SELECT 'round-' || $1, 'withdrawal_cancelled','shop-a',gen_random_uuid(), 1000 - money.available('shop-a'),
            now(),'test' WHERE money.available('shop-a') < 1000 RETURNING id, gross_minor)
        INSERT INTO money.entries SELECT id, l.account, l.sign * gross_minor FROM made,
          (VALUES ('store',1),('bank',-1)) l(account, sign)`, [round]);
      const answers = await Promise.all([a, b].map(person =>
        db.transaction(identity(person), query => withdraw(query, 600))));
      assert.deepEqual(answers.sort(), ["ok", "too_much"], "round " + round);
      assert.equal(await balance(), 400);
    }
  });
});
