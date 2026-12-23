import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { access, lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function checked(path, digest) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  assert.equal(createHash("sha256").update(sql).digest("hex"), digest);
  return sql;
}

export async function runDarwin(pg, work) {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  const socket = join(host, ".s.PGSQL.5432");
  const data = join(host, "data");
  try {
    assert.ok(Buffer.byteLength(socket) < 104);
    execFileSync(join(bin, "initdb"), ["-D", data, "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
    await runDarwinServer(pg, bin, host, socket, data, work);
  } finally {
    await removeFixture(host, data);
  }
}

async function removeFixture(root, data) {
  await assert.rejects(access(join(data, "postmaster.pid")), { code: "ENOENT" });
  await rm(root, { recursive: true, maxRetries: 3 });
}

async function runDarwinServer(pg, bin, host, socket, data, work) {
  const child = spawn(join(bin, "postgres"), [
    "-D", data, "-c", "listen_addresses=", "-k", host, "-p", "5432",
    "-c", "unix_socket_permissions=0700",
  ], { env: { LC_ALL: "C" }, stdio: ["ignore", "ignore", "pipe"] });
  const exited = once(child, "exit");
  const connection = { host, port: 5432, database: "postgres", ssl: false };
  const admin = new pg.Client({ ...connection, user: "fixture",
    connectionTimeoutMillis: 3000, query_timeout: 5000 });
  try {
    let ready = false;
    child.stderr.on("data", chunk => {
      if (chunk.toString().includes("ready to accept connections")) ready = true;
    });
    for (let i = 0; !ready && i < 400 && child.exitCode === null; i++) await delay(50);
    assert.ok(ready, "startup failed");
    await admin.connect();
    const { rows } = await admin.query(`
      SELECT current_setting('server_version_num')::int / 10000 AS major,
             current_setting('listen_addresses') AS listen, inet_server_addr() AS addr,
             current_setting('data_directory') AS dir`);
    assert.deepEqual(rows, [{ major: 17, listen: "", addr: null, dir: data }]);
    await work(admin, connection);
  } finally {
    try {
      await admin.end();
    } finally {
      if (child.exitCode === null) child.kill("SIGINT");
      const timer = setTimeout(() => child.kill("SIGQUIT"), 10000);
      try {
        assert.deepEqual(await exited, [0, null]);
      } finally {
        clearTimeout(timer);
      }
      await assert.rejects(access(socket), { code: "ENOENT" });
      console.log("Verified server exit and socket removal");
    }
  }
}

export async function within(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function bindPort(host, port) {
  const server = createServer();
  try {
    server.listen({ host, port, signal: AbortSignal.timeout(5000) });
    await within(once(server, "listening"), 5000, "Loopback bind timed out");
    return server.address().port;
  } finally {
    if (server.listening) await within(new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }), 5000, "Loopback close timed out");
  }
}

async function directoryIdentity(path) {
  const info = await lstat(path, { bigint: true });
  assert.ok(info.isDirectory() && !info.isSymbolicLink());
  return [info.dev, info.ino];
}

export async function runWindows(pg, work, reportResidual = () => {}) {
  const bin = process.env.SOUQAK_PILOT_PG_BIN;
  assert.ok(bin && isAbsolute(bin), "Set SOUQAK_PILOT_PG_BIN to an absolute PostgreSQL 17.12 bin directory");
  const exe = name => join(bin, name + ".exe");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  assert.match(execFileSync(exe("postgres"), ["--version"], { env, encoding: "utf8", timeout: 5000 }),
    /PostgreSQL\) 17\.12\b/);
  await access(exe("pg_ctl"));
  const root = await realpath(await mkdtemp(join(tmpdir(), "souqak-dashboard-service-")));
  const rootIdentity = await directoryIdentity(root);
  const data = join(root, "data");
  const pidFile = join(data, "postmaster.pid");
  const password = randomBytes(32).toString("hex");
  const passwordFile = join(root, "init-password");
  const host = "127.0.0.1";
  let dataIdentity, port, child, closed, admin;
  const errors = [];
  async function attempt(work) {
    try {
      await work();
      return true;
    } catch (error) {
      errors.push(error);
      return false;
    }
  }
  async function verifyScratch() {
    assert.deepEqual(await directoryIdentity(root), rootIdentity);
    if (dataIdentity) assert.deepEqual(await directoryIdentity(data), dataIdentity);
  }
  function childRunning() {
    return child?.pid && child.exitCode === null && child.signalCode === null;
  }
  async function verifyStopTarget() {
    await verifyScratch();
    const [pid, directory, , recordedPort, , address] = (await readFile(pidFile, "utf8")).split(/\r?\n/);
    assert.equal(pid, String(child.pid));
    assert.equal(resolve(directory), data);
    assert.equal(recordedPort, String(port));
    assert.equal(address, host);
    await verifyScratch();
  }
  function stopPostgres(mode, waitSeconds) {
    execFileSync(exe("pg_ctl"), ["-D", data, "-m", mode, "-w", "-t", String(waitSeconds), "stop"],
      { env, timeout: (waitSeconds + 5) * 1000, killSignal: "SIGKILL", stdio: "ignore" });
  }
  try {
    try {
      await writeFile(passwordFile, password + "\n", { mode: 0o600 });
      execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
        "--pwfile=" + passwordFile, "--no-locale", "--no-sync", "-E", "UTF8"], { env, timeout: 60000 });
    } finally {
      await rm(passwordFile, { force: true });
    }
    dataIdentity = await directoryIdentity(data);
    port = await bindPort(host, 0);
    child = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
      "-c", "unix_socket_directories=", "-c", "lc_messages=C"],
    { env, stdio: ["ignore", "ignore", "pipe"] });
    closed = new Promise(resolve => child.once("close", (code, signal) => resolve([code, signal])));
    let ready = false;
    child.stderr.setEncoding("utf8");
    let tail = "";
    child.stderr.on("data", chunk => {
      tail += chunk;
      if (tail.includes("ready to accept connections")) ready = true;
      tail = tail.slice(-64);
    });
    const connection = { host, port, database: "postgres", password, ssl: false };
    await once(child, "spawn");
    admin = new pg.Client({ ...connection, user: "fixture",
      connectionTimeoutMillis: 3000, query_timeout: 5000 });
    for (let i = 0; !ready && i < 400 && child.exitCode === null; i++) await delay(50);
    assert.ok(ready, "startup failed");
    await admin.connect();
    const { rows } = await admin.query(`
      SELECT current_setting('listen_addresses') AS listen, inet_server_addr() AS addr,
             inet_server_port() AS port, current_setting('data_directory') AS dir`);
    assert.equal(rows[0].listen, host);
    assert.equal(rows[0].addr, host);
    assert.equal(rows[0].port, port);
    assert.equal(resolve(rows[0].dir), data);
    await work(admin, connection);
  } catch (error) {
    errors.push(error);
  } finally {
    await attempt(() => within(Promise.resolve().then(() => admin?.end()), 5000, "PostgreSQL admin close timed out"));
    if (childRunning()) {
      await attempt(async () => {
        await within(verifyStopTarget(), 5000, "PostgreSQL stop ownership check timed out");
        const stopped = await attempt(() => {
          if (childRunning()) stopPostgres("fast", 15);
        });
        if (!stopped && childRunning()) {
          await within(verifyStopTarget(), 5000, "PostgreSQL fallback ownership check timed out");
          if (childRunning()) stopPostgres("immediate", 5);
        }
      });
    }
    const childReleased = await attempt(async () => {
      if (!child) return;
      const exit = await within(closed, 5000, "Owned PostgreSQL child close timed out");
      if (child.pid) {
        assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" });
        if (exit[0] !== 0 || exit[1] !== null) errors.push(Error("PostgreSQL exited abnormally"));
      }
    });
    const portReleased = await attempt(async () => {
      if (port) await bindPort(host, port);
    });
    const scratchVerified = await attempt(() => within((async () => {
      await verifyScratch();
      await assert.rejects(lstat(pidFile), { code: "ENOENT" });
    })(), 5000, "Scratch verification timed out"));
    const scratchRemoved = childReleased && portReleased && scratchVerified &&
      await attempt(() => within((async () => {
        await rm(root, { recursive: true, maxRetries: 3 });
        await assert.rejects(lstat(root), { code: "ENOENT" });
      })(), 5000, "Scratch removal timed out"));
    if (!childReleased) {
      child.stderr.destroy();
      child.unref();
    }
    if (!scratchRemoved) {
      reportResidual({ pid: childReleased ? null : child?.pid ?? null, loopbackPort: port ?? null,
        retainedPath: root });
    }
  }
  if (errors.length) throw new AggregateError(errors, "Windows PostgreSQL fixture failed");
  console.log("Verified Windows PostgreSQL shutdown and fixture removal");
}

export const groups = {
  vendor: { orders: "new processing completed cancelled", products: "published", notifications: "read" },
  supplier: { quotes: "new processing", orders: "pending", products: "low", notifications: "read" },
  investor: { stores: "saved watching", opportunities: "new reviewed", notifications: "read" },
  factory: { requests: "new review ready completed", quotes: "ready", products: "low", notifications: "read" },
};
export const asOf = "2026-12-13";
export const ages = [0, 6, 7, 29, 30, 89, 90, -1];
export const date = age => new Date(Date.parse(asOf) - age * 86400000).toISOString().slice(0, 10);
export const file = name => readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");

export async function seed(db, first, second) {
  await db.query(await checked("./e6/bootstrap.sql",
    "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8"));
  await db.query(await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
    "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42"));
  await db.query(await file("2026-12-13-product-revision"));
  await db.query(await file("2026-12-13-dashboard-activity"));
  await db.query(`RESET ROLE;
    CREATE ROLE k2_reader NOLOGIN;
    CREATE ROLE k2_a LOGIN IN ROLE k2_reader, sq_member;
    CREATE ROLE k2_b LOGIN IN ROLE k2_reader, sq_member;
    INSERT INTO souqak.stores VALUES ('a',true),('b',true);`);
  await db.query("INSERT INTO souqak.identities VALUES ($1,'k2_a'),($2,'k2_b')", [first, second]);
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'a',true),($2,'b',true)", [first, second]);
  for (const [area, tabs] of Object.entries(groups)) {
    for (const tab of ["home", ...Object.keys(tabs)]) {
      await db.query(`INSERT INTO dashboard.entitlements
        SELECT user_id,merchant_id,$1,$2 FROM souqak.memberships`, [area, tab]);
      if (tab === "home") continue;
      for (const status of tabs[tab].split(" ")) {
        await db.query(`INSERT INTO dashboard.activity
          SELECT merchant_id,$1,$2,$3::text || '-' || n,$3,d, 'عنوان',merchant_id,
            'تفاصيل','detail',0,9007199254740991,n <> 9
          FROM souqak.memberships CROSS JOIN unnest($4::date[]) WITH ORDINALITY t(d,n)
          WHERE merchant_id = 'a' OR n = 1`, [area, tab, status, [...ages.map(date), asOf]]);
      }
    }
  }
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'a',true)", [second]);
  await db.query(`INSERT INTO dashboard.entitlements
    SELECT $1,merchant_id,area,tab FROM dashboard.entitlements WHERE merchant_id='a'`, [second]);
  await db.query(`
    GRANT USAGE ON SCHEMA dashboard TO k2_reader;
    GRANT EXECUTE ON FUNCTION dashboard.reader(text,text,text) TO k2_reader;
    GRANT SELECT ON dashboard.activity TO k2_reader`);
}
