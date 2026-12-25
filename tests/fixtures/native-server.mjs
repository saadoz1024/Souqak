// A disposable PostgreSQL 17 with every migration and two made-up stores, for suites that need two connections.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/<suite>-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../../lib/server/db.ts";
import { customers, prepare } from "./app-database.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

/** A new PostgreSQL in its own temporary folder, stopped and deleted after the test. On a full computer it can take
 * long to answer: `patience` is how many milliseconds it has. */
export async function startServer(t, { patience = 60_000 } = {}) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-native-"));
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
          try {
            // Immediate: the data are thrown away, and writing them to a busy disk first can take longer than the time limit.
            // pg_ctl looks for the PID file, and only a server that has answered is sure to have one.
            if (admin) execFileSync(exe("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"], { timeout: 30_000 });
          } finally {
            // Whatever went wrong: a server that is left running keeps this process alive for ever. SIGQUIT comes first, because
            // a server that is killed leaves its shared memory behind (macOS, Linux). It gives its own processes 5 s to end.
            // Not on Windows: it has no shared memory to leave behind, and Node can answer with a file of the server's whole memory.
            server.kill(process.platform === "win32" ? "SIGKILL" : "SIGQUIT");
            await Promise.race([exited, delay(10_000, null, { ref: false })]);
            server.kill("SIGKILL");
            await exited;
          }
        }
      } finally {
        await log?.close();
        await rm(root, { recursive: true, force: true, maxRetries: 10 });
      }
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
  for (const end = Date.now() + patience; !admin;) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || server.signalCode !== null || Date.now() >= end) throw error;
      await delay(150);
    }
  }
  t.diagnostic("Native PostgreSQL " + (await admin.query("SHOW server_version")).rows[0].server_version);
  const { a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { a, b, db: createDatabase(pool), connection: { ...connection, password: appPassword },
    admin: async (sql, values) => (await admin.query(sql, values)).rows };
}
