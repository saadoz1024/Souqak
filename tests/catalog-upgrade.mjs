import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { readPublicSnapshot } from "../lib/persistent-catalog.ts";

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

async function snapshot(db) {
  const view = await db.query("SELECT * FROM souqak.public_catalog ORDER BY slug");
  const reader = await readPublicSnapshot(sql => db.query(sql));
  const { items } = reader.query(new URLSearchParams());
  assert.deepEqual(items.map(item => item.slug).sort(), view.rows.map(row => row.slug));
  for (const row of [...view.rows, ...items])
    for (const key of ["revision", "merchant_id", "cost_halalas"]) assert.ok(!(key in row));
  return { items, revision: reader.revision, rows: view.rows };
}

async function actor(db, name) {
  await db.query("RESET SESSION AUTHORIZATION; RESET ROLE");
  await db.query(`SET SESSION AUTHORIZATION ${name}`);
  await db.query("SELECT test.check_actor($1)", [name]);
}

async function owner(db) {
  await db.query("RESET SESSION AUTHORIZATION; SET ROLE e6_owner");
  await db.query("SELECT test.ok(current_user = 'e6_owner', 'owner')");
}

async function boundaries(db) {
  await actor(db, "e6_guest");
  const catalog = await snapshot(db);
  assert.deepEqual(catalog.rows.map(row => row.slug), ["cup", "lamp"]);
  const denied = async sql => assert.rejects(db.query(sql), { code: "42501" });
  await denied("SELECT * FROM souqak.products");
  await denied("SELECT souqak.publish_product('p2')");
  await denied("UPDATE souqak.products SET published=true");
  await actor(db, "e6_bob");
  await db.query("SET souqak.merchant_id = 'merchant-a'");
  assert.deepEqual((await db.query("SELECT id FROM souqak.products")).rows, []);
  assert.deepEqual((await db.query("SELECT souqak.publish_product('p2') AS ok")).rows, [{ ok: false }]);
  await db.query("SET souqak.merchant_id = 'merchant-b'");
  assert.deepEqual((await db.query("SELECT id FROM souqak.products ORDER BY id")).rows,
    [{ id: "p3" }, { id: "p4" }]);
  await denied("UPDATE souqak.products SET published=true WHERE id='p4'");
  await denied("UPDATE souqak.products SET name_en='changed' WHERE id='p4'");
  await owner(db);
  return catalog;
}

async function state(db) {
  return (await db.query(`
    SELECT (SELECT jsonb_agg(to_jsonb(p) - 'revision' ORDER BY id) FROM souqak.products p) AS products,
           pg_get_viewdef('souqak.public_catalog'::regclass) AS definition,
           (SELECT jsonb_agg(ARRAY[relname, relacl::text] ORDER BY relname)
              FROM pg_class WHERE relnamespace='souqak'::regnamespace) AS relations,
           (SELECT jsonb_agg(ARRAY[attname, attacl::text] ORDER BY attnum)
              FROM pg_attribute WHERE attrelid='souqak.products'::regclass AND attacl IS NOT NULL) AS columns,
           (SELECT proacl::text FROM pg_proc
              WHERE oid='souqak.publish_product(text)'::regprocedure) AS publication
  `)).rows;
}

async function rehearse(db, ending, before, catalog) {
  assert.match(upgrade, /COMMIT;\s*$/);
  const trial = db.query(upgrade.replace(/COMMIT;\s*$/, ending));
  if (ending === "ROLLBACK;") await trial;
  else {
    await assert.rejects(trial, { code: "22012" });
    await db.query("ROLLBACK");
  }
  await assert.rejects(db.query("SELECT revision FROM souqak.products"), { code: "42703" });
  assert.deepEqual(await state(db), before);
  assert.deepEqual(await boundaries(db), catalog);
}

async function revisions(db, values) {
  const result = await db.query("SELECT revision FROM souqak.products ORDER BY id");
  assert.deepEqual(result.rows.map(row => row.revision), values.map(String));
}

async function exercise(db, catalog) {
  await revisions(db, [1, 1, 1, 1, 1, 1]);
  await db.query(`BEGIN;
    INSERT INTO souqak.products
    SELECT 'p7', merchant_id, 'sample', false, name_ar, name_en, description_ar, description_en,
           category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas, 99
      FROM souqak.products WHERE id='p1'`);
  await revisions(db, [1, 1, 1, 1, 1, 1, 1]);
  await db.query("ROLLBACK");
  for (const name of ["e6_guest", "e6_bob"]) {
    await actor(db, name);
    for (const sql of ["SELECT revision FROM souqak.products", "UPDATE souqak.products SET revision=9"])
      await assert.rejects(db.query(sql), { code: "42501" });
    await db.query(`SELECT test.ok(NOT has_any_column_privilege('souqak.products','UPDATE')
      AND NOT has_any_column_privilege('souqak.products','INSERT')
      AND NOT has_table_privilege('souqak.products','DELETE')
      AND NOT has_function_privilege('souqak.maintain_product_revision()', 'EXECUTE'), 'rights')`);
  }
  for (const ok of [true, false]) {
    await actor(db, "e6_alice");
    await db.query("SET souqak.merchant_id = 'merchant-a'");
    assert.deepEqual((await db.query("SELECT souqak.publish_product('p2') AS ok")).rows, [{ ok }]);
    await owner(db);
    await revisions(db, [1, 2, 1, 1, 1, 1]);
  }
  await actor(db, "e6_guest");
  const published = await snapshot(db);
  assert.notEqual(published.revision, catalog.revision);
  assert.deepEqual(published.rows.map(row => row.slug), ["bowl", "cup", "lamp"]);
  await owner(db);
  await db.query("UPDATE souqak.products SET revision=99, brand=brand");
  await revisions(db, [1, 2, 1, 1, 1, 1]);
  await db.query("UPDATE souqak.products SET cost_halalas=501, revision=0 WHERE id='p1'");
  await revisions(db, [2, 2, 1, 1, 1, 1]);
  await actor(db, "e6_guest");
  assert.deepEqual(await snapshot(db), published);
  await owner(db);
  await db.query("BEGIN; UPDATE souqak.products SET name_en='Replacement' WHERE id='p1'");
  await revisions(db, [3, 2, 1, 1, 1, 1]);
  await db.query("ROLLBACK");
  await revisions(db, [2, 2, 1, 1, 1, 1]);
}

for (const populated of [true, false]) {
  test(populated ? "populated upgrade and rollback" : "fresh install", async () => {
    const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
    const host = await mkdtemp(resolve("../i4-"));
    try {
      assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
      execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
        "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
        { env: { LC_ALL: "C" }, timeout: 30000 });
      await runServer(bin, host, async db => {
        console.log((await db.query("SHOW server_version")).rows[0]);
        await db.query(bootstrap);
        await db.query(migration);
        if (populated) await db.query(seed);
        const before = await state(db);
        const catalog = populated && await boundaries(db);
        if (populated) {
          await rehearse(db, "ROLLBACK;", before, catalog);
          await rehearse(db, "SELECT 1/0; COMMIT;", before, catalog);
        }
        await db.query(upgrade);
        assert.deepEqual(await state(db), before);
        if (!populated) await db.query(seed);
        const after = await boundaries(db);
        if (populated) assert.deepEqual(after, catalog);
        await exercise(db, after);
      });
    } finally {
      await assert.rejects(access(join(host, "data", "postmaster.pid")), { code: "ENOENT" });
      await rm(host, { recursive: true });
    }
  });
}
