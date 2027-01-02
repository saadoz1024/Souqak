import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import test from "node:test";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { openInventory, readInventory, saveInventory } from "../components/dashboards/vendor-inventory-client.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createInventory } from "../lib/server/inventory.ts";
import { createMerchantInventory } from "../lib/server/merchant-inventory.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { cleanUp, within } from "./fixtures/cleanup.mjs";

const host = "127.0.0.1";
const admin = "rehearsal_admin";
const products = [
  { id: "cedar-cup", store: "cedar", productName: { ar: "كوب", en: "Cedar cup" }, count: 7 },
  { id: "cedar-bowl", store: "cedar", productName: { ar: "وعاء", en: "Cedar bowl" }, count: 13 },
  { id: "dune-cup", store: "dune", productName: { ar: "كوب", en: "Dune cup" }, count: 21 },
];

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}

function close(server) {
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

function trackPool(pool) {
  const connections = new Map();
  pool.on("connect", client => connections.set(client, Promise.withResolvers()));
  pool.on("remove", client => {
    connections.get(client)?.resolve();
    connections.delete(client);
  });
  return async () => {
    await pool.end();
    // pg-pool can resolve end() before its clients finish closing, including discarded clients.
    await Promise.all([...connections.values()].map(({ promise }) => promise));
  };
}

function databaseCleanup(drainPools, stop) {
  return [
    ["close PostgreSQL pools", async () => {
      const results = await Promise.allSettled(drainPools.map((drain, index) =>
        within(`close PostgreSQL pool ${index + 1}`, drain)));
      const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
      if (errors.length) throw new AggregateError(errors, "Could not close the PostgreSQL pools");
    }, 6000],
    ["stop PostgreSQL", stop, 20_000],
  ];
}

test("Vendor stock rehearsal over loopback with fresh native PostgreSQL", { timeout: 120_000 }, async t => {
  const bin = process.env.SOUQAK_REHEARSAL_PG_BIN;
  const deps = process.env.SOUQAK_REHEARSAL_PG_DEPS;
  assert.ok(bin && isAbsolute(bin) && deps && isAbsolute(deps),
    "Supply absolute paths to native PostgreSQL 17 bin and a local directory with pg installed");
  for (const name of ["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE", "SOUQAK_DASHBOARD_ORIGIN", "SOUQAK_LOCAL_INVENTORY"]) {
    assert.equal(process.env[name], undefined, "Use a clean local process");
  }
  const { Pool } = createRequire(join(deps, "package.json"))("pg");
  const require = createRequire(import.meta.url);
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  assert.match(execFileSync(exe("postgres"), ["--version"], { encoding: "utf8" }), /PostgreSQL\) 17\./);

  const root = await mkdtemp(join(tmpdir(), "souqak-stock-rehearsal-"));
  const data = join(root, "data");
  const database = "souqak_stock_rehearsal";
  const credential = randomBytes(32).toString("hex");
  const passwordFile = join(root, "init-password");
  const pgEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  const drainPools = [];
  let postgres, log, app, http;
  const postgresRunning = () => postgres?.pid && postgres.exitCode === null && postgres.signalCode === null;
  t.after(async () => {
    delete globalThis.souqakMerchantInventory;
    delete process.env.SOUQAK_DASHBOARD_ORIGIN;
    delete process.env.SOUQAK_LOCAL_INVENTORY;
    await cleanUp([
      ["close HTTP", () => http?.listening ? close(http) : undefined],
      ["close Next", () => app?.close()],
      ...databaseCleanup(drainPools, async () => {
        if (!postgresRunning()) return;
        const exited = once(postgres, "exit");
        execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 15_000 });
        await exited;
      }),
      ["close PostgreSQL log", () => log?.close()],
      ["remove rehearsal directory", () => {
        if (!postgresRunning()) return rm(root, { recursive: true, force: true, maxRetries: 3 });
      }],
    ]);
  });

  await writeFile(passwordFile, credential + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", admin, "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 30_000, env: pgEnv });
  await rm(passwordFile);
  const reservation = createServer();
  const port = await listen(reservation);
  await close(reservation);
  log = await open(join(root, "postgres.log"), "w");
  postgres = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { env: pgEnv, stdio: ["ignore", log.fd, log.fd] });
  await once(postgres, "spawn");

  function pool(user, password, db = database) {
    const connection = new Pool({ host, port, database: db, user, password,
      connectionTimeoutMillis: 2000, statement_timeout: 5000 });
    drainPools.push(trackPool(connection));
    return connection;
  }
  const maintenance = pool(admin, credential, "postgres");
  for (let attempt = 0; ; attempt++) {
    try {
      t.diagnostic((await maintenance.query("SHOW server_version")).rows[0].server_version);
      break;
    } catch (error) {
      if (postgres.exitCode !== null || attempt === 29) throw error;
      await delay(150);
    }
  }
  await maintenance.query("CREATE DATABASE souqak_stock_rehearsal TEMPLATE template0");
  const owner = pool(admin, credential);
  assert.equal((await owner.query("SELECT to_regnamespace('souqak') AS schema")).rows[0].schema, null);
  await owner.query("REVOKE CONNECT ON DATABASE souqak_stock_rehearsal FROM PUBLIC");
  await owner.query("CREATE ROLE sq_guest; CREATE ROLE sq_member; CREATE ROLE sq_publish; CREATE ROLE fixture_owner");
  // SECURITY DEFINER inventory functions must have a dedicated non-superuser owner.
  await owner.query(`GRANT CREATE ON DATABASE souqak_stock_rehearsal TO fixture_owner;
    GRANT sq_publish TO fixture_owner`);
  const migration = await owner.connect();
  try {
    await migration.query("SET ROLE fixture_owner");
    for (const name of ["2026-12-12-merchant-boundaries", "2026-12-13-team-state", "2026-12-15-inventory"]) {
      await migration.query(await readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8"));
    }
  } finally {
    migration.release(true);
  }

  async function scopedPool(role, grants) {
    const password = randomBytes(32).toString("hex");
    try {
      await owner.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' ${grants};
        GRANT CONNECT ON DATABASE souqak_stock_rehearsal TO ${role}`);
    } catch {
      throw Error("Could not provision a scoped fixture login");
    }
    return pool(role, password);
  }

  const sessions = new Map();
  const auth = { resolve(session) {
    const identity = sessions.get(session);
    return identity && Date.now() < identity.expiresAt ? identity : null;
  } };
  const memberships = [];
  const teams = new Map();
  const stockPools = new Map();
  const selections = new Map();
  const cookies = new Map();
  for (const store of ["cedar", "dune"]) {
    const accountId = store + "-editor";
    const version = store + "-v1";
    const teamRole = "fixture_team_" + store;
    const stockRole = "fixture_stock_" + store;
    const teamPool = await scopedPool(teamRole, "");
    stockPools.set(accountId, await scopedPool(stockRole, "IN ROLE sq_member"));
    await owner.query(`GRANT USAGE ON SCHEMA team_private TO ${teamRole};
      GRANT SELECT ON team_private.state TO ${teamRole};
      CREATE POLICY ${teamRole} ON team_private.state TO ${teamRole} USING (merchant_id = '${store}')`);
    await owner.query("INSERT INTO souqak.stores VALUES ($1, true)", [store]);
    await owner.query("INSERT INTO souqak.identities VALUES ($1, $2)", [accountId, stockRole]);
    await owner.query("INSERT INTO souqak.memberships VALUES ($1, $2, true, ARRAY['vendor.catalog.read'])", [accountId, store]);
    await owner.query("INSERT INTO team_private.state (merchant_id, payload) VALUES ($1, $2)", [
      store, { members: [[accountId, { permissions: ["vendor.catalog.read"], owner: true,
        manage: true, membershipVersion: version }]], pending: [], events: [] },
    ]);
    await owner.query(`INSERT INTO inventory.entitlements
      VALUES ($1, $2, $3, 'inventory.read'), ($1, $2, $3, 'inventory.adjust')`, [accountId, store, version]);
    const team = createTeamRepository(teamPool, auth, store, Date.now, () => false);
    teams.set(store, team);
    memberships.push(...(await team.read()).memberships);
    const session = randomBytes(32).toString("hex");
    sessions.set(session, { accountId, expiresAt: Date.now() + 300_000 });
    cookies.set(store, session);
  }
  for (const { id, store, productName, count } of products) {
    await owner.query(`INSERT INTO souqak.products VALUES
      ($1,$2,$1,true,$3,$4,$3,$4,'tableware','Fixture',1200,1200,0,$2,600)`, [id, store, productName.ar, productName.en]);
    await owner.query("INSERT INTO inventory.stock VALUES ($1,$2,$3,1)", [id, store, count]);
  }
  const actor = createActorResolver(auth, () => ({ memberships, products: [], orders: [], requests: [], files: [] }));

  async function select(session, productId) {
    const principal = auth.resolve(session);
    const product = products.find(row => row.id === productId);
    if (!principal || !product) return null;
    const { memberships: live } = await teams.get(product.store).read();
    if (!live.some(member => member.userId === principal.accountId && member.active &&
      member.permissions.includes("vendor.catalog.read"))) return null;
    const generation = actor.select(session, product.store);
    if (!generation) return null;
    const selected = { session, generation, instance: randomUUID(), productId, productName: product.productName };
    selections.set(session, selected);
    return selected;
  }

  let heldSave;
  const inventory = createInventory(actor, async accountId => {
    const client = await stockPools.get(accountId).connect();
    return {
      async query(sql, params) {
        const result = await client.query(sql, params);
        if (heldSave && sql.startsWith("SELECT * FROM inventory.adjust_stock")) {
          heldSave.applied.resolve(result.rows[0]);
          await heldSave.resume.promise;
        }
        return result;
      },
      release: discard => client.release(discard),
    };
  }, store => teams.get(store).read());

  http = createServer((req, res) => app.getRequestHandler()(req, res));
  const origin = "http://" + host + ":" + await listen(http);
  app = require("next")({ dev: false, hostname: host, port: http.address().port });
  await app.prepare();
  const url = origin + "/vendor/inventory?lang=en";
  const api = origin + "/api/vendor/inventory";
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(api)).status, 404);
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  process.env.SOUQAK_LOCAL_INVENTORY = "1";
  globalThis.souqakMerchantInventory = createMerchantInventory(inventory, headers => {
    const values = (headers.get("cookie") ?? "").split(";").map(value => value.trim())
      .filter(value => value.startsWith("souqak_stock_rehearsal="));
    const session = values.length === 1 && values[0].slice("souqak_stock_rehearsal=".length);
    return session && auth.resolve(session) ? selections.get(session) ?? null : null;
  }, origin);

  const cedar = cookies.get("cedar");
  const dune = cookies.get("dune");
  const cup = await select(cedar, "cedar-cup");
  await select(dune, "dune-cup");
  const client = cookie => (path, init) => {
    assert.equal(path, "/api/vendor/inventory");
    return fetch(origin + path, { ...init, headers: { ...init.headers, cookie, origin } });
  };
  const asCedar = client("souqak_stock_rehearsal=" + cedar);
  const asDune = client("souqak_stock_rehearsal=" + dune);
  const signal = AbortSignal.timeout(30_000);
  const load = request => openInventory(signal, request, true);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Loading inventory/);
  const demo = await fetch(origin + "/api/dashboard/session", { method: "POST", headers: { origin } });
  assert.equal(demo.status, 204);
  const demoCookie = demo.headers.getSetCookie()[0].split(";")[0];
  assert.deepEqual(await load(client(demoCookie)), { status: "denied" });
  assert.deepEqual(await saveInventory(cup.instance, "1", 99, signal, client(demoCookie)), { status: "denied" });
  assert.equal(await select(cedar, "dune-cup"), null);
  assert.deepEqual(await load(asCedar), {
    status: "ready", instance: cup.instance, inventory: { productName: cup.productName, onHand: 7, revision: "1" },
  });
  assert.deepEqual(await saveInventory(cup.instance, "1", 9, signal, asCedar), {
    status: "ready", inventory: { productName: cup.productName, onHand: 9, revision: "2" },
  });
  assert.equal((await load(asCedar)).inventory.revision, "2");
  assert.equal((await load(asCedar)).inventory.onHand, 9);
  assert.deepEqual(await saveInventory(cup.instance, "1", 99, signal, asCedar), { status: "conflict" });
  assert.equal((await fetch(api + "?product=dune-cup", {
    headers: { cookie: "souqak_stock_rehearsal=" + cedar },
  })).status, 400);
  await assert.rejects(inventory.read(cedar, cup.generation, "dune-cup"), /^Error: Unavailable$/);
  await assert.rejects(inventory.adjust(cedar, cup.generation, "dune-cup", "1", 99), /^Error: Unavailable$/);

  heldSave = { applied: Promise.withResolvers(), resume: Promise.withResolvers() };
  const pending = saveInventory(cup.instance, "2", 99, signal, asCedar);
  try {
    const applied = await Promise.race([heldSave.applied.promise, pending.then(() => null)]);
    assert.deepEqual(applied, { outcome: "ok", revision: "3" });
    const bowl = await select(cedar, "cedar-bowl");
    assert.notEqual(bowl.generation, cup.generation);
    assert.notEqual(bowl.instance, cup.instance);
    assert.deepEqual(await readInventory(signal, asCedar, cup.instance), { status: "denied" });
    assert.deepEqual(await load(asCedar), {
      status: "ready", instance: bowl.instance, inventory: { productName: bowl.productName, onHand: 13, revision: "1" },
    });
  } finally {
    heldSave.resume.resolve();
  }
  assert.deepEqual(await pending, { status: "denied" });
  assert.equal((await load(asCedar)).inventory.onHand, 13);
  await select(cedar, "cedar-cup");
  assert.equal((await load(asCedar)).inventory.onHand, 9);
  assert.equal((await load(asCedar)).inventory.revision, "2");
  assert.equal((await load(asDune)).inventory.onHand, 21);

  // Leave the actor cache intact and revoke the durable team version beneath it.
  await owner.query(`UPDATE team_private.state SET payload =
    jsonb_set(payload, '{members,0,1,membershipVersion}', '"cedar-revoked"') WHERE merchant_id = 'cedar'`);
  await owner.query("UPDATE souqak.memberships SET active = false WHERE merchant_id = 'cedar'");
  assert.deepEqual(await load(asCedar), { status: "denied" });
  assert.deepEqual(await saveInventory(selections.get(cedar).instance, "2", 99, signal, asCedar), { status: "denied" });
  assert.equal((await load(asDune)).inventory.onHand, 21);
  assert.deepEqual((await owner.query(
    "SELECT product_id, on_hand, revision FROM inventory.stock ORDER BY product_id",
  )).rows, [
    { product_id: "cedar-bowl", on_hand: "13", revision: "1" },
    { product_id: "cedar-cup", on_hand: "9", revision: "2" },
    { product_id: "dune-cup", on_hand: "21", revision: "1" },
  ]);
});

test("stock rehearsal waits for idle and discarded PostgreSQL connections before stopping", async t => {
  const { Pool } = createRequire(import.meta.url)("pg");
  class GatedClient extends EventEmitter {
    closing = Promise.withResolvers();
    connect(done) { done(); }
    end(done) { this.closing.promise.then(done); }
  }

  const pool = new Pool({ Client: GatedClient });
  const drain = trackPool(pool);
  const idle = await pool.connect();
  const discarded = await pool.connect();
  idle.release();
  discarded.release(true);

  const end = t.mock.method(pool, "end");
  const stop = t.mock.fn();
  const cleanup = cleanUp(databaseCleanup([drain], stop));
  try {
    await end.mock.calls[0].result;
    await setImmediate();
    assert.equal(stop.mock.callCount(), 0);
    idle.closing.resolve();
    await setImmediate();
    assert.equal(stop.mock.callCount(), 0);
  } finally {
    idle.closing.resolve();
    discarded.closing.resolve();
    await cleanup;
  }
  assert.equal(stop.mock.callCount(), 1);
});
