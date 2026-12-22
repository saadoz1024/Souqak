import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { installLocalCatalog } from "../scripts/local-catalog.mjs";
import { GET } from "../app/api/catalog/route.ts";
import { bootstrap as bootstrapSession, command, publicSnapshot } from "../lib/dashboard-server.ts";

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
  FROM (VALUES ('sql-cup','open',true), ('draft','open',false),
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

test("local catalog GET and SSR share only guest SQL results", async () => {
  const bootstrap = await checked("./e6/bootstrap.sql",
    "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8");
  const migration = await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
    "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42");
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "../node_modules/@embedded-postgres/darwin-arm64/native/bin");
  // installLocalCatalog refuses a process that already has settings of ours.
  for (const key of Object.keys(process.env)) if (key.startsWith("SOUQAK_")) delete process.env[key];
  assert.ok(!Object.keys(process.env).some(key => key.startsWith("PG")), "Use a clean environment");
  const host = await mkdtemp(resolve("../db-"));
  assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
  execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
    "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
  const origin = "http://127.0.0.1:3159";
  const headers = new Headers({ host: new URL(origin).host, origin, "content-type": "application/json" });
  const get = (search = "") => GET(new Request(origin + "/api/catalog" + search, { headers }));
  const post = (body) => new Request(origin + "/api/dashboard", { method: "POST", headers, body });
  let reader;
  try {
    assert.throws(() => installLocalCatalog("relative", 3159));
    assert.throws(() => installLocalCatalog(host, 0));
    await runServer(bin, host, async admin => {
      await admin.query(bootstrap);
      await admin.query(migration);
      await admin.query(seed);
      await admin.query(`RESET ROLE;
        CREATE ROLE catalog_guest LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
        NOREPLICATION NOBYPASSRLS IN ROLE sq_guest`);
      globalThis.souqakGatedOrigin = origin;
      assert.throws(() => installLocalCatalog(host, 3159));
      delete globalThis.souqakGatedOrigin;
      reader = installLocalCatalog(host, 3159);
      assert.throws(() => { globalThis.souqakCatalogRead = undefined; });
      const session = await bootstrapSession(post());
      headers.set("cookie", session.headers.get("set-cookie").split(";")[0]);
      headers.set("x-session-instance", session.headers.get("x-session-instance"));
      assert.equal((await command(post(JSON.stringify({action:"vendor.catalog.publish", id:"p1"})))).status, 403);
      const snapshot = await publicSnapshot(headers);
      assert.equal(snapshot.expires, undefined);
      const all = snapshot.query(new URLSearchParams());
      assert.equal(all.count, 1);
      assert.equal(all.items[0].slug, "sql-cup");
      assert.equal(all.items[0].priceHalalas, 123456);
      assert.equal(all.items[0].originalHalalas, 130000);
      assert.doesNotMatch(JSON.stringify(all), /cost|merchant|published|activeStore/i);
      for (const search of ["", "?q=كوب", "?q=Cup", "?product=sql-cup", "?source=demo&user=fixture",
        "?min=1,234.56&max=١٬٢٣٤٫٥٦"]) {
        const res = await get(search);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("x-catalog-revision"), snapshot.revision);
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.deepEqual(await res.json(), all);
        assert.deepEqual(snapshot.query(new URLSearchParams(search)), all);
      }
      for (const slug of ["draft","inactive","cup","iphone"])
        assert.equal((await get("?product=" + slug)).status, 404);
      assert.equal((await (await get("?min=1234.57")).json()).count, 0);
      assert.equal((await GET(new Request(origin))).status, 403);
      assert.equal((await GET(new Request(origin, { method: "POST", headers }))).status, 403);
      await assert.rejects(publicSnapshot(new Headers()), { message: "Catalog unavailable" });
      assert.equal((await get("?q=a&q=b")).status, 400);
      assert.equal((await get("?product=sql-cup&min=5&max=4")).status, 400);
      await admin.query("BEGIN; LOCK TABLE souqak.products IN ACCESS EXCLUSIVE MODE");
      try {
        assert.equal((await get("?min=bad")).status, 400);
        const timeout = await get();
        assert.equal(timeout.status, 503);
        assert.deepEqual(await timeout.json(), { error: "unavailable" });
      } finally {
        await admin.query("ROLLBACK");
      }
      assert.equal((await get()).headers.get("x-catalog-revision"), snapshot.revision);
      await admin.query("SET ROLE e6_owner; UPDATE souqak.stores SET active=false WHERE id='open'");
      const empty = await get();
      assert.equal(empty.status, 200);
      assert.notEqual(empty.headers.get("x-catalog-revision"), snapshot.revision);
      assert.deepEqual(await empty.json(), { items: [], count: 0 });
      assert.equal((await publicSnapshot(headers)).revision, empty.headers.get("x-catalog-revision"));
      await admin.query("UPDATE souqak.stores SET active=true WHERE id='open'");
    });
    const failure = await get();
    assert.equal(failure.status, 503);
    assert.equal(failure.headers.get("cache-control"), "no-store");
    assert.deepEqual(await failure.json(), {error:"unavailable"});
    await assert.rejects(publicSnapshot(headers), {message:"Catalog unavailable"});
    await runServer(bin, host, async () => {
      assert.equal((await (await get()).json()).count, 1);
      assert.equal((await publicSnapshot(headers)).query(new URLSearchParams()).count, 1);
    });
  } finally {
    await reader?.close();
    await rm(host, { recursive: true });
  }
});
