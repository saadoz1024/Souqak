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
const meta = { mediaType: "image/jpeg", bytes: 5242880, expiresAt: 4102444800123,
  retainUntil: Number.MAX_SAFE_INTEGER };
// Roles and grants exist only in this disposable cluster.
const fixtures = `
  INSERT INTO souqak.documents(id,merchant_id,order_id)
    SELECT id,'merchant-a','o1' FROM unnest(ARRAY['pending']) id;
  RESET ROLE;
  CREATE ROLE processor NOLOGIN;
  GRANT USAGE ON SCHEMA souqak, document_private TO processor;
  GRANT SELECT(id,merchant_id,order_id,request_id) ON souqak.documents TO processor;
  CREATE POLICY links ON souqak.documents FOR SELECT TO processor USING (true);
  GRANT INSERT ON document_private.spent TO processor;
  CREATE POLICY claim ON document_private.spent FOR INSERT TO processor WITH CHECK (true);
  GRANT SELECT, INSERT, UPDATE(scan,complete,revoked), DELETE ON document_private.metadata TO processor;
  CREATE POLICY processing ON document_private.metadata TO processor USING (true) WITH CHECK (true);
  GRANT USAGE ON SCHEMA document_private TO e6_alice,e6_bob;
  GRANT SELECT(id) ON document_private.bound_ids TO e6_alice,e6_bob;
  GRANT SELECT(document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
    ON document_private.metadata TO e6_alice,e6_bob;`;

function transaction(db, role, merchant = a) {
  return async work => {
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL SESSION AUTHORIZATION " + role);
      await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchant]);
      const check = await db.query(`SELECT current_user = $1 AND session_user = $1
        AND NOT rolsuper AND NOT rolbypassrls AND row_security_active((SELECT oid FROM pg_class WHERE relname='metadata' AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname='document_private')))
        AND row_security_active('souqak.documents') AS ok FROM pg_roles WHERE rolname=current_user`, [role]);
      assert.deepEqual(check.rows, [{ ok: true }]);
      const result = await work((sql, args) => db.query(sql, args));
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  };
}

const cases = [
  [a, "e6_alice", "1", "e6_bob"],
  [b, "e6_bob", "2", "e6_alice"],
].flatMap(([merchant, role, n, outsider]) => {
  const order = { kind: "order", id: "o" + n };
  const request = { kind: "request", id: "r" + n };
  return [
    { merchant, role, outsider, id: "d" + n, parent: order, moved: request },
    { merchant, role, outsider, id: "f" + n, parent: request, moved: order },
  ];
});

async function setParent(db, id, parent) {
  const result = await db.query("UPDATE souqak.documents SET order_id=$2, request_id=$3 WHERE id=$1",
    [id, parent.kind === "order" ? parent.id : null, parent.kind === "request" ? parent.id : null]);
  assert.equal(result.rowCount, 1);
}

async function hidden(db, { merchant, role, outsider, id, parent, moved }) {
  for (const principal of [role, outsider]) {
    const reader = createDocumentReader(transaction(db, principal, merchant), merchant);
    for (const link of [parent, moved]) {
      assert.equal(await reader.read(link, id), null);
      assert.ok(!(await reader.list(link)).some(item => item.id === id));
    }
  }
}

async function populate(db) {
  const withdrawal = await readFile(new URL("../db/migrations/2026-12-13-document-withdrawal.sql", import.meta.url), "utf8");
  for (const script of [bootstrap, migration, upgrade, seed, sql, ledger, withdrawal]) await db.query(script);
  await db.query("RESET ROLE");
  // Resolve the RLS check by OID so schema lookup cannot cause a false denial.
  for (const { role, merchant } of cases.filter(c => c.parent.kind === "order")) {
    const legacy = transaction(db, role, merchant);
    assert.equal((await legacy(q => q("SELECT id FROM souqak.documents"))).rowCount, 2);
    await assert.rejects(legacy(q => q("SELECT document_id FROM " + table)), { code: "42501" });
  }
  console.log("PASS both legacy readers before test grants");
  await db.query("SET ROLE e6_owner");
  await db.query(fixtures);
  const writer = createDocumentProcessor(transaction(db, "processor"), Date.now);
  const reject = (id, change) => assert.rejects(
    db.query("UPDATE " + table + " SET " + change + " WHERE document_id=$1", [id]), { code: "23514" });
  assert.ok(await writer.insert(a, cases[0].parent, "pending", meta));
  await setParent(db, "pending", cases[0].moved);
  assert.equal(await writer.finish("pending", "clean"), false);
  await reject("pending", "revoked=true,scan='clean',complete=true");
  for (const entry of cases) {
    const { merchant, role, outsider, id, parent, moved } = entry;
    const reader = createDocumentReader(transaction(db, role, merchant), merchant);
    assert.equal(await writer.insert(merchant, moved, id, meta), false);
    assert.ok(await writer.insert(merchant, parent, id, meta));
    assert.ok(await writer.finish(id, "clean"));
    assert.equal((await reader.read(parent, id)).id, id);
    assert.equal(await createDocumentReader(transaction(db, outsider, merchant), merchant).read(parent, id), null);
    await setParent(db, id, moved);
    await hidden(db, entry);
    await reject(id, "revoked=true,bytes=1");
    await reject(id, "revoked=true,expires_at=expires_at-interval '1 day'");
    assert.equal(await writer.revoke(id), true, id + " withdrawal while moved");
    assert.equal(await writer.revoke(id), false);
    await hidden(db, entry);
    await setParent(db, id, parent);
    await reject(id, "revoked=false");
    await hidden(db, entry);
    console.log("PASS", id, "one withdrawal while moved, hidden after restoration");
  }
}

async function inspect(db) {
  const writer = createDocumentProcessor(transaction(db, "processor"), Date.now);
  for (const entry of cases) {
    await hidden(db, entry);
    assert.equal(await writer.revoke(entry.id), false);
    const result = await db.query(`SELECT FROM document_private.metadata m JOIN souqak.documents d
      ON d.id=m.document_id AND d.merchant_id=m.merchant_id
      AND d.order_id IS NOT DISTINCT FROM m.order_id AND d.request_id IS NOT DISTINCT FROM m.request_id
      WHERE m.document_id=$1 AND m.revoked AND m.complete AND m.scan='clean'`, [entry.id]);
    assert.equal(result.rowCount, 1);
  }
  console.log("PASS four restored links still revoked after restart");
}
test("withdrawals while moved survive socket-only restart", async () => {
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
