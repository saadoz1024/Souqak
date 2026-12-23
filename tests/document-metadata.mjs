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
      SELECT current_setting('server_version_num')::int / 10000 AS major,
             current_setting('listen_addresses') AS listen, inet_server_addr() AS addr,
             current_setting('data_directory') AS dir`);
    assert.deepEqual(rows, [{ major: 17, listen: "", addr: null, dir: data }]);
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

const sql = await readFile(new URL("../db/migrations/2026-12-13-document-metadata.sql", import.meta.url), "utf8");
const table = "document_private.metadata";
const columns = "document_id, media_type, bytes";
const select = `SELECT ${columns} FROM ${table} ORDER BY document_id`;

async function owner(db) {
  await db.query("RESET SESSION AUTHORIZATION; SET ROLE e6_owner");
}

async function actor(db, who, merchant = "a") {
  await db.query(`RESET SESSION AUTHORIZATION; RESET ROLE; SET SESSION AUTHORIZATION e6_${who}`);
  await db.query("SELECT test.check_actor($1)", ["e6_" + who]);
  await db.query(`SET souqak.merchant_id = 'merchant-${merchant}'`);
}

async function inspect(db) {
  await actor(db, "guest");
  await assert.rejects(db.query(select), { code: "42501" });
  await actor(db, "alice");
  await assert.rejects(db.query(select), { code: "42501" });
  await assert.rejects(db.query("SELECT storage_key FROM souqak.documents"), { code: "42501" });
  assert.deepEqual((await db.query("SELECT id FROM souqak.documents ORDER BY id")).rows,
    [{ id: "d1" }, { id: "f1" }]);
  await owner(db);
  // Exercise the dormant policy without shipping any ACL changes.
  await db.query(`BEGIN;
    GRANT USAGE ON SCHEMA document_private TO sq_member;
    GRANT SELECT (id) ON document_private.bound_ids TO sq_member;
    GRANT SELECT (${columns}) ON ${table} TO sq_member`);
  async function visible(who, ids, merchant) {
    await actor(db, who, merchant);
    await db.query(`SELECT test.ok(row_security_active('${table}'), 'metadata RLS')`);
    assert.deepEqual((await db.query(select)).rows,
      ids.map(document_id => ({ document_id, media_type: "application/pdf", bytes: 1 })));
  }
  await visible("alice", ["d1", "f1"]);
  await visible("bob", ["d2", "f2"], "b");
  await visible("bob", []);
  await visible("alice", [], "b");
  await visible("supplier", ["d1"]);
  await visible("factory", ["f1"]);
  for (const role of ["revoked", "parents", "files", "mismatch"]) await visible(role, []);
  await owner(db);
  await db.query("SAVEPOINT relink");
  await db.query("UPDATE souqak.documents SET order_id=NULL, request_id='r1' WHERE id='d1'");
  await visible("alice", ["f1"]);
  await owner(db);
  await db.query("ROLLBACK TO relink");
  await db.query("UPDATE souqak.memberships SET active=false WHERE user_id='user-b'");
  await visible("bob", [], "b");
  await owner(db);
  await db.query(`UPDATE ${table} SET revoked=true WHERE document_id='d1';
    UPDATE ${table} SET expires_at=statement_timestamp() WHERE document_id='f1'`);
  await visible("alice", []);
  await owner(db);
  await assert.rejects(db.query(`UPDATE ${table} SET revoked=false WHERE document_id='d1'`),
    { code: "23514" });
  await db.query("ROLLBACK");
}

async function exercise(db) {
  const insert = `INSERT INTO ${table}
    (document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
    VALUES ($1,$2,$3,$4,$5,$6,now()+interval '1 hour',now()+interval '2 hours')`;
  const add = (id, merchant, order, request, type = "application/pdf", bytes = 1) =>
    db.query(insert, [id, merchant, order, request, type, bytes]);
  for (const [type, bytes] of [["image/svg+xml", 1], ["image/png", 0], ["image/jpeg", 5242881]])
    await assert.rejects(add("d1","merchant-a","o1",null,type,bytes), { code: "23514" });
  for (const args of [["merchant-b","o2",null], ["merchant-a",null,"r1"], ["merchant-a","o1","r1"]])
    await assert.rejects(add("d1", ...args), { code: "23514" });
  for (const n of [1, 2]) {
    const merchant = n === 1 ? "merchant-a" : "merchant-b";
    await add("d"+n, merchant, "o"+n, null);
    await add("f"+n, merchant, null, "r"+n);
  }
  await assert.rejects(add("d1","merchant-a","o1",null), { code: "23505" });
  await assert.rejects(db.query(`UPDATE ${table} SET retain_until=now()`), { code: "23514" });
  await db.query(`BEGIN; UPDATE ${table} SET scan='failed' WHERE document_id='d1';
    UPDATE ${table} SET scan='clean' WHERE document_id='f1';
    GRANT USAGE ON SCHEMA document_private TO sq_member;
    GRANT SELECT (id) ON document_private.bound_ids TO sq_member;
    GRANT SELECT (${columns}) ON ${table} TO sq_member`);
  await actor(db, "alice");
  assert.deepEqual((await db.query(select)).rows, []);
  await actor(db, "bob", "b");
  assert.deepEqual((await db.query(select)).rows, []);
  await assert.rejects(db.query(`SELECT * FROM ${table}`), { code: "42501" });
  await db.query("ROLLBACK");
  await owner(db);
  await db.query(`UPDATE ${table} SET scan='clean', complete=true`);
  await inspect(db);
}

for (const populated of [true, false]) {
  test(populated ? "upgrade, rollback and restart" : "empty install and restart", async () => {
    const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
    const host = await mkdtemp(resolve("../k3-"));
    try {
      assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
      execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
        "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
        { env: { LC_ALL: "C" }, timeout: 30000 });
      await runServer(bin, host, async db => {
        await db.query(bootstrap);
        await db.query(migration);
        await db.query(upgrade);
        if (populated) await db.query(seed);
        assert.match(sql, /COMMIT;\s*$/);
        await db.query(sql.replace(/COMMIT;\s*$/, "ROLLBACK;"));
        assert.equal((await db.query(`SELECT to_regclass('${table}') AS t`)).rows[0].t, null);
        await db.query(sql);
        if (!populated) await db.query(seed);
        await exercise(db);
      });
      await runServer(bin, host, inspect);
    } finally {
      await assert.rejects(access(join(host, "data", "postmaster.pid")), { code: "ENOENT" });
      await rm(host, { recursive: true });
    }
  });
}
