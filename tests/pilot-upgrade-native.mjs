// A pilot database as main made it, with rows, takes the newer migrations through the real runner and
// ends with the same roles, grants and owners as a new one. Disposable PostgreSQL 17, synthetic data.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/pilot-upgrade-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const runner = join(repo, "tools/merchant-pilot-db.mjs");
const database = "souqak_merchant_pilot";
const released = 21; // What main listed before the website's connection.

/** A new cluster of its own, because roles belong to the whole server. */
async function startPilot(t) {
  const bin = process.env.SOUQAK_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-upgrade-"));
  const data = join(root, "data"), passwordFile = join(root, "init-password"), host = "127.0.0.1";
  const secret = randomBytes(32).toString("hex");
  let server, log;
  t.after(async () => {
    try {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const closed = once(server, "exit");
        execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
        await closed;
      }
    } finally {
      await log?.close();
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await writeFile(passwordFile, secret + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "sq_pilot_admin", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 120_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, { PGPASSWORD: secret, PGCONNECT_TIMEOUT: "5", PGCLIENTENCODING: "UTF8",
    SOUQAK_PILOT_PG_BIN: bin, SOUQAK_PILOT_PORT: port, SOUQAK_PILOT_ADMIN_PASSWORD: secret });
  const sql = (text, name = database) => execFileSync(exe("psql"), [
    "-qXAtw", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-U", "sq_pilot_admin", "-d", name, "-c", text,
  ], { env, encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"] }).replaceAll("\r\n", "\n").trim();
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", port, "-c", "unix_socket_directories="],
    { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");
  for (let attempt = 0; ; attempt++) {
    try {
      sql("SELECT 1", "postgres");
      break;
    } catch (error) {
      if (server.exitCode !== null || attempt === 60) throw error;
      await delay(150);
    }
  }
  sql("CREATE DATABASE " + database, "postgres");
  const run = (script = runner, ...args) => execFileSync(process.execPath, [script, ...args],
    { env, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
  return { root, sql, run };
}

/** main's pilot: its roles, its 21 entries and no file of administrator's roles. */
async function mainTree(root) {
  const target = join(root, "main");
  const pins = JSON.parse(await readFile(join(repo, "db/pilot/migrations.json"), "utf8")).slice(0, released);
  const copy = async (from, to = from) => {
    await mkdir(dirname(join(target, to)), { recursive: true });
    await cp(join(repo, from), join(target, to));
  };
  for (const [name, , kind] of pins) await copy(`db/${kind === "fixture" ? "pilot" : "migrations"}/${name}`);
  await copy("tests/fixtures/pilot-roles-21.sql", "db/pilot/roles.sql");
  // main's runner has neither the check of an upgraded database nor a file of administrator's roles.
  await mkdir(join(target, "tools"), { recursive: true });
  await writeFile(join(target, "tools/merchant-pilot-db.mjs"),
    (await readFile(runner, "utf8")).replaceAll("\r\n", "\n").replace(/-- A database that took[\s\S]*?\n\$\$;\n/, ""));
  await writeFile(join(target, "db/pilot/app-roles.sql"), "");
  await writeFile(join(target, "db/pilot/migrations.json"), JSON.stringify(pins));
  return join(target, "tools/merchant-pilot-db.mjs");
}

// An order and its aftercare, beside the stock and the team that the fictional stores bring.
const rows = `
  CREATE ROLE sq_pilot_buyer IN ROLE sq_shopper;
  INSERT INTO souqak.identities VALUES ('buyer', 'sq_pilot_buyer');
  INSERT INTO inventory.checkout_orders VALUES ('buyer', 'pilot-cedar', '00000000-0000-4000-8000-000000000001', 4,
    '[{"slug":"pilot-cedar-cup","quantity":1}]');
  INSERT INTO aftercare_private.orders (tenant_id, buyer_id, order_ref, revision, status)
    VALUES ('aftercare-tenant', 'buyer', 'ord_8y4m2qpx', 4, 'pending')`;

const own = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";

/** Every row of every table, in the columns that exist now. */
function contents(sql, columns) {
  columns ??= sql(`SELECT c.oid::regclass, string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind = 'r' AND ${own} GROUP BY c.oid ORDER BY 1`).split("\n").map(line => line.split("|"));
  return { columns, tables: new Map(columns.map(([table, list]) =>
    [table, sql(`SELECT ROW(${list})::text FROM ${table} ORDER BY 1`).split("\n").filter(Boolean)])) };
}

/** Roles, memberships, rights, owners and row rules, one line each. */
function access(sql) {
  const list = column => `(SELECT string_agg(item::text, ',' ORDER BY item::text) FROM unnest(${column}) item)`;
  return sql(`SELECT line FROM (
    SELECT concat_ws(' ', 'role', rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb)
      FROM pg_roles WHERE rolname LIKE 'sq\\_%'
    UNION ALL SELECT concat_ws(' ', 'member', member::regrole, roleid::regrole, inherit_option, set_option, admin_option)
      FROM pg_auth_members WHERE member::regrole::text LIKE 'sq\\_%'
    UNION ALL SELECT concat_ws(' ', 'database', ${list("datacl")}) FROM pg_database WHERE datname = current_database()
    UNION ALL SELECT concat_ws(' ', 'schema', nspname, nspowner::regrole, ${list("nspacl")})
      FROM pg_namespace n WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'relation', c.oid::regclass, relowner::regrole, ${list("relacl")})
      FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'column', attrelid::regclass, attname, ${list("attacl")})
      FROM pg_attribute WHERE attacl IS NOT NULL
    UNION ALL SELECT concat_ws(' ', 'function', p.oid::regprocedure, proowner::regrole, ${list("proacl")})
      FROM pg_proc p JOIN pg_namespace n ON n.oid = pronamespace WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'policy', schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check)
      FROM pg_policies
  ) AS all_lines(line) ORDER BY line`).split("\n");
}

// 2027-01-03-owner-team-rights.sql gives the recorded owners of the two pilot stores two rights, in the membership and in
// the team record. Nothing else of an old row may change.
const given = {
  "souqak.memberships": ["{vendor.catalog.read}", '"{vendor.catalog.read,vendor.team.manage,vendor.team.read}"'],
  "team_private.state": ['[""vendor.catalog.read""]', '[""vendor.catalog.read"", ""vendor.team.manage"", ""vendor.team.read""]'],
};

test("an existing pilot database upgrades to the same access as a new one, and keeps its rows",
  { timeout: 240_000 }, async t => {
    const old = await startPilot(t);
    const main = await mainTree(old.root);
    old.run(main, "--initialize");
    old.sql(rows);
    assert.equal(old.sql("SELECT to_regrole('sq_app') IS NULL, to_regrole('sq_accounts') IS NULL"), "t|t");
    const before = contents(old.sql);
    old.run();
    const after = contents(old.sql, before.columns).tables;
    let counted = 0;
    for (const [table, was] of before.tables) {
      const now = after.get(table);
      if (table === "pilot_bootstrap.history") {
        assert.equal(was.length, released);
        assert.deepEqual(was.filter(row => !now.includes(row)), [], table);
      } else if (given[table]) {
        const [from, to] = given[table];
        assert.ok(was.length === 2 && was.every(row => row.includes("pilot-") && row.split(from).length === 2), table);
        assert.deepEqual(now, was.map(row => row.replace(from, to)), table);
      } else assert.deepEqual(now, was, table);
      counted += was.length;
    }
    t.diagnostic(`${counted} old rows in ${before.tables.size} tables are as expected`);

    const fresh = await startPilot(t);
    fresh.run(runner, "--initialize");
    fresh.sql("CREATE ROLE sq_pilot_buyer IN ROLE sq_shopper");
    assert.deepEqual(access(old.sql), access(fresh.sql));
    // Without a payment company the shopper says how a simulated payment ended. Only the local pilot gives this right.
    assert.equal(fresh.sql("SELECT has_function_privilege('sq_app', 'souqak.settle_simulated_payment(text,text)', 'EXECUTE')"), "t");

    // The website's login can use the accounts, and a second run changes nothing.
    old.sql("CREATE ROLE app_login LOGIN IN ROLE sq_app");
    old.sql("SET SESSION AUTHORIZATION app_login; SELECT * FROM auth_private.session('nobody')");
    const once_ = access(old.sql);
    old.run();
    assert.deepEqual(access(old.sql), once_);
  });

test("the runner refuses a role with too many rights, and a database upgraded without the accounts role",
  { timeout: 240_000 }, async t => {
    const pilot = await startPilot(t);
    const main = await mainTree(pilot.root);
    pilot.run(main, "--initialize");
    const history = () => pilot.sql("SELECT count(*) FROM pilot_bootstrap.history");
    for (const right of ["LOGIN", "SUPERUSER", "BYPASSRLS", "CREATEROLE", "CREATEDB"]) {
      pilot.sql("CREATE ROLE sq_app " + right);
      assert.throws(() => pilot.run(), /sq_app exists with more rights/, right);
      pilot.sql("DROP ROLE sq_app");
    }
    pilot.sql("CREATE ROLE sq_app NOLOGIN; GRANT sq_publish TO sq_app");
    assert.throws(() => pilot.run(), /belongs to more roles/);
    pilot.sql("DROP ROLE sq_app");
    assert.equal(history(), String(released));

    pilot.run();
    pilot.sql("REVOKE USAGE ON SCHEMA auth_private FROM sq_accounts");
    assert.throws(() => pilot.run(), /upgraded without the role sq_accounts/);
  });

test("a missing role stops its migration instead of being skipped", { timeout: 240_000 }, async t => {
  const pilot = await startPilot(t);
  const main = await mainTree(pilot.root);
  pilot.run(main, "--initialize");
  // The newer migrations with no file of administrator's roles, as main's runner would run them.
  const all = dirname(dirname(main));
  await cp(join(repo, "db/migrations"), join(all, "db/migrations"), { recursive: true });
  await cp(join(repo, "db/pilot/migrations.json"), join(all, "db/pilot/migrations.json"));
  // The shared connection needs sq_app first, the accounts need sq_accounts after it.
  assert.throws(() => pilot.run(main), /role "sq_app" does not exist/);
  pilot.sql("CREATE ROLE sq_app NOLOGIN");
  assert.throws(() => pilot.run(main), /role "sq_accounts" does not exist/);
  assert.equal(pilot.sql("SELECT count(*) FROM pilot_bootstrap.history"), String(released));
});
