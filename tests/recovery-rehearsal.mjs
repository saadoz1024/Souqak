import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

assert.match(process.version, /^v24\./);
for (const name of Object.keys(process.env)) {
  if (name.startsWith("PG")) delete process.env[name];
}
const bin = resolve(process.argv[2] ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
const env = { LC_ALL: "C", COPYFILE_DISABLE: "1", PATH: "/usr/bin:/bin" };
function run(file, args, input) {
  return execFileSync(file, args, { env, input, timeout: 30000, maxBuffer: 64 << 20 });
}
assert.match(run(join(bin, "postgres"), ["--version"]).toString(), / 17\.12\s*$/);
const inputs = [
  ["e6/bootstrap.sql", "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8"],
  ["../db/migrations/2026-12-12-merchant-boundaries.sql", "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42"],
  ["e6/seed.sql", "2df124140b5ffe2b4ae80172420f50e157ac8da1820fa1fdec214466d419cb39"],
].map(([path, hash]) => {
  const bytes = readFileSync(new URL(path, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
  return bytes.toString();
});

async function serve(dir, work) {
  const child = spawn(join(bin, "postgres"), ["-D", dir, "-k", dir,
    "-c", "listen_addresses=", "-c", "unix_socket_permissions=0700", "-p", "5432"],
    { env, stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  child.stderr.on("data", data => { log = (log + data).slice(-8192); });
  const closed = once(child, "close");
  const db = new pg.Client({ host: dir, database: "postgres", user: "fixture",
    port: 5432, ssl: false, connectionTimeoutMillis: 3000, query_timeout: 5000 });
  try {
    const ready = () => log.includes("ready to accept connections");
    for (let i = 0; i < 300 && !ready() && child.exitCode === null; i++) await delay(50);
    assert.ok(ready(), "private startup failed");
    await db.connect();
    const rows = async sql => (await db.query({ text: sql, rowMode: "array" })).rows;
    assert.deepEqual(await rows(`SELECT current_setting('data_directory'),
      current_setting('listen_addresses'), inet_server_addr(), current_setting('server_version_num')`),
      [[dir, "", null, "170012"]]);
    await work(rows);
  } finally {
    try {
      await db.end();
    } finally {
      if (child.exitCode === null) child.kill("SIGINT");
      const timer = setTimeout(() => child.kill("SIGQUIT"), 10000);
      try {
        assert.deepEqual(await closed, [0, null]);
      } finally {
        clearTimeout(timer);
      }
      assert.match(log, /database system is shut down/);
      for (const file of ["postmaster.pid", ".s.PGSQL.5432", ".s.PGSQL.5432.lock"])
        assert.ok(!existsSync(join(dir, file)));
    }
  }
}

async function fingerprint(rows) {
  const hash = createHash("sha256");
  for (const table of ["stores", "identities", "memberships", "products", "orders", "requests", "documents"]) {
    const data = await rows(`SELECT to_jsonb(t)::text FROM souqak.${table} t ORDER BY 1`);
    hash.update(JSON.stringify([table, data]));
  }
  return hash.digest("hex");
}

// Compare both clusters to the approved E6 surface. RLS can hide an unintended grant.
async function verifyGuestPrivileges(rows) {
  const catalog = ["slug", "name_ar", "name_en", "description_ar", "description_en",
    "category", "brand", "price_halalas", "original_halalas", "rating", "store_label", "image"];
  const privileges = await rows(`
    WITH relations AS (
      SELECT oid, relname FROM pg_class
      WHERE relnamespace = 'souqak'::regnamespace AND relkind IN ('r','p','v','m','f')
    ), options(suffix) AS (VALUES (''), (' WITH GRANT OPTION'))
    SELECT relname, '' AS column_name, privilege || suffix AS access
    FROM relations CROSS JOIN options
    CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE',
                            'REFERENCES','TRIGGER','MAINTAIN']) AS p(privilege)
    WHERE has_table_privilege(oid, privilege || suffix)
    UNION ALL
    SELECT relname, attname, privilege || suffix
    FROM relations JOIN pg_attribute ON attrelid = relations.oid
    CROSS JOIN options
    CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS p(privilege)
    WHERE attnum > 0 AND NOT attisdropped
      AND has_column_privilege(relations.oid, attnum, privilege || suffix)
    ORDER BY 1, 2, 3`);
  assert.deepEqual(privileges, ["", ...catalog.sort()].map(column => ["public_catalog", column, "SELECT"]));
  assert.deepEqual(await rows(`SELECT has_schema_privilege('souqak','USAGE'),
    has_schema_privilege('souqak','USAGE WITH GRANT OPTION'),
    has_schema_privilege('souqak','CREATE')`), [[true, false, false]]);
  assert.deepEqual(await rows(`SELECT proname FROM pg_proc
    WHERE pronamespace = 'souqak'::regnamespace AND has_function_privilege(oid, 'EXECUTE')`), []);
}

async function verify(rows) {
  const check = async (sql, expected) => assert.deepEqual(await rows(sql), expected);
  await check("SELECT id,merchant_id,published FROM souqak.products ORDER BY id", [
    ["p1","merchant-a",true], ["p2","merchant-a",false], ["p3","merchant-b",true],
    ["p4","merchant-b",false], ["p5","merchant-c",true], ["p6","merchant-c",false],
  ]);
  for (const [actor, own, products, order, request, docs] of [
    ["alice","a",[["p1"],["p2"]],["o1","pending"],["r1","open"],[["d1"],["f1"]]],
    ["bob","b",[["p3"],["p4"]],["o2","ready"],["r2","closed"],[["d2"],["f2"]]],
  ]) {
    await rows(`SET SESSION AUTHORIZATION e6_${actor}`);
    await rows(`SELECT test.check_actor('e6_${actor}')`);
    for (const selected of ["a", "b"]) {
      await rows(`SET souqak.merchant_id = 'merchant-${selected}'`);
      // Alice also holds catalog-only access to B in the E6 seed.
      await check("SELECT id FROM souqak.products ORDER BY id",
        selected === own ? products : actor === "alice" ? [["p3"],["p4"]] : []);
      await check("SELECT id,status FROM souqak.orders", selected === own ? [order] : []);
      await check("SELECT id,status FROM souqak.requests", selected === own ? [request] : []);
      await check("SELECT id FROM souqak.documents ORDER BY id", selected === own ? docs : []);
    }
    await assert.rejects(rows("SELECT notes FROM souqak.orders"), { code: "42501" });
    await rows("RESET SESSION AUTHORIZATION");
  }
  await rows("SET SESSION AUTHORIZATION e6_guest");
  await rows("SELECT test.check_actor('e6_guest')");
  await verifyGuestPrivileges(rows);
  await check("SELECT slug FROM souqak.public_catalog ORDER BY slug", [["cup"],["lamp"]]);
  await assert.rejects(rows("SELECT id FROM souqak.products"), { code: "42501" });
  await assert.rejects(rows("UPDATE souqak.products SET published=true"), { code: "42501" });
  await rows("RESET SESSION AUTHORIZATION");
}

const root = mkdtempSync("/private/tmp/u1-");
const source = join(root, "source");
const target = join(root, "target");
const key = randomBytes(32);
const elapsed = start => Math.round(performance.now() - start);
try {
  run(join(bin, "initdb"), ["-D", source, "-U", "fixture", "--auth-local=trust",
    "--auth-host=reject", "--no-locale", "-E", "UTF8"]);
  let original, changed, databaseBytes;
  await serve(source, async rows => {
    for (const sql of inputs) await rows(sql);
    await rows("RESET ROLE");
    original = await fingerprint(rows);
    await verify(rows);
    databaseBytes = Number((await rows("SELECT pg_database_size(current_database())"))[0][0]);
  });

  const start = performance.now();
  const plain = run("/usr/bin/tar", ["-czf", "-", "-C", source, "."]);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const backup = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  plain.fill(0);
  const backupMs = elapsed(start);

  await serve(source, async rows => {
    await rows("UPDATE souqak.orders SET status='changed' WHERE id='o1'");
    await rows("REVOKE SELECT ON souqak.public_catalog FROM sq_guest");
    changed = await fingerprint(rows);
    assert.notEqual(changed, original);
  });
  await serve(source, async rows => {
    assert.equal(await fingerprint(rows), changed);
    assert.deepEqual(await rows("SELECT status FROM souqak.orders WHERE id='o1'"), [["changed"]]);
    await rows("SET SESSION AUTHORIZATION e6_guest");
    await assert.rejects(rows("SELECT slug FROM souqak.public_catalog"), { code: "42501" });
  });

  mkdirSync(target, { mode: 0o700 });
  function restore(bytes) {
    assert.deepEqual(readdirSync(target), []);
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(-16));
    const archive = decipher.update(bytes.subarray(12, -16));
    try {
      decipher.final(); // Never feed unauthenticated bytes to tar.
      run("/usr/bin/tar", ["-xzf", "-", "-C", target], archive);
    } finally {
      archive.fill(0);
    }
  }
  const corrupt = Buffer.from(backup);
  corrupt[20] ^= 1;
  assert.throws(() => restore(corrupt), /authenticate/i);
  assert.deepEqual(readdirSync(target), []);

  const recovery = performance.now();
  restore(backup);
  const unpackMs = elapsed(recovery);
  let verifiedMs;
  await serve(target, async rows => {
    assert.equal(await fingerprint(rows), original);
    await verify(rows);
    verifiedMs = elapsed(recovery);
  });
  console.log(JSON.stringify({ databaseBytes, encryptedBytes: backup.length, backupMs,
    unpackMs, verifiedMs, original, changed, corruptRejected: true, restartPreservedChange: true,
    rollbackVerified: true, cleanStops: 4 }));
} finally {
  key.fill(0);
  rmSync(root, { recursive: true, force: true });
  assert.ok(!existsSync(root));
  console.log("Private fixture removed");
}
