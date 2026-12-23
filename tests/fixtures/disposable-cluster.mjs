// A disposable PostgreSQL 17 cluster of its own, because roles belong to the whole server, and what the
// migration and backup suites read from it. Synthetic data only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const repo = new URL("../../", import.meta.url);
const host = "127.0.0.1";
export const database = "souqak_merchant_pilot";

/** The pilot's order of steps: every migration, with the fictional stores where the list puts them. */
export async function steps() {
  const read = async path => (await readFile(new URL(path, repo), "utf8")).replaceAll("\r\n", "\n");
  const pins = JSON.parse(await read("db/pilot/migrations.json"));
  // As tools/merchant-pilot-db.mjs does it: its own transaction around the body of each file.
  const wrapper = /^((?:--[^\n]*\n|\n)*)BEGIN;\n([\s\S]*)\nCOMMIT;((?:\n(?:--[^\n]*)?)*\s*)$/;
  return Promise.all(pins.map(async ([name, , kind]) => {
    const match = (await read(`db/${kind === "fixture" ? "pilot" : "migrations"}/${name}`)).match(wrapper);
    assert.ok(match, "Unexpected migration wrapper: " + name);
    return { name, fixture: kind === "fixture", body: match[1] + match[2] + match[3] };
  }));
}

/** One step as the pilot runs it: in one transaction, as the migration owner, who is no superuser. */
export async function apply(client, step) {
  await client.query("BEGIN; SET LOCAL ROLE sq_pilot_owner");
  try {
    await client.query(step.body);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** Starts an empty cluster, stopped and deleted after the test, also when the test fails. */
export async function startCluster(t) {
  const bin = process.env.SOUQAK_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-drill-"));
  const data = join(root, "data"), passwordFile = join(root, "init-password");
  const password = randomBytes(32).toString("hex");
  const clients = [];
  let server, log;
  async function stop() {
    await Promise.all(clients.splice(0).map(client => client.end().catch(() => {})));
    try {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const closed = once(server, "exit");
        execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000, stdio: "ignore" });
        await closed;
      }
    } finally {
      await log?.close();
      log = undefined;
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  t.after(stop);
  await writeFile(passwordFile, password + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "sq_pilot_admin", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 90_000, stdio: "ignore" });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port), "-c", "unix_socket_directories=",
    "-c", "fsync=off"], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");

  async function connect(name = database, user = "sq_pilot_admin", secret = password) {
    const client = new pg.Client({ host, port, database: name, user, password: secret, ssl: false,
      connectionTimeoutMillis: 3_000, query_timeout: 60_000 });
    await client.connect();
    clients.push(client);
    return client;
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const { rows: [found] } = await (await connect("postgres")).query("SHOW data_directory");
      // The port was free a moment ago. Another server that took it since must not be touched.
      if (await realpath(found.data_directory) !== await realpath(data))
        throw Object.assign(Error("Another server answers on this port"), { foreign: true });
      break;
    } catch (error) {
      if (error.foreign || server.exitCode !== null || attempt === 60) throw error;
      await delay(150);
    }
  }
  // The programs of PostgreSQL take PGDATA and others over, so none is passed on.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, { PGPASSWORD: password, PGCONNECT_TIMEOUT: "5", PGCLIENTENCODING: "UTF8" });
  /** Runs one of PostgreSQL's programs against this cluster. */
  const run = (program, args) => execFileSync(exe(program),
    ["-h", host, "-p", String(port), "-U", "sq_pilot_admin", ...args],
    { env, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  return { root, connect, run, stop };
}

/** An empty pilot database with the roles that the administrator makes before the first migration. */
export async function startPilot(t) {
  const cluster = await startCluster(t);
  const server = await cluster.connect("postgres");
  await server.query("CREATE DATABASE " + database);
  const admin = await cluster.connect();
  for (const file of ["db/pilot/roles.sql", "db/pilot/app-roles.sql"])
    await admin.query(await readFile(new URL(file, repo), "utf8"));
  return { ...cluster, admin };
}

const own = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";

/** Every table with its columns, as they are now. */
export async function tables(client) {
  const { rows } = await client.query(`SELECT c.oid::regclass::text AS name,
      array_agg(quote_ident(a.attname) ORDER BY a.attnum) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind IN ('r','p') AND ${own} GROUP BY c.oid ORDER BY 1`);
  return rows;
}

/** Every row of the given tables in the given columns, each as one text. */
export async function contents(client, list) {
  const found = new Map();
  for (const { name, columns } of list) {
    const { rows } = await client.query(`SELECT ROW(${columns.join(",")})::text AS line FROM ${name}`);
    found.set(name, rows.map(row => row.line).sort());
  }
  return found;
}

/** Roles, memberships, rights, owners, row rules and functions, one line each. */
export async function access(client) {
  const list = column => `(SELECT string_agg(item::text, ',' ORDER BY item::text) FROM unnest(${column}) item)`;
  const { rows } = await client.query(`SELECT line FROM (
    SELECT concat_ws(' ', 'role', rolname, rolcanlogin, rolsuper, rolinherit, rolbypassrls, rolcreaterole, rolcreatedb,
        rolreplication, rolconfig::text) FROM pg_roles WHERE rolname !~ '^pg_'
    UNION ALL SELECT concat_ws(' ', 'member', member::regrole, roleid::regrole, inherit_option, set_option, admin_option)
      FROM pg_auth_members WHERE member::regrole::text !~ '^pg_'
    UNION ALL SELECT concat_ws(' ', 'database', datdba::regrole, ${list("datacl")})
      FROM pg_database WHERE datname = current_database()
    UNION ALL SELECT concat_ws(' ', 'schema', nspname, nspowner::regrole, ${list("nspacl")})
      FROM pg_namespace n WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'relation', c.oid::regclass, relkind, relowner::regrole, 'rls', relrowsecurity,
        'forced', relforcerowsecurity, reloptions::text, ${list("relacl")})
      FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'column', attrelid::regclass, attname, ${list("attacl")})
      FROM pg_attribute WHERE attacl IS NOT NULL
    UNION ALL SELECT concat_ws(' ', 'default', defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype,
        ${list("defaclacl")}) FROM pg_default_acl
    UNION ALL SELECT concat_ws(' ', 'function', p.oid::regprocedure, proowner::regrole, prosecdef,
        ${list("proacl")}, md5(replace(pg_get_functiondef(p.oid), chr(13), '')))
      FROM pg_proc p JOIN pg_namespace n ON n.oid = pronamespace WHERE ${own}
    UNION ALL SELECT concat_ws(' ', 'policy', schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check)
      FROM pg_policies
  ) AS all_lines(line) ORDER BY line`);
  return rows.map(row => row.line);
}
