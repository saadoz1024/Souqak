import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createTeamRepository } from "../lib/server/team-repository.ts";
async function runServer(bin, host, work) {
  const data = join(host, "data");
  const child = spawn(join(bin, "postgres"), [
    "-D", data, "-c", "listen_addresses=", "-k", host, "-p", "5432",
    "-c", "unix_socket_permissions=0700",
  ], { env: { LC_ALL: "C" }, stdio: ["ignore", "ignore", "pipe"] });
  const exited = once(child, "exit");
  const socket = join(host, ".s.PGSQL.5432");
  const admin = new pg.Client({ host, port: 5432, database: "postgres", user: "fixture",
    ssl: false, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  try {
    let ready = false;
    child.stderr.on("data", chunk => {
      if (chunk.toString().includes("ready to accept connections")) ready = true;
    });
    for (let i = 0; !ready && i < 400 && child.exitCode === null; i++) await delay(50);
    assert.ok(ready, "startup failed");
    await admin.connect();
    const { rows } = await admin.query(`
      SELECT current_setting('server_version_num')::int AS major,
             current_setting('listen_addresses') AS listen, inet_server_addr() AS addr,
             current_setting('data_directory') AS dir`);
    assert.deepEqual(rows, [{ major: 170012, listen: "", addr: null, dir: data }]);
    await work(admin);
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
      for (const file of [socket, join(data, "postmaster.pid")])
        await assert.rejects(access(file), { code: "ENOENT" });
      console.log("Verified server exit and socket removal");
    }
  }
}

test("private durable team transitions across native restart", async () => {
  const bin = resolve("node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp("/tmp/j3-");
  const owner = randomUUID(), user = randomUUID(), other = randomUUID();
  const auth = { resolve: key => [owner, user, other].includes(key)
    ? { accountId: key, expiresAt: 10_000_000 } : null };
  const basic = { permissions: ["supplier.order.read"], manage: false, owner: false };
  const manager = { ...basic, manage: true };
  const seeds = (merchantId, userId) => [{ ...manager, owner: true, merchantId, userId }];
  const inbox = [];
  let now = 1, original, pending, fail = false;
  async function run(work) {
    await runServer(bin, host, async admin => {
      const pool = new pg.Pool({ host, port: 5432, user: "team_owner", database: "postgres",
        ssl: false, connectionTimeoutMillis: 3000, query_timeout: 5000 });
      const open = id => createTeamRepository(pool, auth, id, () => now,
        (recipient, code) => {
          assert.equal(recipient, user);
          inbox.push(code);
          return !fail;
        });
      try {
        await work(admin, open("a"), open("b"));
      } finally {
        await pool.end();
      }
    });
  }
  try {
    execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
      { env: { LC_ALL: "C" }, timeout: 30000 });
    await run(async (db, a, b) => {
      await db.query(`CREATE ROLE team_owner LOGIN NOSUPERUSER;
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
    await run(async (_, a, b) => {
      assert.deepEqual(await a.read(), original);
      assert.deepEqual(await b.read(), pending);
      assert.ok(await b.accept("1", user, inbox[1]));
      const version = snapshot => snapshot.memberships.find(m => m.userId === user).membershipVersion;
      assert.ok(version(original));
      assert.notEqual(version(await b.read()), version(original));
      assert.ok(await a.change("2", owner, user, manager));
      const changed = version(await a.read());
      assert.notEqual(changed, version(original));
      assert.equal(await a.remove("2", owner, user), false);
      assert.ok(await a.remove("3", owner, user));
      assert.equal((await a.read()).memberships.length, 1);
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
    await rm(host, { recursive: true, force: true });
  }
});
