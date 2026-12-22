// The app's one connection on a real, disposable PostgreSQL 17. Synthetic data only.
// node --test tests/app-database-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createAuth } from "../lib/server/auth.ts";
import { appDatabase, createDatabase } from "../lib/server/db.ts";
import { createDatabaseShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

const platform = (process.platform === "win32" ? "windows" : process.platform) + "-" + process.arch;
const bin = process.env.SOUQAK_PG_BIN
  ?? fileURLToPath(new URL(`../node_modules/@embedded-postgres/${platform}/native/bin`, import.meta.url));
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

test("one limited login keeps every request to its own person", { timeout: 90_000 }, async t => {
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

  // Migrate as an ordinary owner, not a superuser, then provision as the migration header says.
  await admin.query(`
    CREATE ROLE sq_guest NOLOGIN; CREATE ROLE sq_publish NOLOGIN;
    CREATE ROLE sq_member NOLOGIN; CREATE ROLE sq_shopper NOLOGIN;
    CREATE ROLE sq_owner NOLOGIN;
    GRANT sq_publish TO sq_owner WITH INHERIT FALSE, SET TRUE;
    GRANT CREATE ON DATABASE postgres TO sq_owner;
    SET ROLE sq_owner`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await admin.query(await readFile(new URL(file, migrations), "utf8"));
  const legacyPassword = randomBytes(32).toString("hex");
  await admin.query(`RESET ROLE;
    CREATE ROLE sq_app NOLOGIN;
    GRANT sq_guest, sq_member, sq_shopper TO sq_app WITH INHERIT TRUE, SET FALSE;
    CREATE ROLE souqak_app LOGIN PASSWORD '${appPassword}' IN ROLE sq_app;
    CREATE ROLE legacy_a LOGIN PASSWORD '${legacyPassword}' IN ROLE sq_shopper, sq_member;
    CREATE ROLE owner_login LOGIN PASSWORD '${legacyPassword}' IN ROLE sq_app, sq_owner;
    -- Dashboard reading has no grant in the migrations yet. Fixture only.
    GRANT USAGE ON SCHEMA dashboard TO sq_app;
    GRANT EXECUTE ON FUNCTION dashboard.reader(text,text,text) TO sq_app;
    GRANT SELECT ON dashboard.activity TO sq_app`);

  let code;
  const auth = createAuth(Date.now, (_, __, proof) => { code = proof; });
  function customer() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok && auth.confirm(code).ok);
    return auth.signIn(email, password).session;
  }
  const sessionA = customer();
  const sessionB = customer();
  const a = auth.resolve(sessionA).accountId;
  const b = auth.resolve(sessionB).accountId;

  await admin.query("INSERT INTO souqak.identities (user_id) VALUES ($1),($2)", [a, b]);
  await admin.query("INSERT INTO souqak.identities VALUES ('legacy','legacy_a')");
  await admin.query("INSERT INTO souqak.stores VALUES ('shop-a',true),('shop-b',true)");
  for (const [person, shop] of [[a, "shop-a"], [b, "shop-b"]]) {
    await admin.query(`INSERT INTO souqak.memberships VALUES ($1,$2,true,
      ARRAY['vendor.catalog.read','vendor.catalog.publish'])`, [person, shop]);
    for (const [product, published] of [[shop + "-cup", true], [shop + "-draft", false]])
      await admin.query(`INSERT INTO souqak.products VALUES ($1,$2,$1,$3,'a','b','c','d','cat','brand',101,110,4,'store',7)`,
        [product, shop, published]);
    await admin.query(`INSERT INTO team_private.state (merchant_id, payload) VALUES ($1, $2)`, [shop,
      JSON.stringify({ members: [[person, { membershipVersion: shop + "-v1" }]], pending: [], events: [] })]);
    await admin.query(`INSERT INTO inventory.entitlements
      SELECT $1,$2,$3,c FROM unnest(ARRAY['inventory.read','inventory.adjust']) c`, [person, shop, shop + "-v1"]);
    await admin.query(`INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision)
      VALUES ($1,$2,7,1)`, [shop + "-cup", shop]);
    await admin.query(`INSERT INTO appearance_private.entitlements
      SELECT $1,$2,$3,c FROM unnest(ARRAY['appearance.read','appearance.save']) c`, [person, shop, shop + "-v1"]);
    await admin.query("INSERT INTO appearance_private.publish_entitlements VALUES ($1,$2,$3)",
      [person, shop, shop + "-v1"]);
    await admin.query(`INSERT INTO inventory.basket_stock_entitlements VALUES ($1,$2,'shopper.stock.reserve')`,
      [person, shop]);
    for (const tab of ["home", "orders"])
      await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,$2,'vendor',$3)", [person, shop, tab]);
    await admin.query(`INSERT INTO dashboard.activity VALUES ($1,'vendor','orders',$2,'new','2026-12-01',
      'a','b','c','d',1,1,true)`, [shop, shop + "-order"]);
  }

  const url = (user, password) => `postgresql://${user}:${password}@${host}:${port}/postgres`;
  process.env.SOUQAK_DATABASE_URL = url("souqak_app", appPassword);
  db = await appDatabase();
  assert.ok(db);
  assert.equal(await appDatabase(), db);

  const permits = () => true;
  const basket = createShopperBasket(auth, permits, db.forAccount());
  const reader = createDatabaseShopperBasketReader(auth, permits, db);
  const asA = { personId: a, businessId: "shop-a" };
  const asB = { personId: b, businessId: "shop-b" };
  const rows = async (identity, sql, values) =>
    db.transaction(identity, async query => (await query(sql, values)).rows);
  const single = (options = {}) => {
    const pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 1, ...options });
    pools.push(pool);
    return createDatabase(pool);
  };
  const who = `SELECT pg_backend_pid() AS pid, coalesce(current_setting('souqak.person_id', true),'') AS person,
    coalesce(current_setting('souqak.merchant_id', true),'') AS business`;
  const state = async query => (await query(who)).rows[0];
  const itemsSql = "SELECT account_id, slug, quantity FROM souqak.shopper_items ORDER BY account_id, slug";

  for (const [session, shop, quantity] of [[sessionA, "shop-a", 1], [sessionB, "shop-b", 2]]) {
    const selection = await basket.select(session, shop + "-cup");
    await basket.write(session, "0", { type: "quantity", slug: shop + "-cup", quantity, selection });
  }

  await t.test("person A never sees person B's rows", async () => {
    assert.deepEqual((await reader(sessionA)).items.map(i => [i.slug, i.quantity]), [["shop-a-cup", 1]]);
    assert.deepEqual((await reader(sessionB)).items.map(i => [i.slug, i.quantity]), [["shop-b-cup", 2]]);
    assert.deepEqual(await rows(asA, itemsSql), [{ account_id: a, slug: "shop-a-cup", quantity: 1 }]);
    assert.deepEqual(await rows(asA, "UPDATE souqak.shopper_items SET quantity=9 WHERE account_id=$1 RETURNING slug", [b]), []);
    assert.deepEqual(await rows(asA, "DELETE FROM souqak.shopper_items WHERE account_id=$1 RETURNING slug", [b]), []);
    await assert.rejects(rows(asA, `INSERT INTO souqak.shopper_items VALUES ($1,'x',1,false,'shop-b-cup','shop-b',false)`, [b]),
      { code: "42501" });

    // Member rows, and every rewritten gate, for the own business and for the other one.
    const products = "SELECT id FROM souqak.products ORDER BY id";
    assert.deepEqual((await rows(asA, products)).map(r => r.id), ["shop-a-cup", "shop-a-draft"]);
    assert.deepEqual(await rows({ personId: a, businessId: "shop-b" }, products), []);
    assert.deepEqual(await rows({ personId: a }, products), []);
    const publish = "SELECT souqak.publish_product($1) AS done";
    assert.deepEqual(await rows(asA, publish, ["shop-b-draft"]), [{ done: false }]);
    assert.deepEqual(await rows({ personId: a, businessId: "shop-b" }, publish, ["shop-b-draft"]), [{ done: false }]);

    const orders = "SELECT id FROM dashboard.activity";
    assert.deepEqual(await rows(asA, orders), [{ id: "shop-a-order" }]);
    assert.deepEqual(await rows({ personId: a, businessId: "shop-b" }, orders), []);

    const read = "SELECT * FROM inventory.read_stock($1,$2,$3,$4)";
    assert.equal((await rows(asA, read, [a, "shop-a", "shop-a-v1", "shop-a-cup"]))[0].on_hand, "7");
    for (const [identity, args] of [
      [asA, [b, "shop-b", "shop-b-v1", "shop-b-cup"]],
      [{ personId: a, businessId: "shop-b" }, [b, "shop-b", "shop-b-v1", "shop-b-cup"]],
    ]) assert.deepEqual(await rows(identity, read, args), []);
    const adjust = "SELECT outcome FROM inventory.adjust_stock($1,$2,$3,$4,$5,$6::jsonb)";
    assert.deepEqual(await rows(asA, adjust, [b, "shop-b", "shop-b-v1", "shop-b-cup", "1", "0"]), [{ outcome: "denied" }]);
    assert.deepEqual(await rows(asA, adjust, [a, "shop-a", "shop-a-v1", "shop-a-cup", "1", "9"]), [{ outcome: "ok" }]);

    const draft = "SELECT outcome FROM appearance_private.access_draft($1,$2,$3,$4,$5::jsonb)";
    assert.deepEqual(await rows(asA, draft, [a, "shop-a", "shop-a-v1", "0", "{}"]), [{ outcome: "ok" }]);
    assert.deepEqual(await rows(asB, draft, [a, "shop-a", "shop-a-v1", null, null]), [{ outcome: "denied" }]);
    const publishDraft = "SELECT outcome FROM appearance_private.publish_draft($1,$2,$3,$4)";
    assert.deepEqual(await rows(asA, publishDraft, [a, "shop-a", "shop-a-v1", "1"]), [{ outcome: "unreviewed" }]);
    assert.deepEqual(await rows(asB, publishDraft, [a, "shop-a", "shop-a-v1", "1"]), [{ outcome: "denied" }]);

    const reserve = "SELECT souqak.reserve_basket_stock($1,$2,$3,$4,$5,$6,$7) AS outcome";
    const hold = [a, "shop-a", "shop-a-cup", "shop-a-cup", "1", 1, randomUUID()];
    assert.deepEqual(await rows(asB, reserve, hold), [{ outcome: "denied" }]);
    assert.deepEqual(await rows(asA, reserve, hold), [{ outcome: "reserved" }]);
  });

  await t.test("a request without a person sees nothing private", async () => {
    assert.equal((await rows(null, "SELECT slug FROM souqak.public_catalog")).length, 2);
    for (const table of ["souqak.shopper_items", "souqak.shopper_baskets", "souqak.products", "dashboard.activity"])
      assert.deepEqual(await rows(null, "SELECT * FROM " + table), [], table);
    assert.deepEqual(await rows(null, "SELECT souqak.shopper_id() AS id"), [{ id: null }]);
    assert.deepEqual(await rows({ personId: "nobody", businessId: "shop-a" }, "SELECT * FROM souqak.products"), []);
    await assert.rejects(rows(null, "INSERT INTO souqak.shopper_baskets(account_id) VALUES ($1)", [a]), { code: "42501" });
    for (const table of ["souqak.identities", "souqak.memberships", "team_private.state", "inventory.stock"])
      await assert.rejects(rows(asA, "SELECT * FROM " + table), { code: "42501" }, table);
    await assert.rejects(rows(asA, "SELECT souqak.request_user()"), { code: "42501" });

    // The same login without db.ts, so with no setting at all.
    const bare = new pg.Client({ ...connection, user: "souqak_app", password: appPassword });
    await bare.connect();
    try {
      assert.deepEqual((await bare.query(itemsSql)).rows, []);
    } finally {
      await bare.end();
    }
  });

  await t.test("a per-person database login cannot borrow another person through the setting", async () => {
    const legacy = new pg.Client({ ...connection, user: "legacy_a", password: legacyPassword });
    await legacy.connect();
    try {
      await legacy.query("SELECT set_config('souqak.person_id',$1,false), set_config('souqak.merchant_id','shop-a',false)", [a]);
      assert.deepEqual((await legacy.query("SELECT souqak.shopper_id() AS id")).rows, [{ id: "legacy" }]);
      assert.deepEqual((await legacy.query(itemsSql)).rows, []);
      assert.deepEqual((await legacy.query("SELECT * FROM souqak.products")).rows, []);
    } finally {
      await legacy.end();
    }
  });

  await t.test("the owner's, a superuser's and a non-app login are refused", async () => {
    for (const [user, password] of [["fixture", adminPassword], ["owner_login", legacyPassword], ["legacy_a", legacyPassword]]) {
      const unsafe = single({ user, password });
      let ran = false;
      await assert.rejects(unsafe.transaction(asA, async () => { ran = true; }), /not allowed/, user);
      assert.equal(ran, false, user);
    }
  });

  await t.test("one value cannot carry a second statement", async () => {
    await assert.rejects(rows(asA, `SELECT 1; SELECT set_config('souqak.person_id','${b}',true)`), { code: "42601" });
  });

  await t.test("errors, timeouts and cancellation clear the person on the same connection", async () => {
    const one = single({ statement_timeout: 300, idle_in_transaction_session_timeout: 400 });
    const clean = async expectedPid => {
      const after = await one.transaction(null, state);
      assert.equal(after.person, "");
      assert.equal(after.business, "");
      if (expectedPid) assert.equal(after.pid, expectedPid);
      assert.deepEqual(await one.transaction(null, async query => (await query(itemsSql)).rows), []);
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
    await assert.rejects(one.transaction(asA, async query => { await query(change); await query("SELECT pg_sleep(2)"); }), { code: "57014" });
    await clean(pid);
    // Settings a repository sets for the whole session are cleared as well.
    await one.transaction(asA, query => query("SELECT set_config('souqak.person_id',$1,false), set_config('search_path','public',false)", [a]));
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
    assert.deepEqual(await rows(asA, "SELECT quantity FROM souqak.shopper_items"), [{ quantity: 1 }]);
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
