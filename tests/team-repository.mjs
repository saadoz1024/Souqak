import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { createTeamRepository } from "../lib/server/team-repository.ts";

const host = "127.0.0.1";
const useSocket = process.platform === "darwin";
const runFile = promisify(execFile);

async function within(label, milliseconds, work) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(label + " timed out")), milliseconds);
    });
    return await Promise.race([deadline, Promise.resolve().then(work)]);
  } finally {
    clearTimeout(timer);
  }
}

async function withPort(port, work) {
  const server = createServer();
  try {
    server.listen({ host, port, exclusive: true });
    await once(server, "listening");
    return await work(server.address().port);
  } finally {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  }
}

async function assertReleased(root, connection, child) {
  if (child?.pid) {
    assert.ok(child.exitCode !== null || child.signalCode !== null, "Owned PostgreSQL child has not exited");
    assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" }, "Owned PostgreSQL PID remains");
  }
  await within("PostgreSQL endpoint and PID file checks", 5000, async () => {
    await assert.rejects(lstat(join(root, "data", "postmaster.pid")), { code: "ENOENT" });
    if (useSocket) {
      const socket = join(root, ".s.PGSQL.5432");
      for (const path of [socket, socket + ".lock"])
        await assert.rejects(lstat(path), { code: "ENOENT" });
    } else if (connection.port) {
      await withPort(connection.port, () => {});
    }
  });
}

async function stopPostgres(executable, root, connection, child, exited, assertScratchIdentity) {
  const data = join(root, "data");
  const running = () => child.exitCode === null && child.signalCode === null;
  async function assertOwnership() {
    const scratch = await assertScratchIdentity();
    const dataPath = await realpath(data);
    assert.equal(relative(join(scratch, "data"), dataPath), "", "PostgreSQL data directory was redirected");
    const [pid, directory, , port] = (await readFile(join(dataPath, "postmaster.pid"), "utf8")).split(/\r?\n/);
    assert.equal(Number(pid), child.pid, "PostgreSQL PID file does not match the owned child");
    assert.ok(directory, "PostgreSQL PID file lacks a data directory");
    assert.equal(relative(dataPath, await realpath(directory)), "", "PostgreSQL PID file belongs to a different cluster");
    assert.equal(Number(port), connection.port, "PostgreSQL PID file has a different port");
  }
  async function stop(mode) {
    if (!running()) return;
    await within("PostgreSQL stop ownership check", 5000, assertOwnership);
    if (!running()) return;
    if (useSocket) {
      const signal = mode === "fast" ? "SIGINT" : "SIGQUIT";
      assert.ok(child.kill(signal), `Could not signal owned PostgreSQL child with ${signal}`);
      return;
    }
    await within(`pg_ctl ${mode} stop`, 9000, () => runFile(executable("pg_ctl"),
      ["-D", data, "-m", mode, "-w", "-t", "5", "stop"], { timeout: 8000, killSignal: "SIGKILL" }));
  }
  try {
    await stop("fast");
    assert.deepEqual(await within("Owned PostgreSQL exit", 5000, () => exited), [0, null]);
  } catch (error) {
    try {
      try {
        await stop("immediate");
      } finally {
        await within("Owned PostgreSQL exit after fallback", 5000, () => exited);
      }
    } catch (fallbackError) {
      throw new AggregateError([error, fallbackError], "PostgreSQL fast and fallback shutdown failed");
    }
    throw error;
  } finally {
    child.unref();
  }
}

async function runServer(executable, root, connection, password, assertScratchIdentity, ownChild, work) {
  const data = join(root, "data");
  const log = await open(join(root, "postgres.log"), "a");
  const admin = new pg.Client({ ...connection, user: "fixture", password });
  try {
    const address = useSocket
      ? ["-c", "listen_addresses=", "-k", root, "-c", "unix_socket_permissions=0700"]
      : ["-h", host, "-c", "unix_socket_directories="];
    const child = spawn(executable("postgres"), ["-D", data, "-p", String(connection.port), ...address],
      { env: useSocket ? { LC_ALL: "C" } : process.env, stdio: ["ignore", log.fd, log.fd] });
    ownChild(child);
    await once(child, "spawn");
    const exited = once(child, "exit");
    void exited.catch(() => {});
    try {
      for (let attempt = 0; ; attempt++) {
        const probe = new pg.Client({ ...connection, user: "fixture", password });
        try {
          await probe.connect();
          break;
        } catch (error) {
          if (!["ENOENT", "ECONNREFUSED", "57P03"].includes(error.code)) throw error;
          if (child.exitCode !== null || child.signalCode !== null || attempt === 29) throw error;
          await delay(150);
        } finally {
          await within("PostgreSQL readiness probe close", 5000, () => probe.end());
        }
      }
      await admin.connect();
      const { rows: [server] } = await admin.query(`
        SELECT current_setting('server_version_num')::int AS version,
               current_setting('listen_addresses') AS listen, host(inet_server_addr()) AS address,
               current_setting('data_directory') AS directory`);
      assert.equal(server.version, 170012);
      assert.equal(server.listen, useSocket ? "" : host);
      assert.equal(server.address, useSocket ? null : host);
      assert.equal(resolve(server.directory), resolve(data));
      await work(admin);
    } finally {
      try {
        await within("PostgreSQL admin close", 5000, () => admin.end());
      } finally {
        await stopPostgres(executable, root, connection, child, exited, assertScratchIdentity);
      }
    }
  } finally {
    await within("PostgreSQL log close", 5000, () => log.close());
  }
}

async function raceRemoval(db, pool, openTeam, team, owner, user) {
  const holdingLock = Promise.withResolvers();
  const commit = Promise.withResolvers();
  const waitingBackend = Promise.withResolvers();
  const pausedTeam = openTeam("a", {
    async connect() {
      const client = await pool.connect();
      return {
        async query(sql, values) {
          if (sql === "COMMIT") {
            // Hold the real row lock while the other backend attempts the same revision.
            holdingLock.resolve(client.processID);
            await commit.promise;
          }
          return client.query(sql, values);
        },
        release: discard => client.release(discard),
      };
    },
  });
  const captureWaiter = client => waitingBackend.resolve(client.processID);
  const first = pausedTeam.remove("3", owner, user);
  const attempts = [first];
  try {
    const blocker = await within("First removal commit checkpoint", 3000, () => Promise.race([
      holdingLock.promise,
      first.then(() => assert.fail("First removal finished before its commit checkpoint")),
    ]));
    pool.once("acquire", captureWaiter);
    const second = team.remove("3", owner, user);
    attempts.push(second);
    const deadline = performance.now() + 2500;
    const observed = (async () => {
      const waiter = await waitingBackend.promise;
      assert.ok(Number.isInteger(blocker) && Number.isInteger(waiter));
      assert.notEqual(waiter, blocker);
      while (performance.now() < deadline) {
        const { rows: [lock] } = await db.query(
          "SELECT $1::integer = ANY(pg_blocking_pids($2::integer)) AS blocked", [blocker, waiter]);
        if (lock.blocked) return;
        await delay(25);
      }
      assert.fail("PostgreSQL did not report the second removal blocked by the first");
    })();
    await within("Concurrent removal lock check", 3000, () => Promise.race([
      observed,
      second.then(() => assert.fail("Second removal finished before PostgreSQL reported blocking")),
    ]));
  } finally {
    pool.off("acquire", captureWaiter);
    commit.resolve();
    await within("Removal operations settle", 8000, () => Promise.allSettled(attempts));
  }
  assert.deepEqual(await Promise.all(attempts), [true, false]);
}

test("private durable team transitions across native restart", async () => {
  const bin = process.env.SOUQAK_TEAM_TEST_PG_BIN
    ?? (process.platform === "darwin" && process.arch === "arm64"
      ? resolve("node_modules/@embedded-postgres/darwin-arm64/native/bin") : undefined);
  assert.ok(bin, "Set SOUQAK_TEAM_TEST_PG_BIN to the PostgreSQL 17.12 bin directory");
  const executable = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const temp = useSocket ? "/tmp" : resolve(tmpdir());
  const realTemp = await realpath(temp);
  const prefix = useSocket ? "j3-" : "souqak-team-";
  const root = await mkdtemp(join(temp, prefix));
  const scratch = join(realTemp, basename(root));
  let identity;
  async function assertScratchIdentity() {
    assert.ok(identity?.isDirectory(), "PostgreSQL scratch identity was not saved");
    assert.equal(relative(scratch, await realpath(root)), "", "PostgreSQL scratch path was redirected");
    const current = await lstat(scratch, { bigint: true });
    assert.ok(current.isDirectory() && current.dev === identity.dev && current.ino === identity.ino,
      "PostgreSQL scratch directory identity changed");
    return scratch;
  }
  const password = useSocket ? undefined : randomBytes(32).toString("hex");
  const teamPassword = useSocket ? undefined : randomBytes(32).toString("hex");
  const passwordFile = join(root, "fixture-password");
  const connection = { host: useSocket ? root : host, port: useSocket ? 5432 : undefined,
    database: "postgres", ssl: false, connectionTimeoutMillis: useSocket ? 3000 : 1500,
    statement_timeout: 5000, query_timeout: 6500 };
  const owner = randomUUID(), user = randomUUID(), other = randomUUID();
  const auth = { resolve: key => [owner, user, other].includes(key)
    ? { accountId: key, expiresAt: 10_000_000 } : null };
  const basic = { permissions: ["supplier.order.read"], manage: false, owner: false };
  const manager = { ...basic, manage: true };
  const seeds = (merchantId, userId) => [{ ...manager, owner: true, merchantId, userId }];
  const inbox = [];
  let now = 1, original, pending, removed, unrelated, changed, fail = false;
  let postgres;
  async function run(work) {
    await runServer(executable, root, connection, password, assertScratchIdentity, child => { postgres = child; }, async admin => {
      const pool = new pg.Pool({ ...connection, user: "team_owner", password: teamPassword, max: 2 });
      const openTeam = (id, source = pool) => createTeamRepository(source, auth, id, () => now,
        (recipient, code) => {
          assert.equal(recipient, user);
          inbox.push(code);
          return !fail;
        });
      try {
        await work(admin, openTeam("a"), openTeam("b"), pool, openTeam);
      } finally {
        await within("PostgreSQL pool drain", 5000, () => pool.end());
      }
    });
    await assertReleased(root, connection, postgres);
  }
  try {
    assert.equal(relative(scratch, await realpath(root)), "", "PostgreSQL scratch path was redirected");
    identity = await lstat(scratch, { bigint: true });
    assert.ok(identity.isDirectory(), "PostgreSQL scratch is not a directory");
    if (!useSocket) {
      await within("Loopback port reservation", 5000, () => withPort(0, port => { connection.port = port; }));
      await writeFile(passwordFile, password + "\n", { mode: 0o600 });
    }
    const initAuth = useSocket ? ["--auth-local=trust", "--auth-host=reject"]
      : ["--auth=scram-sha-256", "--pwfile=" + passwordFile];
    execFileSync(executable("initdb"), ["-D", join(root, "data"), "-U", "fixture",
      ...initAuth, "--no-locale", "-E", "UTF8"],
      { env: useSocket ? { LC_ALL: "C" } : process.env, timeout: 30_000, stdio: "ignore" });
    if (!useSocket) await rm(passwordFile);
    await run(async (db, a, b) => {
      const credential = useSocket ? "" : ` PASSWORD '${teamPassword}'`;
      await db.query(`CREATE ROLE team_owner LOGIN NOSUPERUSER${credential};
        GRANT CREATE ON DATABASE postgres TO team_owner;
        CREATE ROLE sq_guest NOLOGIN;
        CREATE ROLE sq_member NOLOGIN;
        CREATE ROLE sq_publish NOLOGIN`);
      const migration = name => readFile(new URL("../db/migrations/" + name, import.meta.url), "utf8");
      await db.query(await migration("2026-12-12-merchant-boundaries.sql"));
      const grants = async () => (await db.query(`
        SELECT relname, relacl FROM pg_class
        WHERE relnamespace = 'souqak'::regnamespace ORDER BY relname`)).rows;
      const before = await grants();
      await db.query("SET ROLE team_owner");
      await db.query(await migration("2026-12-13-team-state.sql"));
      await db.query("RESET ROLE; REVOKE CREATE ON DATABASE postgres FROM team_owner");
      assert.deepEqual(await grants(), before);
      for (const role of ["sq_guest", "sq_member", "sq_publish"]) {
        await db.query(`SET ROLE ${role}`);
        for (const sql of ["SELECT * FROM team_private.state", "DELETE FROM team_private.state"])
          await assert.rejects(db.query(sql), { code: "42501" });
        await db.query("RESET ROLE");
      }
      assert.ok(await a.initialize(seeds("a", owner)));
      assert.ok(await b.initialize(seeds("b", other)));
      assert.equal(await a.initialize(seeds("a", other)), false);
      assert.equal(await b.invite("0", owner, user, basic), false);
      assert.equal(await a.remove("0", owner, owner), false);
      await db.query("ALTER TABLE team_private.state ADD CONSTRAINT fail_write CHECK (revision = 0)");
      await assert.rejects(a.invite("0", owner, user, basic), { message: "Team unavailable" });
      assert.equal(inbox.length, 0);
      assert.equal((await a.read()).audit.length, 0);
      await db.query("ALTER TABLE team_private.state DROP CONSTRAINT fail_write");
      const race = await Promise.all([a.invite("0", owner, user, basic), a.invite("0", owner, user, basic)]);
      assert.deepEqual(race.sort(), [false, true]);
      assert.equal(inbox.length, 1);
      assert.equal(await a.invite("1", owner, user, basic), false);
      assert.equal(await a.accept("1", other, inbox[0]), false);
      assert.ok(await b.invite("0", other, user, basic));
      assert.equal(await b.accept("1", user, inbox[0]), false);
      assert.ok(await a.accept("1", user, inbox[0]));
      original = await a.read();
      pending = await b.read();
      const data = JSON.stringify((await db.query("SELECT * FROM team_private.state")).rows);
      assert.ok(inbox.every(code => !data.includes(code)));
    });
    const version = snapshot => snapshot.memberships.find(m => m.userId === user).membershipVersion;
    await run(async (db, a, b, pool, openTeam) => {
      assert.deepEqual(await a.read(), original);
      assert.deepEqual(await b.read(), pending);
      assert.ok(await b.accept("1", user, inbox[1]));
      assert.ok(version(original));
      assert.notEqual(version(await b.read()), version(original));
      assert.ok(await a.change("2", owner, user, manager));
      const before = await a.read();
      changed = version(before);
      assert.notEqual(changed, version(original));
      unrelated = await b.read();
      assert.equal(await a.remove("3", other, user), false);
      assert.equal(await a.remove("2", owner, user), false);
      assert.equal(await a.remove("3", owner, owner), false);
      assert.deepEqual(await a.read(), before);

      now = 2;
      await raceRemoval(db, pool, openTeam, a, owner, user);
      removed = {
        revision: "4",
        memberships: before.memberships.filter(m => m.userId !== user),
        audit: [...before.audit, { action: "remove", merchantId: "a", actor: owner, target: user, at: now }],
      };
      assert.deepEqual(await a.read(), removed);
      assert.deepEqual(await b.read(), unrelated);
    });
    await run(async (_, a, b) => {
      assert.deepEqual(await a.read(), removed);
      assert.deepEqual(await b.read(), unrelated);
      assert.equal(await a.remove("4", owner, user), false);
      assert.equal(await a.remove("4", owner, owner), false);
      assert.deepEqual(await a.read(), removed);
      assert.ok(await a.invite("4", owner, user, manager));
      assert.equal(await a.accept("5", user, inbox[0]), false);
      assert.ok(await a.accept("5", user, inbox[2]));
      const result = await a.read();
      assert.ok(![changed, version(original)].includes(version(result)));
      assert.deepEqual(result.audit.map(e => e.action), ["invite","accept","change","remove","invite","accept"]);
      assert.equal(result.revision, "6");
      assert.ok(await b.remove("2", other, user));
      assert.ok(await b.invite("3", other, user, basic));
      assert.ok(await b.cancel("4", other, user));
      assert.ok(await b.invite("5", other, user, basic));
      now += 3600000;
      assert.equal(await b.accept("6", user, inbox.at(-1)), false);
      assert.deepEqual((await b.read()).audit.map(e => e.action), ["invite","accept","remove","invite","cancel","invite"]);
      assert.deepEqual(await a.read(), result);
      fail = true;
      await assert.rejects(b.invite("6", other, user, basic), { message: "Invitation committed, delivery uncertain" });
      assert.equal(await b.invite("7", other, user, basic), false);
      assert.equal(inbox.length, 6);
      assert.equal((await b.read()).audit.length, 7);
    });
  } finally {
    try {
      await assertReleased(scratch, connection, postgres);
      await within("Scratch identity check", 5000, assertScratchIdentity);
      await within("Scratch removal", 5000, async () => {
        await rm(scratch, { recursive: true, maxRetries: 3 });
        await assert.rejects(lstat(scratch), { code: "ENOENT" });
      });
    } catch (error) {
      const endpoint = useSocket ? join(root, ".s.PGSQL.5432") : `${host}:${connection.port ?? "unassigned"}`;
      throw Error(`Team fixture cleanup unverified (PID ${postgres?.pid ?? "unavailable"}, endpoint ${endpoint}, scratch ${scratch})`,
        { cause: error });
    }
  }
});
