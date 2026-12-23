// Two people taking the last use of a coupon at the same moment. The embedded database has one connection
// and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/coupons-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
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

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

/** A new PostgreSQL in its own temporary folder, stopped and deleted after the test. */
async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-coupon-"));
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
  const { auth, a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { auth, a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

test("two checks of one person at the same moment cannot both pass the limit", { timeout: 120_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  await admin(`UPDATE souqak.coupon_try_settings SET wrong_codes=1;
    INSERT INTO souqak.shopper_baskets (account_id) VALUES ('${a.id}');
    INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
    VALUES ('${a.id}','shop-a-cup',1,false,'shop-a-cup','shop-a',false)`);
  const check = async (query, code) =>
    (await query("SELECT souqak.check_coupon($1,'{}'::jsonb) AS answer", [code])).rows[0].answer.outcome;

  let second, waited = true;
  const first = await db.transaction({ personId: a.id }, async query => {
    const answer = await check(query, "GUESS1");
    second = db.transaction({ personId: a.id }, other => check(other, "GUESS2")).finally(() => { waited = false; });
    await delay(500);
    assert.ok(waited, "the second check waits for the first");
    return answer;
  });
  assert.deepEqual([first, await second], ["unknown", "too_many"]);
});

test("the last use of a coupon goes to one of two orders", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  // What the orders piece does: its own function, run by the owner, calls ours inside its transaction.
  await admin(`SET ROLE sq_owner;
    CREATE FUNCTION souqak.take_code(new_order text) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
      SELECT souqak.use_coupon(new_order, 'LAST', '[{"line":"1","productId":"shop-a-cup","amountMinor":101}]')
    $$;
    GRANT EXECUTE ON FUNCTION souqak.take_code(text) TO sq_app;
    INSERT INTO souqak.coupons (id, merchant_id, name, code, kind, value, currency, use_limit, every_product,
      starts_on, ends_on, state)
    VALUES ('c-1','shop-a','Last','LAST','percent',20,'SAR',1,true,'2026-01-01','2099-12-31','active');
    RESET ROLE`);
  const take = async (query, order) => (await query("SELECT souqak.take_code($1) AS answer", [order])).rows[0].answer;

  let second, waited = true;
  const first = await db.transaction({ personId: a.id }, async query => {
    const answer = await take(query, "order-1");
    second = db.transaction({ personId: b.id }, other => take(other, "order-2")).finally(() => { waited = false; });
    await delay(500);
    assert.ok(waited, "the second order waits for the first");
    return answer;
  });
  assert.equal(first.outcome, "ok");
  assert.equal((await second).outcome, "used_up");
  assert.deepEqual(await admin("SELECT order_id FROM souqak.coupon_uses"), [{ order_id: "order-1" }]);
});
