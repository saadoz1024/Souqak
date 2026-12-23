// The app's one connection where only real connections can show it: many requests at once, time
// limits, cancellation, and one connection used by two people. Who may see what is in
// tests/app-database.mjs. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/app-database-native.mjs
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
import { appDatabase, createDatabase } from "../lib/server/db.ts";
import { createDatabaseShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { customers, prepare, refusedLogins } from "./fixtures/app-database.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

test("one limited login keeps every request to its own person", { timeout: 90_000 }, async t => {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-appdb-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const appPassword = randomBytes(32).toString("hex");
  const pools = [];
  let server, log, admin, db;
  const envBefore = process.env.SOUQAK_DATABASE_URL;
  t.after(async () => {
    if (envBefore === undefined) delete process.env.SOUQAK_DATABASE_URL;
    else process.env.SOUQAK_DATABASE_URL = envBefore;
    try {
      await Promise.all([db?.close(), admin?.end(), ...pools.map(pool => pool.end())]);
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

  const url = (user, password) => `postgresql://${user}:${password}@${host}:${port}/postgres`;
  process.env.SOUQAK_DATABASE_URL = url("souqak_app", appPassword) + "?sslmode=disable";
  db = await appDatabase();
  assert.ok(db);
  assert.equal(await appDatabase(), db);

  const basket = createShopperBasket(auth, () => true, db.forAccount());
  const asA = { personId: a.id, businessId: "shop-a" };
  const asB = { personId: b.id, businessId: "shop-b" };
  const single = (options = {}) => {
    const pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 1, ...options });
    pools.push(pool);
    return createDatabase(pool);
  };
  const who = `SELECT pg_backend_pid() AS pid, coalesce(current_setting('souqak.person_id', true),'') AS person,
    coalesce(current_setting('souqak.merchant_id', true),'') AS business`;
  const state = async query => (await query(who)).rows[0];
  const itemsSql = "SELECT slug, quantity FROM souqak.shopper_items ORDER BY slug";

  for (const [{ session }, shop, quantity] of [[a, "shop-a", 1], [b, "shop-b", 2]]) {
    const selection = await basket.select(session, shop + "-cup");
    await basket.write(session, "0", { type: "quantity", slug: shop + "-cup", quantity, selection });
  }

  await t.test("the configured app connection serves two people and refuses other logins", async () => {
    const read = createDatabaseShopperBasketReader(auth, () => true, db);
    for (const [{ session }, slug, quantity] of [[a, "shop-a-cup", 1], [b, "shop-b-cup", 2]])
      assert.deepEqual((await read(session)).items.map(i => [i.slug, i.quantity]), [[slug, quantity]]);
    for (const [user, password] of [["fixture", adminPassword], ...refusedLogins.map(login => [login, appPassword])])
      await assert.rejects(single({ user, password }).transaction(asA, async () => {}), /not allowed/, user);
    await assert.rejects(single({ password: "wrong" }).transaction(asA, async () => {}), { message: "Database unavailable" });
  });

  await t.test("the app's connection keeps its limits, also when it is used again", async () => {
    const limits = async query => {
      const seen = [(await state(query)).pid];
      for (const name of ["statement_timeout", "lock_timeout", "idle_in_transaction_session_timeout", "search_path", "jit"])
        seen.push((await query("SHOW " + name)).rows[0][name]);
      return seen;
    };
    const [pid, ...first] = await db.transaction(null, limits);
    assert.deepEqual(first, ["5s", "3s", "10s", "pg_catalog,pg_temp", "off"]);
    assert.deepEqual(await db.transaction(null, limits), [pid, ...first]);
  });

  await t.test("errors, timeouts and cancellation clear the person on the same connection", async () => {
    const one = single({ statement_timeout: 300, idle_in_transaction_session_timeout: 400 });
    const clean = async expectedPid => {
      const after = await one.transaction(null, state);
      assert.equal(after.person, "");
      assert.equal(after.business, "");
      if (expectedPid) assert.equal(after.pid, expectedPid);
      assert.deepEqual((await one.query(null, itemsSql)).rows, []);
      // The next person on this connection gets their own rows, unchanged.
      assert.deepEqual((await one.query(asB, itemsSql)).rows, [{ slug: "shop-b-cup", quantity: 2 }]);
      assert.deepEqual((await one.query(asA, itemsSql)).rows, [{ slug: "shop-a-cup", quantity: 1 }]);
      return after.pid;
    };
    const pid = await clean();
    const change = "UPDATE souqak.shopper_items SET quantity=50 WHERE slug='shop-a-cup'";

    await assert.rejects(one.transaction(asA, async query => { await query(change); throw Error("boom"); }), /boom/);
    await clean(pid);
    await assert.rejects(one.transaction(asA, async query => { await query(change); await query("SELECT 1/0"); }), { code: "22012" });
    await clean(pid);
    await assert.rejects(one.transaction(asA, async query => {
      await query(change);
      await query("SELECT 1/0").catch(() => {});
    }), /Transaction failed/);
    await clean(pid);
    // Statements that nobody waits for, or that fail together.
    await assert.rejects(one.transaction(asA, async query => { await query(change); void query("SELECT 1/0"); }), /Transaction failed/);
    await clean(pid);
    await assert.rejects(one.transaction(asA, async query => {
      await query(change);
      void query("SELECT $1::jsonb", [{ amount: 5n }]);
    }), /Transaction failed/);
    await clean(pid);
    await assert.rejects(one.transaction(asA, async query => {
      const both = [query("SELECT 1/0"), query("SELECT 2/0")];
      await both[0];
      await both[1];
    }), { code: "22012" });
    await clean(pid);
    await assert.rejects(one.transaction(asA, query => query("/* x */ COMMIT")), /Transaction control/);
    await clean(pid);
    await assert.rejects(one.transaction(asA, async query => { await query(change); await query("SELECT pg_sleep(2)"); }), { code: "57014" });
    await clean(pid);
    // Settings a repository sets for the whole session are cleared as well.
    await one.transaction(asA, query => query("SELECT set_config('souqak.person_id',$1,false), set_config('search_path','public',false)", [a.id]));
    await clean(pid);
    assert.deepEqual(await one.transaction(null, async query => (await query("SHOW search_path")).rows),
      [{ search_path: '"$user", public' }]);

    const stop = new AbortController();
    const running = one.transaction(asA, async query => {
      await query(change);
      setImmediate(() => stop.abort(Error("request cancelled")));
      await query("SELECT pg_sleep(0.25)");
    }, { signal: stop.signal });
    await assert.rejects(running, /request cancelled/);
    const second = await clean();
    assert.notEqual(second, pid);

    // The server ends an idle transaction. The process survives and the pool recovers.
    await assert.rejects(one.transaction(asA, async query => { await query(change); await delay(800); await query("SELECT 1"); }));
    await clean();

    // A request waiting for the only connection gives up without taking it from anyone.
    let release;
    const holder = one.transaction(asA, async () => new Promise(resolve => { release = resolve; }));
    while (!release) await delay(10);
    await assert.rejects(one.transaction(asB, async () => {}, { signal: AbortSignal.timeout(50) }), { name: "TimeoutError" });
    release();
    await holder;
    await clean();
  });

  await t.test("50 mixed parallel requests keep their own person", async () => {
    const many = single({ max: 5, connectionTimeoutMillis: 20_000 });
    const people = [[asA, "shop-a-cup"], [asB, "shop-b-cup"], [null, null]];
    const pids = new Set();
    const outcomes = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
      const [identity, slug] = people[i % 3];
      const fails = i % 7 === 3;
      const stop = i % 11 === 5 ? new AbortController() : undefined;
      try {
        await many.transaction(identity, async query => {
          for (let round = 0; round < 3; round++) {
            const seen = await state(query);
            pids.add(seen.pid);
            assert.equal(seen.person, identity?.personId ?? "");
            assert.equal(seen.business, identity?.businessId ?? "");
            assert.deepEqual((await query(itemsSql)).rows.map(r => r.slug), slug ? [slug] : []);
            await query("SELECT pg_sleep($1)", [((i * 7 + round) % 5) / 1000]);
            if (stop && round === 1) stop.abort(Error("cancelled"));
            if (fails && round === 1) await query("SELECT 1/0");
          }
        }, { signal: stop?.signal });
        return "ok";
      } catch (error) {
        if (error.code === "22012") return "failed";
        if (error.message === "cancelled") return "cancelled";
        throw error;
      }
    }));
    const count = kind => outcomes.filter(outcome => outcome === kind).length;
    assert.equal(outcomes.length, 50);
    assert.ok(count("failed") > 0 && count("cancelled") > 0 && count("ok") > 30);
    assert.ok(pids.size >= 5);
    t.diagnostic(`50 requests: ${count("ok")} ok, ${count("failed")} failed, ${count("cancelled")} cancelled, ${pids.size} connections used`);
  });
});
