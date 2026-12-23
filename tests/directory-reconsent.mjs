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

test("existing and new directory decisions survive restart only for approved content", async () => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  try {
    assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
    execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
      { env: { LC_ALL: "C" }, timeout: 30000 });
    for (const restart of [false, true]) await runServer(bin, host, async admin => {
      const sql = (q, p) => admin.query(q, p);
      if (!restart) {
        await seed(admin, "private-v", "private-s");
        for (const [kind, [original]] of views) {
          for (const [suffix, id] of [["old", original.id], ["self", kind+"-self"],
            ["other", "a"], ["shared", "shared"], ["new", null]]) {
            const key = kind+"-"+suffix;
            await sql("INSERT INTO souqak.stores VALUES ($1,true)", [key]);
            if (id) await sql(insert, [key, kind, { ...original, id }, true]);
          }
        }
        await sql("SET ROLE e6_owner");
        await sql(await file("2026-12-13-directory-reconsent"));
        await sql("RESET ROLE");
        assert.equal((await sql(`SELECT count(*)::int AS n FROM directory.profiles p
          JOIN souqak.stores s ON s.id=p.profile->>'id'`)).rows[0].n, 0);
        assert.equal((await sql("SELECT count(*)::int AS n FROM directory.profiles")).rows[0].n, 8);
      }

      for (const [kind, [original, next], action, merchantId, user, accountId] of views) {
        const db = new pg.Client({ host, port: 5432, database: "postgres", user, ssl: false });
        await db.connect();
        try {
          const actor = { resolveSelection: () => ({ accountId, merchantId, membershipVersion: "1" }) };
          let onRelease;
          const read = createDirectoryService(actor, async () => ({
            query: (q, p) => db.query(q, p),
            async release(discard) {
              assert.equal(discard, false);
              const hook = onRelease;
              onRelease = undefined;
              await hook?.();
            },
          }));
          const get = () => read("session", "generation", { action });
          for (const q of ["SELECT * FROM directory.identifiers", "UPDATE directory.profiles SET listed=true"])
            await assert.rejects(db.query(q), { code: "42501" });
          const key = kind+"-old", fresh = kind+"-new";
          const replacement = { ...next, id: original.id, phone: "private" };
          const expected = visible({ ...next, id: original.id });
          if (restart) {
            assert.deepEqual(await get(), expected);
            console.log(kind, "restart retained renewed consent and opt-out");
            continue;
          }
          assert.deepEqual(await get(), visible(original));
          const revision = async k => (await sql(
            "SELECT revision FROM directory.profiles WHERE merchant_id=$1", [k])).rows[0].revision;
          const approve = (k, token) => sql(
            "UPDATE directory.profiles SET listed=true, approved_revision=$2 WHERE merchant_id=$1", [k, token]);
          const withdraw = k => sql("UPDATE directory.profiles SET listed=false WHERE merchant_id=$1", [k]);
          const old = await revision(key);
          await sql("UPDATE directory.profiles SET profile=$2,listed=true,approved_revision=revision WHERE merchant_id=$1",
            [key, replacement]);
          assert.deepEqual(await get(), empty);
          await assert.rejects(approve(key, old), { code: "23514" });
          await assert.rejects(sql("UPDATE directory.profiles SET listed=true WHERE merchant_id=$1", [key]),
            { code: "23514" });
          await approve(key, await revision(key));
          assert.deepEqual(await get(), expected);
          // The final SQL snapshot precedes release. A later commit can miss this read.
          const beforeWithdrawal = await revision(key);
          onRelease = () => withdraw(key);
          assert.deepEqual(await get(), expected);
          assert.deepEqual(await get(), empty);

          await assert.rejects(approve(key, beforeWithdrawal), { code: "23514" });
          for (const id of [fresh, "a", original.id, views.find(v => v[0] !== kind)[1][0].id])
            await assert.rejects(sql(insert, [fresh, kind, { ...next, id }, false]), { code: "23505" });
          for (const id of ["", "bad id", null, 5])
            await assert.rejects(sql(insert, [fresh, kind, { ...next, id }, false]), /Invalid directory profile/);
          // A stale snapshot cannot authorize the opposite namespace.
          const writer = new pg.Client({ host, port: 5432, database: "postgres", user: "fixture", ssl: false });
          await writer.connect();
          try {
            await writer.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
            assert.equal((await writer.query("SELECT id FROM directory.identifiers WHERE id=$1", [next.id])).rowCount, 0);
            await sql(insert, [fresh, kind, next, true]);
            await assert.rejects(writer.query("INSERT INTO souqak.stores VALUES ($1,true)", [next.id]),
              error => ["40001", "23505"].includes(error.code));
          } finally {
            await writer.end();
          }
          assert.deepEqual(await get(), empty);
          await approve(fresh, await revision(fresh));
          assert.deepEqual(await get(), visible(next));
          await assert.rejects(sql("INSERT INTO souqak.stores VALUES ($1,true)", [next.id]), { code: "23505" });
          await assert.rejects(sql("UPDATE souqak.stores SET id=$1 WHERE id='f'", [next.id]), { code: "23505" });
          await assert.rejects(sql("UPDATE directory.profiles SET profile=$2 WHERE merchant_id=$1",
            [fresh, { ...next, id: "b" }]), { code: "23505" });
          await withdraw(fresh);
          await approve(key, await revision(key));
          console.log(kind, "legacy, replacement, revision, release boundary, new fixture and collisions passed");
        } finally {
          await db.end();
        }
      }
    });
  } finally {
    await rm(host, { recursive: true });
  }
});
