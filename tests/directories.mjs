import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createTeam } from "../lib/server/team.ts";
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
  await db.query(await file("2026-12-13-directory-consent"));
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
  for (const [store, kind, profile] of [["b","supplier",supplierProfiles[0]], ["f","factory",factoryProfiles[0]]]) {
    const label = value => ({ ...value, private: "protected" });
    await db.query("INSERT INTO directory.profiles(merchant_id,kind,profile,active) VALUES ($1,$2,$3,true)",
      [store, kind, { ...profile, name: label(profile.name), phone: "protected",
        products: profile.products.map(label), capabilities: profile.capabilities?.map(label) }]);
  }
}

test("native persistent directories with explicit consent and live authority", async t => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  t.after(() => rm(host, { recursive: true, force: true, maxRetries: 3 }));
  assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
  execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
    "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
  const clock = () => Date.parse("2026-12-13T00:00:00Z");
  let code;
  const auth = createAuth(clock, (_, __, proof) => { code = proof; });
  function login() {
    const email = randomUUID() + "@example.invalid", secret = randomUUID();
    assert.ok(auth.register(email, secret).ok && auth.confirm(code).ok);
    const { session } = auth.signIn(email, secret);
    return { session, userId: auth.resolve(session).accountId };
  }
  const a = login(), b = login();
  const grant = { permissions: ["vendor.catalog.read"], manage: true, owner: true };
  const team = createTeam(auth, "a", [a, b].map(({ userId }) => ({ userId, merchantId: "a", ...grant })),
    clock, () => true);
  const other = createTeam(auth, "b", [{ userId: b.userId, merchantId: "b", ...grant, permissions: ["supplier.order.read"] }], clock, () => true);
  const actor = createActorResolver(auth, () => ({
    memberships: [...team.memberships(), ...other.memberships()], products: [], orders: [], requests: [], files: [],
  }));
  const ga = actor.select(a.session, "a"), gb = actor.select(b.session, "b");
  for (const restart of [false, true]) await runServer(bin, host, async admin => {
    assert.equal((await admin.query("SHOW server_version_num")).rows[0].server_version_num, "170012");
    if (!restart) await seed(admin, a.userId, b.userId);
    const clients = new Map();
    let wrong = false, after = async () => {};
    try {
      for (const [id, user] of [[a.userId, "n1_a"], [b.userId, "n1_b"]]) {
        const db = new pg.Client({ host, port: 5432, database: "postgres", user, ssl: false });
        await db.connect();
        clients.set(id, db);
      }
      const read = createDirectoryService(actor, async id => {
        const db = clients.get(wrong ? b.userId : id);
        return {
          async query(sql, values) {
            const result = await db.query(sql, values);
            if (sql.includes("directory.snapshot")) {
              assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
              const hook = after;
              after = async () => {};
              await hook();
            }
            return result;
          },
          release(discard) { assert.equal(discard, false); },
        };
      });
      const vendor = { action: "vendor.suppliers.read" }, supplier = { action: "supplier.factories.read" };
      const suppliers = () => read(a.session, ga, vendor);
      const factories = () => read(b.session, gb, supplier);
      const expected = ({ listed, ...item }) => ({ illustrative: true, items: [item] });
      const empty = { illustrative: true, items: [] };
      assert.equal(await read(a.session, ga, supplier), null);
      assert.equal(await read(b.session, gb, vendor), null);
      assert.equal(await read(a.session, gb, vendor), null);
      wrong = true;
      assert.equal(await suppliers(), null);
      wrong = false;
      await assert.rejects(clients.get(a.userId).query("SELECT * FROM directory.profiles"), { code: "42501" });
      if (!restart) {
        assert.deepEqual(await suppliers(), empty);
        assert.deepEqual(await factories(), empty);
        await admin.query("UPDATE directory.profiles SET listed=true");
      }
      assert.deepEqual(await suppliers(), expected(supplierProfiles[0]));
      assert.deepEqual(await factories(), expected(factoryProfiles[0]));
      if (!restart) return;
      for (const [get, store, sample] of [[suppliers,"b",supplierProfiles[0]], [factories,"f",factoryProfiles[0]]]) {
        for (const [table, key, flag] of [["souqak.stores","id","active"],
          ["directory.profiles","merchant_id","active"], ["directory.profiles","merchant_id","listed"]]) {
          const set = value => admin.query(`UPDATE ${table} SET ${flag}=$1 WHERE ${key}=$2`, [value, store]);
          after = () => set(false);
          assert.equal(await get(), null);
          assert.deepEqual(await get(), empty);
          await set(true);
          await set(true);
          assert.deepEqual(await get(), expected(sample));
        }
      }
      after = () => admin.query(`
        UPDATE directory.profiles SET listed=false WHERE merchant_id='b';
        UPDATE directory.profiles SET listed=true WHERE merchant_id='b'`);
      assert.equal(await suppliers(), null);
      assert.deepEqual(await suppliers(), expected(supplierProfiles[0]));
      after = () => admin.query("DELETE FROM dashboard.entitlements WHERE merchant_id='b'");
      assert.equal(await factories(), null);
      assert.equal(await factories(), null);
      await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'b','supplier','home')", [b.userId]);
      after = () => admin.query("DELETE FROM directory.entitlements WHERE merchant_id='a' AND action='vendor.suppliers.read'");
      assert.equal(await suppliers(), null);
      assert.equal(await suppliers(), null);
      assert.deepEqual(await factories(), expected(factoryProfiles[0]));
      after = () => admin.query("UPDATE souqak.memberships SET active=false WHERE merchant_id='b'");
      assert.equal(await factories(), null);
      await admin.query("UPDATE souqak.memberships SET active=true");
      await admin.query("REVOKE EXECUTE ON FUNCTION directory.snapshot(text,text,text) FROM sq_member");
      await assert.rejects(factories(), { message: "Directory unavailable" });
      await admin.query("GRANT EXECUTE ON FUNCTION directory.snapshot(text,text,text) TO sq_member");
      assert.deepEqual(await factories(), expected(factoryProfiles[0]));
      after = () => actor.select(b.session, "a");
      assert.equal(await factories(), null);
      assert.equal((await clients.get(b.userId).query(
        "SELECT current_setting('souqak.merchant_id',true) AS scope")).rows[0].scope, "");
    } finally {
      await Promise.all([...clients.values()].map(db => db.end()));
    }
  });
});
