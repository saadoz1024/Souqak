// A disposable PostgreSQL 17 for one run on this PC, in the place of the embedded one: real connections side by side.
// It listens on this PC only, its passwords are made at each start, and its folder is removed at the end.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const host = "127.0.0.1";

/** `bin` is the folder with initdb, pg_ctl and postgres. Answers { exec, query, as, password, url, version, close }. */
export async function openNativePostgres(bin) {
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-native-"));
  const data = join(root, "data");
  const [owner, password] = [0, 1].map(() => randomBytes(32).toString("hex"));
  let server, log, admin, closing;

  const running = () => server?.pid && server.exitCode === null && server.signalCode === null;
  const halt = mode => execFileSync(exe("pg_ctl"), ["-D", data, "-m", mode, "-w", "stop"], { timeout: 30_000, stdio: "ignore" });
  // For a process that ends without close(), such as after an error.
  function abandoned() {
    try {
      if (running()) halt("immediate");
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      console.error("The temporary PostgreSQL could not be removed: " + root);
    }
  }
  process.once("exit", abandoned);
  const close = () => closing ??= (async () => {
    await admin?.end();
    if (running()) {
      const ended = once(server, "exit");
      halt("fast");
      await ended;
    }
    await log?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
    process.off("exit", abandoned);
  })();

  try {
    const passwordFile = join(root, "init-password");
    await writeFile(passwordFile, owner + "\n", { mode: 0o600 });
    execFileSync(exe("initdb"), ["-D", data, "-U", "postgres", "--auth=scram-sha-256", "--pwfile=" + passwordFile,
      "--no-locale", "-E", "UTF8"], { timeout: 120_000, stdio: "ignore" });
    await rm(passwordFile);
    const socket = createServer().listen(0, host);
    await once(socket, "listening");
    const { port } = socket.address();
    await new Promise(done => socket.close(done));
    log = await open(join(root, "postgres.log"), "w");
    server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port), "-c", "unix_socket_directories="],
      { stdio: ["ignore", log.fd, log.fd] });
    await once(server, "spawn");
    admin = new pg.Pool({ host, port, database: "postgres", user: "postgres", password: owner, max: 4, connectionTimeoutMillis: 3_000 });
    admin.on("error", () => {});
    let version;
    for (let attempt = 0; !version; attempt++) {
      try {
        version = (await admin.query("SHOW server_version")).rows[0].server_version;
      } catch (error) {
        if (!running() || attempt === 60) throw error;
        await delay(150);
      }
    }

    /** Each piece of work has a connection of its own, which is thrown away when its login could not be put back. */
    async function connected(user, work) {
      const client = await admin.connect();
      let clean = false;
      try {
        if (user) await client.query("SET SESSION AUTHORIZATION " + client.escapeIdentifier(user));
        const answer = await work(client);
        if (user) await client.query("RESET SESSION AUTHORIZATION");
        clean = true;
        return answer;
      } finally {
        client.release(!clean);
      }
    }
    return {
      password, version, close,
      exec: sql => connected(null, client => client.query(sql)),
      query: (sql, values) => connected(null, client => client.query(sql, values)),
      as: (user, sql, values) => connected(user, async client => (await client.query(sql, values)).rows),
      url: login => `postgresql://${login}:${password}@${host}:${port}/postgres?sslmode=disable`,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
