import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { readDashboard } from "../lib/server/dashboard-repository.ts";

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

const groups = {
  vendor: { orders: "new processing completed", products: "published", notifications: "read" },
  supplier: { quotes: "new processing", orders: "pending", products: "low", notifications: "read" },
  investor: { stores: "saved watching", opportunities: "new reviewed", notifications: "read" },
  factory: { requests: "new review ready completed", quotes: "ready", products: "low", notifications: "read" },
};
const asOf = "2026-12-13";
const ages = [0, 6, 7, 29, 30, 89, 90, -1];
const date = age => new Date(Date.parse(asOf) - age * 86400000).toISOString().slice(0, 10);
const file = name => readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");

async function seed(db) {
  await db.query(await checked("./e6/bootstrap.sql",
    "27cf1b4edb85de825acb71a035b15791f800ad5c5773c4d5bc365232b1352da8"));
  await db.query(await checked("../db/migrations/2026-12-12-merchant-boundaries.sql",
    "58a38fd288deddf222e0de2f596a0124ee7b6531efe117827a6f347a95fdef42"));
  await db.query(await file("2026-12-13-product-revision"));
  await db.query(await file("2026-12-13-dashboard-activity"));
  await db.query(`RESET ROLE;
    CREATE ROLE k2_reader NOLOGIN;
    CREATE ROLE k2_a LOGIN IN ROLE k2_reader, sq_member;
    CREATE ROLE k2_b LOGIN IN ROLE k2_reader, sq_member;
    INSERT INTO souqak.stores VALUES ('a',true),('b',true);
    INSERT INTO souqak.identities VALUES ('alice','k2_a'),('bob','k2_b');
    INSERT INTO souqak.memberships VALUES ('alice','a',true),('bob','b',true);`);
  for (const [area, tabs] of Object.entries(groups)) {
    for (const tab of ["home", ...Object.keys(tabs)]) {
      await db.query(`INSERT INTO dashboard.entitlements
        SELECT user_id,merchant_id,$1,$2 FROM souqak.memberships`, [area, tab]);
      if (tab === "home") continue;
      for (const status of tabs[tab].split(" ")) {
        await db.query(`INSERT INTO dashboard.activity
          SELECT merchant_id,$1,$2,$3::text || '-' || n,$3,d, 'عنوان',merchant_id,
            'تفاصيل','detail',0,9007199254740991,n <> 9
          FROM souqak.memberships CROSS JOIN unnest($4::date[]) WITH ORDINALITY t(d,n)
          WHERE merchant_id = 'a' OR n = 1`, [area, tab, status, [...ages.map(date), asOf]]);
      }
    }
  }
  await db.query("SET SESSION AUTHORIZATION k2_a");
  await assert.rejects(db.query("SELECT * FROM dashboard.activity"), { code: "42501" });
  await db.query(`RESET SESSION AUTHORIZATION;
    GRANT USAGE ON SCHEMA dashboard TO k2_reader;
    GRANT EXECUTE ON FUNCTION dashboard.reader(text,text,text) TO k2_reader;
    GRANT SELECT ON dashboard.activity TO k2_reader`);
  await db.query("SET SESSION AUTHORIZATION e6_guest");
  await assert.rejects(db.query("SELECT * FROM dashboard.activity"), { code: "42501" });
  await db.query("RESET SESSION AUTHORIZATION");
  for (const value of ["-1", "9007199254740992"])
    await assert.rejects(db.query("UPDATE dashboard.activity SET amount_halalas=$1", [value]), { code: "23514" });
}

async function connect(host, merchantId) {
  const db = new pg.Client({ host, port: 5432, user: "k2_" + merchantId, database: "postgres", ssl: false });
  await db.connect();
  return db;
}

async function read(db, merchantId, area, period, accountId = merchantId === "a" ? "alice" : "bob") {
  await db.query("BEGIN READ ONLY");
  try {
    await db.query("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
    return await readDashboard({ accountId, merchantId, asOf, query: db.query.bind(db) },
      { action: area + ".home.read", period });
  } finally {
    await db.query("ROLLBACK");
  }
}

async function matrix(db) {
  let total = 0;
  for (const [area, tabs] of Object.entries(groups)) {
    for (const [period, days] of Object.entries({ "7d": 7, "30d": 30, "90d": 90, all: 91 })) {
      const home = await read(db, "a", area, period);
      assert.deepEqual(home.tabs.map(t => t.id), Object.keys(tabs));
      const expected = ages.filter(n => n >= 0 && n < days);
      for (const tab of home.tabs) {
        const statuses = tabs[tab.id].split(" ");
        assert.deepEqual(tab.items.map(i => i.id).sort(),
          statuses.flatMap(s => expected.map(n => s + "-" + (ages.indexOf(n) + 1))).sort());
        for (const item of tab.items) {
          assert.deepEqual(item.title, { ar: "عنوان", en: "a" });
          assert.deepEqual(item.detail, { ar: "تفاصيل", en: "detail" });
          assert.equal(item.amountHalalas, Number.MAX_SAFE_INTEGER);
          assert.equal(item.quantity, 0);
        }
      }
      assert.deepEqual(home.series, Array.from({ length: days }, (_, i) => ({
        date: date(days - 1 - i), value: expected.includes(days - 1 - i)
          ? Object.values(tabs)[0].split(" ").length : 0,
      })));
      const ids = Object.entries(tabs).filter(([tab]) => tab !== "notifications" &&
        (area !== "factory" || tab === "requests")).flatMap(([tab, list]) => list.split(" ").map(s => tab + "-" + s));
      assert.deepEqual(home.kpis.map(k => k.id).sort(), ids.sort());
      for (const card of home.kpis) {
        assert.equal(card.value, expected.length);
        assert.equal(card.value, home.tabs.find(t => t.id === card.tab).items.filter(i => i.status === card.status).length);
        total++;
      }
    }
  }
  assert.equal(total, 64);
}

test("native scoped homes, restart and live revocation", async t => {
  const bin = resolve(process.env.SOUQAK_PG_BIN ?? "node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  t.after(() => rm(host, { recursive: true, force: true, maxRetries: 3 }));
  assert.ok(Buffer.byteLength(join(host, ".s.PGSQL.5432")) < 104);
  execFileSync(join(bin, "initdb"), ["-D", join(host, "data"), "-U", "fixture",
    "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
  let before;
  await runServer(bin, host, async admin => {
    console.log((await admin.query("SHOW server_version")).rows[0]);
    await seed(admin);
    const a = await connect(host, "a");
    try {
      await matrix(a);
      before = await read(a, "a", "vendor", "all");
    } finally { await a.end(); }
  });
  await runServer(bin, host, async admin => {
    const a = await connect(host, "a");
    const b = await connect(host, "b");
    try {
      const home = () => read(a, "a", "vendor", "all");
      assert.deepEqual(await home(), before);
      assert.equal(await read(a, "b", "vendor", "all"), null);
      assert.equal(await read(a, "a", "vendor", "all", "bob"), null);
      const other = await read(b, "b", "vendor", "all");
      assert.equal(other.kpis[0].value, 1);
      assert.equal(other.tabs[0].items[0].title.en, "b");
      await a.query("SELECT set_config('souqak.merchant_id','a',false)");
      assert.deepEqual((await a.query("SELECT DISTINCT merchant_id FROM dashboard.activity")).rows, [{ merchant_id: "a" }]);
      await assert.rejects(a.query("DELETE FROM dashboard.activity"), { code: "42501" });
      await admin.query("UPDATE dashboard.activity SET active=false WHERE merchant_id='a' AND id='new-1'");
      assert.equal((await home()).kpis[0].value, before.kpis[0].value - 1);
      await admin.query("UPDATE souqak.stores SET active=false WHERE id='a'");
      assert.equal(await home(), null);
      await admin.query("UPDATE souqak.stores SET active=true WHERE id='a'");
      await admin.query("UPDATE dashboard.activity SET amount_halalas=NULL, quantity=NULL WHERE merchant_id='a'");
      const item = (await home()).tabs[0].items[0];
      assert.ok(!Object.hasOwn(item, "amountHalalas") && !Object.hasOwn(item, "quantity"));
      await admin.query("UPDATE souqak.memberships SET active=false WHERE user_id='alice'");
      assert.equal(await home(), null);
      await admin.query("UPDATE souqak.memberships SET active=true WHERE user_id='alice'");
      for (const tab of ["notifications", "home"]) {
        await admin.query("DELETE FROM dashboard.entitlements WHERE user_id='alice' AND area='vendor' AND tab=$1", [tab]);
        assert.equal(await home(), null);
        assert.equal((await a.query("SELECT * FROM dashboard.activity WHERE area='vendor' AND (tab=$1 OR $1='home')", [tab])).rowCount, 0);
        await admin.query("INSERT INTO dashboard.entitlements VALUES ('alice','a','vendor',$1)", [tab]);
      }
      await admin.query("REVOKE SELECT ON dashboard.activity FROM k2_reader");
      await assert.rejects(home(), { message: "Dashboard unavailable" });
    } finally { await Promise.all([a.end(), b.end()]); }
  });
});
