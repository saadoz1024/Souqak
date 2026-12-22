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

const sql = await readFile(new URL("../db/migrations/2026-12-13-document-metadata.sql", import.meta.url), "utf8");
const table = "document_private.metadata";
import { createDocumentProcessor, createDocumentReader } from "../lib/server/document-repository.ts";
const ledger = await readFile(new URL("../db/migrations/2026-12-13-document-spent.sql", import.meta.url), "utf8");
const a = "merchant-a", b = "merchant-b";
const order = { kind: "order", id: "o1" }, request = { kind: "request", id: "r1" };
const other = { kind: "order", id: "o2" };
const meta = { mediaType: "image/jpeg", bytes: 5242880, expiresAt: 4102444800123,
  retainUntil: Number.MAX_SAFE_INTEGER };
const item = { id: "d1", mediaType: meta.mediaType, bytes: meta.bytes };

// Roles and grants exist only in this disposable cluster.
const fixtures = `
  INSERT INTO souqak.documents(id,merchant_id,order_id)
    SELECT id,'merchant-a','o1' FROM unnest(ARRAY['expired','partial','removed','pending']) id;
  RESET ROLE;
  CREATE ROLE processor NOLOGIN;
  GRANT USAGE ON SCHEMA souqak, document_private TO processor;
  GRANT SELECT(id,merchant_id,order_id,request_id) ON souqak.documents TO processor;
  CREATE POLICY links ON souqak.documents FOR SELECT TO processor USING (true);
  GRANT INSERT ON document_private.spent TO processor;
  CREATE POLICY claim ON document_private.spent FOR INSERT TO processor WITH CHECK (true);
  GRANT SELECT, INSERT, UPDATE(scan,complete,revoked), DELETE ON document_private.metadata TO processor;
  CREATE POLICY processing ON document_private.metadata TO processor USING (true) WITH CHECK (true);
  GRANT USAGE ON SCHEMA document_private TO e6_alice,e6_bob,e6_files,e6_parents;
  GRANT SELECT(id) ON document_private.bound_ids TO e6_alice,e6_bob,e6_files,e6_parents;
  GRANT SELECT(document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
    ON document_private.metadata TO e6_alice,e6_bob,e6_files,e6_parents;`;

function transaction(db, role, merchant = a, interrupt = false) {
  return async work => {
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL SESSION AUTHORIZATION " + role);
      await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchant]);
      const check = await db.query(`SELECT current_user = $1 AND session_user = $1
        AND NOT rolsuper AND NOT rolbypassrls AND row_security_active('document_private.metadata')
        AND row_security_active('souqak.documents') AS ok FROM pg_roles WHERE rolname=current_user`, [role]);
      assert.deepEqual(check.rows, [{ ok: true }]);
      const result = await work((sql, args) => db.query(sql, args));
      if (interrupt) throw new Error("interrupted");
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  };
}

async function populate(db) {
  for (const script of [bootstrap, migration, upgrade, seed, sql]) await db.query(script);
  // Before the upgrade, emulate Quality's raw SQL conversions and a spent ID.
  await db.query(`
    INSERT INTO souqak.documents(id,merchant_id,order_id)
      SELECT id,'merchant-a','o1' FROM unnest(ARRAY['micro','oversized','old']) id;
    INSERT INTO ${table}(document_id,merchant_id,order_id,media_type,bytes,expires_at,retain_until)
      SELECT id,'merchant-a','o1','image/jpeg',1.5,
        timestamptz '2100-01-01 UTC' + CASE WHEN id='micro' THEN interval '1 microsecond' ELSE interval '0' END,
        CASE WHEN id='oversized' THEN timestamptz '290000-01-01 UTC' ELSE timestamptz '2101-01-01 UTC' END
      FROM unnest(ARRAY['micro','oversized','old']) id;
    UPDATE ${table} SET scan='clean',complete=true`);
  await db.query(ledger);
  await db.query(`DELETE FROM ${table} WHERE document_id='old'`);
  await db.query(fixtures);
  const writer = createDocumentProcessor(transaction(db, "processor"), Date.now);
  const interrupted = createDocumentProcessor(transaction(db, "processor", a, true), Date.now);
  const alice = createDocumentReader(transaction(db, "e6_alice"), a);
  assert.equal(await writer.insert(a, order, "old", meta), false);
  assert.deepEqual(await alice.list(order), []);
  assert.equal(await writer.insert(b, other, "d1", meta), false);
  assert.equal(await writer.insert(a, request, "d1", meta), false);
  await assert.rejects(interrupted.insert(a, order, "d1", meta), /interrupted/);
  assert.ok(await writer.insert(a, order, "d1", meta));
  assert.equal(await writer.insert(a, order, "d1", meta), false);
  await assert.rejects(interrupted.finish("d1", "clean"), /interrupted/);
  assert.deepEqual(await alice.list(order), []);
  assert.ok(await writer.finish("d1", "clean"));
  assert.equal(await writer.finish("d1", "failed"), false);
  assert.deepEqual(await alice.read(order, "d1"), item);
  const times = await db.query(`SELECT extract(epoch from expires_at)*1000 AS x,
    extract(epoch from retain_until)*1000 AS r FROM ${table} WHERE document_id='d1'`);
  assert.deepEqual(times.rows, [{ x: meta.expiresAt+".000000", r: meta.retainUntil+".000000" }]);
  assert.ok(await writer.insert(a, request, "f1", { ...meta, bytes: 1, mediaType: "application/pdf" }));
  assert.ok(await writer.finish("f1", "failed"));
  assert.equal(await writer.finish("f1", "clean"), false);
  assert.ok(await writer.insert(b, other, "d2", meta));
  assert.ok(await writer.finish("d2", "clean"));
  assert.ok(await writer.insert(b, { kind: "request", id: "r2" }, "f2", { ...meta, mediaType: "image/png" }));
  assert.ok(await writer.finish("f2", "clean"));
  for (const id of ["partial","removed","pending"]) assert.ok(await writer.insert(a, order, id, meta));
  await db.query(`UPDATE ${table} SET scan='clean' WHERE document_id='partial'`);
  assert.ok(await writer.finish("removed", "clean"));
  assert.ok(await writer.revoke("removed"));
  assert.equal(await writer.revoke("removed"), false);
  const end = Date.now() + 2000;
  assert.ok(await writer.insert(a, order, "expired", { ...meta, expiresAt: end, retainUntil: end }));
  assert.ok(await writer.finish("expired", "clean"));
  assert.ok(await alice.read(order, "expired"));
  assert.equal(await writer.prune(), 0);
  await delay(Math.max(0, end - Date.now() + 10));
}

async function inspect(db) {
  const reader = (role, merchant = a) => createDocumentReader(transaction(db, "e6_"+role, merchant), merchant);
  const alice = reader("alice"), bob = reader("bob", b);
  assert.deepEqual(await alice.list(order), [item]);
  assert.deepEqual(await alice.read(order, "d1"), item);
  assert.deepEqual(await bob.read(other, "d2"), { ...item, id: "d2" });
  assert.deepEqual(await bob.list({ kind: "request", id: "r2" }), [{ ...item, id: "f2", mediaType: "image/png" }]);
  for (const role of ["files","parents","bob"]) assert.deepEqual(await reader(role).list(order), []);
  assert.equal(await alice.read(request, "f1"), null);
  const processor = createDocumentProcessor(transaction(db,"processor"), Date.now);
  assert.equal(await processor.finish("partial","clean"), false);
  assert.equal(await processor.finish("expired","clean"), false);
  assert.equal(await processor.finish("removed","clean"), false);
  assert.equal(await processor.insert(a, order, "d1", meta), false);
  for (const id of ["expired","pending","partial","removed","d2"]) assert.equal(await alice.read(order,id), null);
  for (const p of [request, other, { ...order, id:"wrong" }]) assert.equal(await alice.read(p,"d1"), null);
  assert.deepEqual(await createDocumentReader(transaction(db,"e6_alice"), b).list(order), []);
  await assert.rejects(transaction(db,"e6_alice")(q => q("SELECT storage_key FROM souqak.documents")), { code:"42501" });
  await db.query("UPDATE souqak.documents SET order_id=NULL,request_id='r1' WHERE id='d1'");
  assert.deepEqual(await alice.list(order), []);
  assert.equal(await alice.read(request,"d1"), null);
  await db.query("UPDATE souqak.documents SET order_id='o1',request_id=NULL WHERE id='d1'");
  assert.deepEqual(await alice.read(order,"d1"), item);
  await db.query("DELETE FROM souqak.memberships WHERE user_id='user-a' AND merchant_id='merchant-a'");
  assert.equal(await alice.read(order,"d1"), null);
  assert.deepEqual(await alice.list(order), []);
  const writer = createDocumentProcessor(transaction(db,"processor"), Date.now);
  assert.equal(await writer.prune(), 1);
  assert.equal(await writer.prune(), 0);
  assert.equal(await writer.insert(a,order,"expired",meta), false);
  assert.ok(await writer.revoke("d2"));
  assert.equal(await bob.read(other,"d2"), null);
}

test("restricted document transactions survive socket-only restart", async () => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("../db-"));
  try {
    assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
    execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
      { env: { LC_ALL: "C" }, timeout: 30000 });
    await runServer(bin, host, populate);
    await runServer(bin, host, inspect);
  } finally {
    await assert.rejects(access(join(host,"data","postmaster.pid")), { code:"ENOENT" });
    await rm(host, { recursive:true });
  }
});
