import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createCatalogReader } from "../lib/server/catalog-connection.ts";

async function checked(path, digest) {
  const sql = await readFile(new URL(path, import.meta.url), "utf8");
  assert.equal(createHash("sha256").update(sql).digest("hex"), digest);
  return sql;
}

const seed = `
  INSERT INTO souqak.stores VALUES ('open', true), ('closed', false);
  INSERT INTO souqak.products
    (id, merchant_id, slug, published, name_ar, name_en, description_ar,
     description_en, category, brand, price_halalas, original_halalas,
     rating, store_label, cost_halalas)
  SELECT slug, merchant, slug, published, 'كوب', 'Cup', 'أزرق', 'Blue',
         'home', 'Sample', 123456, 130000, 4.5, 'Sample store', 500
  FROM (VALUES ('cup','open',true), ('draft','open',false),
               ('inactive','closed',true)) AS fixture(slug,merchant,published);
`;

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

const unavailable = { message: "Catalog unavailable" };
async function visible(reader) {
  const snapshot = await reader.read();
  const all = snapshot.query(new URLSearchParams());
  assert.equal(all.count, 1);
  assert.deepEqual(all.items, [{
    slug: "cup", name: { ar: "كوب", en: "Cup" },
    description: { ar: "أزرق", en: "Blue" }, category: "home",
    brand: "Sample", priceHalalas: 123456, originalHalalas: 130000,
    rating: 4.5, image: "/design/cup.webp", store: "Sample store",
  }]);
  for (const filter of ["q=كوب", "q=Cup", "product=cup", "min=1,234.56&max=1,234.56"])
    assert.deepEqual(snapshot.query(new URLSearchParams(filter)), all);
  for (const product of ["inactive", "draft"])
    assert.deepEqual(snapshot.query(new URLSearchParams({ product })), { count: 0, items: [] });
  return { all, revision: snapshot.revision };
}

test("native guest login, restart, saturation and revocation", async t => {
  const bootstrap = await checked("./e6/bootstrap.sql",
    "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8");
  const migration = await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
    "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42");
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("../db-"));
  t.after(() => rm(host, { recursive: true, force: true, maxRetries: 3 }));
  assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
  execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
    "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
  let pool;
  const reader = createCatalogReader(host, options => (pool = new pg.Pool(options)));
  let before;
  try {
    await runServer(bin, host, async admin => {
      console.log((await admin.query("SHOW server_version")).rows[0]);
      await admin.query(bootstrap);
      await admin.query("SELECT test.ok(current_user = 'e6_owner', 'migration owner')");
      await admin.query(migration);
      await admin.query(seed);
      await admin.query(`RESET ROLE;
        CREATE ROLE catalog_guest LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
          NOREPLICATION NOBYPASSRLS IN ROLE sq_guest`);
      await pool.query("SELECT test.check_actor('catalog_guest')");
      await pool.query(`SELECT test.ok(rolcanlogin AND NOT (rolcreatedb OR rolcreaterole
        OR rolreplication) AND NOT pg_has_role('e6_owner','MEMBER')
        AND NOT pg_has_role('sq_member','MEMBER') AND NOT pg_has_role('sq_publish','MEMBER'),
        'guest privileges') FROM pg_roles WHERE rolname = current_user`);
      for (const sql of ["SELECT slug FROM souqak.products", "SELECT active FROM souqak.stores",
        "UPDATE souqak.products SET published=true WHERE false",
        "UPDATE souqak.stores SET active=true WHERE false"])
        await assert.rejects(pool.query(sql), { code: "42501" });
      before = await visible(reader);
      console.log("Guest only, four denials, revision", before.revision);
    });
    await assert.rejects(reader.read(), unavailable);
    await runServer(bin, host, async admin => {
      assert.deepEqual(await visible(reader), before);
      const held = await pool.connect();
      try {
        const start = Date.now();
        await assert.rejects(reader.read(), unavailable);
        assert.ok(Date.now() - start >= 900 && Date.now() - start < 4000);
        assert.equal(pool.waitingCount, 0);
      } finally {
        held.release();
      }
      assert.deepEqual(await visible(reader), before);
      await admin.query("BEGIN; LOCK TABLE souqak.products IN ACCESS EXCLUSIVE MODE");
      try {
        const start = Date.now();
        await assert.rejects(reader.read(), unavailable);
        assert.ok(Date.now() - start >= 1900 && Date.now() - start < 2900);
      } finally {
        await admin.query("ROLLBACK");
      }
      assert.deepEqual(await visible(reader), before);
      await admin.query("SET ROLE e6_owner; UPDATE souqak.stores SET active=false WHERE id='open'");
      const empty = await reader.read();
      assert.notEqual(empty.revision, before.revision);
      assert.deepEqual(empty.query(new URLSearchParams()), { items: [], count: 0 });
    });
  } finally {
    await reader.close();
  }
  await assert.rejects(reader.read(), unavailable);
});
