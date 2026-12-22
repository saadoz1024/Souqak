import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

async function checked(path, digest) {
  const sql = await readFile(new URL(path, import.meta.url), "utf8");
  assert.equal(createHash("sha256").update(sql).digest("hex"), digest);
  return sql;
}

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

const bootstrap = await checked("./e6/bootstrap.sql",
  "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8");
const migration = await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
  "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42");
const seed = await checked("./e6/seed.sql",
  "2df124140b5ffe2b4ae80172420f50e157ac8da1820fa1fdec214466d419cb39");
const upgrade = await checked("../db/migrations/2026-12-13-product-revision.sql",
  "0ff367f72ef9b12ffb050847c9608a4108a32e9a6d089cdf0411b2be85a8c5ca");

import { randomUUID } from "node:crypto";
import { createActorResolver } from "../lib/server/actor.ts";
import { createAuth, limits } from "../lib/server/auth.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
const teamSql = await checked("../db/migrations/2026-12-13-team-state.sql",
  "1856729746bf51fb2834e2666981e2779d5ea41f5b1f4733a19744a7bfbe2de7");
import { createDocumentService } from "../lib/server/document-service.ts";

const merchant = "merchant-a";
const order = { kind: "order", id: "o1" }, request = { kind: "request", id: "r1" };
const permissions = ["supplier.order.read", "supplier.document.read", "factory.request.read", "factory.attachment.read"];
const grant = { permissions, owner: false, manage: false };
const item = { id: "d1", mediaType: "image/png", bytes: 10 };
const file = { ...item, id: "f1" };

function setup(host) {
  let now = Date.now(), code;
  const clock = () => now;
  const auth = createAuth(clock, (_, __, value) => { code = value; });
  function login() {
    const email = randomUUID() + "@example.invalid", secret = randomUUID();
    assert.ok(auth.register(email, secret).ok && auth.confirm(code).ok);
    const result = auth.signIn(email, secret);
    assert.ok(result.ok);
    return { session: result.session, userId: auth.resolve(result.session).accountId };
  }
  const owner = login(), user = login();
  const pool = new pg.Pool({ host, port: 5432, database: "postgres", user: "team_fixture",
    ssl: false, connectionTimeoutMillis: 2000, query_timeout: 5000, max: 1 });
  pool.on("error", error => {
    // Only administrative shutdown is expected on an idle client at restart.
    assert.equal(error.code, "57P01");
  });
  const team = createTeamRepository(pool, auth, merchant, clock, (_, value) => { code = value; return true; });
  const seeds = [
    { ...grant, userId: owner.userId, merchantId: merchant, owner: true, manage: true },
    { ...grant, userId: user.userId, merchantId: merchant },
  ];
  let cached = [];
  const sync = async () => { cached = (await team.read()).memberships; };
  const revision = async () => (await team.read()).revision;
  const actor = createActorResolver(auth, () => ({
    memberships: cached, orders: [], requests: [], products: [], files: [],
  }));
  const select = () => actor.select(user.session, merchant);
  let generation;
  const hooks = { wrong: false, opened: 0, closed: 0, release: async () => {}, after: async () => {} };
  const service = createDocumentService(actor, () => cached, async account => {
    assert.equal(account, user.userId);
    const db = new pg.Client({ host, port: 5432, database: "postgres", ssl: false,
      user: hooks.wrong ? owner.userId : account, connectionTimeoutMillis: 2000, query_timeout: 5000 });
    try { await db.connect(); } catch (error) { await db.end(); throw error; }
    hooks.opened++;
    return {
      async query(sql, args) {
        const result = await db.query(sql, args);
        if (sql.includes('AS "mediaType"')) {
          assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
          await hooks.after(db);
        }
        return result;
      },
      async release(discard) {
        try {
          assert.equal(discard, false);
          const check = await db.query("SELECT nullif(current_setting('souqak.merchant_id',true),'') AS scope");
          assert.deepEqual(check.rows, [{ scope: null }]);
          await hooks.release();
        } finally { await db.end(); hooks.closed++; }
      },
    };
  }, async business => {
    assert.equal(business, merchant);
    return team.read();
  });
  return {
    user, owner, hooks, pool, sync,
    async initialize() {
      assert.ok(await team.initialize(seeds));
      await sync();
      this.refresh();
    },
    read: (parent = order, id = "d1") => service.read(user.session, generation, parent, id),
    list: (parent = order) => service.list(user.session, generation, parent),
    refresh() { generation = select(); assert.ok(generation); },
    expire() { now += limits.sessionMs; },
    async change(list) {
      assert.ok(await team.change(await revision(), owner.session, user.userId, { ...grant, permissions: list }));
    },
    async rejoin() {
      assert.ok(await team.remove(await revision(), owner.session, user.userId));
      assert.ok(await team.invite(await revision(), owner.session, user.userId, grant));
      assert.ok(await team.accept(await revision(), user.session, code));
      await sync();
    },
  };
}

async function populate(db, f) {
  for (const sql of [bootstrap, migration, upgrade, seed]) await db.query(sql);
  for (const name of ["metadata", "spent", "withdrawal"]) {
    await db.query(await readFile(new URL("../db/migrations/2026-12-13-document-" + name + ".sql", import.meta.url), "utf8"));
  }
  await db.query("RESET ROLE");
  await db.query("CREATE ROLE team_fixture LOGIN");
  await db.query("GRANT CREATE ON DATABASE postgres TO team_fixture; SET ROLE team_fixture");
  await db.query(teamSql);
  await db.query("RESET ROLE; REVOKE CREATE ON DATABASE postgres FROM team_fixture");
  await f.initialize();
  // Disposable socket-only cluster. Only generated UUIDs become login names.
  for (const { userId } of [f.user, f.owner]) {
    assert.match(userId, /^[0-9a-f-]{36}$/);
    await db.query(`CREATE ROLE "${userId}" LOGIN IN ROLE sq_member;
      GRANT USAGE ON SCHEMA document_private TO "${userId}";
      GRANT SELECT(id) ON document_private.bound_ids TO "${userId}";
      GRANT SELECT(document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
        ON document_private.metadata TO "${userId}"`);
    await db.query("INSERT INTO souqak.identities VALUES ($1,$1::text::name)", [userId]);
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [userId, merchant, permissions]);
  }
  await db.query(`
    INSERT INTO souqak.documents(id,merchant_id,order_id) VALUES ('pending','merchant-a','o1'), ('during','merchant-a','o1'), ('late','merchant-a','o1');
    INSERT INTO document_private.metadata(document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
      SELECT id,merchant_id,order_id,request_id,'image/png',10,'2100-01-01 UTC','2101-01-01 UTC'
      FROM souqak.documents;
    UPDATE document_private.metadata SET scan='clean',complete=true WHERE document_id NOT IN ('pending','during','late')`);
  await db.query(`BEGIN;
    UPDATE document_private.metadata SET scan='clean',complete=true WHERE document_id='pending';
    ROLLBACK`);
  const acl = await db.query(`SELECT has_schema_privilege($1::name,'team_private','usage') AS usage,
    has_table_privilege($1::name,'team_private.state','select') AS access`, [f.user.userId]);
  assert.deepEqual(acl.rows, [{ usage: false, access: false }]);
  f.hooks.after = client => client.query("SELECT 1/0");
  await assert.rejects(f.read(), { message: "Documents unavailable" });
  f.hooks.after = async () => {};
  assert.deepEqual(await f.list(), [item]);
  assert.deepEqual(await f.read(request, "f1"), file);
  assert.equal(await f.read(order, "pending"), null);
  assert.equal(await f.read(request), null);
  assert.equal(await f.read({ kind: "order", id: "o2" }, "d2"), null);
  f.hooks.wrong = true;
  assert.deepEqual(await f.list(), []);
  f.hooks.wrong = false;
  await f.rejoin();
  assert.equal(await f.read(), null);
  f.refresh();
  assert.deepEqual(await f.read(), item);
  f.hooks.after = async () => f.refresh();
  assert.deepEqual(await f.list(), []);
  f.hooks.after = async () => {
    f.hooks.after = async () => {};
    await f.change(permissions.slice(1));
  };
  assert.equal(await f.read(), null);
  const before = f.hooks.opened;
  assert.deepEqual(await f.list(), []);
  assert.equal(f.hooks.opened, before);
  await f.change(permissions);
  assert.equal(await f.read(), null); // Restored grants, different version. J2 still untouched.
  await f.sync();
  f.refresh();
  assert.deepEqual(await f.read(), item);
  f.hooks.release = async () => {
    f.hooks.release = async () => {};
    await f.change(permissions.slice(1));
  };
  assert.deepEqual(await f.list(), []);
  await f.change(permissions);
  await f.sync();
  f.refresh();
  const change = list => db.query("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [f.user.userId, list]);
  f.hooks.after = () => change(permissions.slice(1));
  assert.deepEqual(await f.list(), []);
  f.hooks.after = async () => {};
  assert.equal(await f.read(), null);
  await change(permissions.slice(0, 3));
  assert.deepEqual(await f.list(request), []);
  await change(permissions);
  await db.query("UPDATE document_private.metadata SET scan='clean',complete=true WHERE document_id='during'");
  assert.ok(await f.read(order, "during"));
  f.hooks.after = () => db.query("UPDATE document_private.metadata SET revoked=true WHERE document_id='during'");
  assert.equal(await f.read(order, "during"), null);
  f.hooks.after = async () => {};
  assert.deepEqual(await f.list(), [item]);
  assert.deepEqual(await f.read(), item);
  await db.query("UPDATE document_private.metadata SET scan='clean',complete=true WHERE document_id='late'");
  assert.ok(await f.read(order, "late"));
  f.hooks.release = async () => {
    f.hooks.release = async () => {};
    await db.query("UPDATE document_private.metadata SET revoked=true WHERE document_id='late'");
  };
  assert.equal(await f.read(order, "late"), null);
  await db.query("UPDATE souqak.documents SET order_id=NULL, request_id='r1' WHERE id='d1'");
  assert.equal(await f.read(), null);
  await db.query("UPDATE document_private.metadata SET revoked=true WHERE document_id='d1'");
  await db.query("UPDATE souqak.documents SET order_id='o1', request_id=NULL WHERE id='d1'");
  await assert.rejects(db.query("UPDATE document_private.metadata SET revoked=false WHERE document_id='d1'"), { code: "23514" });
  assert.equal(await f.read(), null);
}

test("J1/J2 and K3 on private PostgreSQL, including offline and restart", async () => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("../pg-"));
  const f = setup(host);
  try {
    assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
    execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
      { env: { LC_ALL: "C" }, timeout: 30000 });
    await runServer(bin, host, db => populate(db, f));
    await assert.rejects(f.list(), { message: "Documents unavailable" });
    await runServer(bin, host, async db => {
      assert.deepEqual(await f.list(), []);
      assert.deepEqual(await f.list(request), [file]);
      await db.query("UPDATE document_private.metadata SET expires_at='2000-01-01 UTC' WHERE document_id='f1'");
      assert.equal(await f.read(request, "f1"), null);
      await db.query("UPDATE document_private.metadata SET scan='clean',complete=true WHERE document_id='pending'");
      assert.ok(await f.read(order, "pending"));
      f.hooks.after = async () => f.expire();
      assert.deepEqual(await f.list(), []);
      assert.equal(await f.read(order, "pending"), null);
    });
  } finally {
    await f.pool.end();
    assert.equal(f.hooks.opened, f.hooks.closed);
    await assert.rejects(access(join(host, "data", "postmaster.pid")), { code: "ENOENT" });
    await rm(host, { recursive: true });
  }
});
