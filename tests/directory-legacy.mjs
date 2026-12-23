import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDirectoryService } from "../lib/server/directories.ts";
import { supplierProfiles } from "../lib/demo-directory.ts";
import { factoryProfiles } from "../lib/demo-factories.ts";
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

const file = name => readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");

async function seed(db, first, second) {
  await db.query(await checked("./e6/bootstrap.sql",
    "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8"));
  await db.query(await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
    "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42"));
  await db.query(await file("2026-12-13-product-revision"));
  await db.query(await file("2026-12-13-dashboard-activity"));
  await db.query(await checked("../db/migrations/2026-12-13-directory-consent.sql",
    "67a7cc8606053a04673f0767801ccd29d43a6e79f7df95f85d64eed5756d063c"));
  await db.query(`RESET ROLE;
    CREATE ROLE n1_a LOGIN IN ROLE sq_member;
    CREATE ROLE n1_b LOGIN IN ROLE sq_member;
    GRANT USAGE ON SCHEMA directory TO sq_member;
    GRANT EXECUTE ON FUNCTION directory.snapshot(text,text,text) TO sq_member;
    INSERT INTO souqak.stores VALUES ('a',true),('b',true),('f',true);`);
  await db.query("INSERT INTO souqak.identities VALUES ($1,'n1_a'),($2,'n1_b')", [first, second]);
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'a',true),($2,'b',true),($2,'a',true)", [first, second]);
  await db.query(`
    INSERT INTO dashboard.entitlements SELECT user_id,merchant_id,
      CASE merchant_id WHEN 'a' THEN 'vendor' ELSE 'supplier' END,'home' FROM souqak.memberships;
    INSERT INTO directory.entitlements SELECT user_id,merchant_id,action FROM souqak.memberships
      CROSS JOIN unnest(ARRAY['vendor.suppliers.read','supplier.factories.read']) action`);
}

const views = [
  ["supplier", supplierProfiles, "vendor.suppliers.read", "a", "n1_a", "private-v"],
  ["factory", factoryProfiles, "supplier.factories.read", "b", "n1_b", "private-s"],
];
const insert = `INSERT INTO directory.profiles(merchant_id,kind,profile,active,listed)
                VALUES ($1,$2,$3,true,$4)`;
const empty = { illustrative: true, items: [] };
const visible = ({ listed, ...item }) => ({ illustrative: true, items: [item] });

for (const upgrade of [true, false]) test(upgrade ? "legacy listings" : "fresh directory", async () => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  try {
    assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
    execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
      { env: { LC_ALL: "C" }, timeout: 30000 });
    await runServer(bin, host, async admin => {
      await seed(admin, "private-v", "private-s");
      const sql = (q, p) => admin.query(q, p);
      const profiles = async () => (await sql("SELECT * FROM directory.profiles ORDER BY merchant_id")).rows;
      async function populate() {
        for (const [kind, [original, next]] of views) {
          for (const suffix of ["edited", "inactive", "hidden"]) {
            const key = kind + "-" + suffix;
            await sql("INSERT INTO souqak.stores VALUES ($1,true)", [key]);
            await sql(insert, [key, kind, { ...original, id: key+"-public" }, suffix !== "hidden"]);
            if (suffix === "inactive")
              await sql("UPDATE directory.profiles SET active=false WHERE merchant_id=$1", [key]);
            if (suffix === "edited")
              await sql("UPDATE directory.profiles SET profile=$2 WHERE merchant_id=$1", [key, { ...next, phone: "private" }]);
          }
        }
      }
      if (upgrade) await populate();
      await sql("SET ROLE e6_owner");
      await sql(await file("2026-12-13-directory-reconsent"));
      const before = await profiles();
      assert.equal(before.filter(p => p.listed).length, upgrade ? 4 : 0);
      await sql(await file("2026-12-14-directory-legacy"));
      await sql("RESET ROLE");
      const after = await profiles();
      if (!upgrade) await populate();
      await sql("UPDATE directory.profiles SET active=true WHERE NOT active");
      const failures = [];
      for (const [kind, [, next], action, merchantId, user, accountId] of views) {
        const db = new pg.Client({ host, port: 5432, database: "postgres", user, ssl: false });
        await db.connect();
        try {
          const actor = { resolveSelection: () => ({ accountId, merchantId, membershipVersion: "1" }) };
          const read = createDirectoryService(actor, async () => ({
            query: (q, p) => db.query(q, p),
            async release(discard) { assert.equal(discard, false); },
          }));
          const get = () => read("session", "generation", { action });
          await assert.rejects(db.query("SELECT * FROM directory.profiles"), { code: "42501" });
          const result = await get();
          if (result?.items?.length) {
            failures.push([kind, result.items.length]);
            continue;
          }
          assert.deepEqual(result, empty);
          const key = kind + "-edited";
          const approve = token => sql(
            "UPDATE directory.profiles SET listed=true, approved_revision=$2 WHERE merchant_id=$1", [key, token]);
          const current = (await profiles()).filter(p => p.kind === kind);
          assert.equal(current.length, 3);
          const reviewed = current.find(p => p.merchant_id === key);
          assert.deepEqual(reviewed.profile, { ...next, phone: "private" });
          for (const p of current) {
            assert.equal(p.listed, false);
            assert.equal(p.approved_revision, null);
          }
          await assert.rejects(approve(null), { code: "23514" });
          await assert.rejects(approve(current.find(p => p !== reviewed).revision), { code: "23514" });
          if (upgrade) await assert.rejects(approve(before.find(p => p.merchant_id === key).revision), { code: "23514" });
          await approve(reviewed.revision);
          assert.deepEqual(await get(), visible(next));
          await sql("UPDATE directory.profiles SET listed=false WHERE merchant_id=$1", [key]);
          await assert.rejects(approve(reviewed.revision), { code: "23514" });
          assert.deepEqual(await get(), empty);
        } finally {
          await db.end();
        }
      }
      assert.deepEqual(failures, [], "unexpected listings before fresh approval");
      assert.equal(after.length, before.length);
      for (const [index, old] of before.entries()) {
        const row = after[index];
        if (!old.listed) assert.deepEqual(row, old);
        else {
          assert.notEqual(row.revision, old.revision);
          assert.deepEqual(row, { ...old, revision: row.revision, listed: false, approved_revision: null });
        }
      }
    });
  } finally {
    await rm(host, { recursive: true });
  }
});
