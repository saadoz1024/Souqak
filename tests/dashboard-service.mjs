import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { createDashboardService } from "../lib/server/dashboard-service.ts";

async function checked(path, digest) {
  const sql = (await readFile(new URL(path, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  assert.equal(createHash("sha256").update(sql).digest("hex"), digest);
  return sql;
}

async function runDarwin(pg, work) {
  const bin = resolve("node_modules/@embedded-postgres/darwin-arm64/native/bin");
  const host = await mkdtemp(resolve("db-"));
  const socket = join(host, ".s.PGSQL.5432");
  const data = join(host, "data");
  try {
    assert.ok(Buffer.byteLength(socket) < 104);
    execFileSync(join(bin, "initdb"), ["-D", data, "-U", "fixture",
      "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8"],
    { env: { LC_ALL: "C" }, timeout: 30000 });
    await runDarwinServer(pg, bin, host, socket, data, work);
  } finally {
    await removeFixture(host, data);
  }
}

async function removeFixture(root, data) {
  await assert.rejects(access(join(data, "postmaster.pid")), { code: "ENOENT" });
  await rm(root, { recursive: true, maxRetries: 3 });
}

async function runDarwinServer(pg, bin, host, socket, data, work) {
  const child = spawn(join(bin, "postgres"), [
    "-D", data, "-c", "listen_addresses=", "-k", host, "-p", "5432",
    "-c", "unix_socket_permissions=0700",
  ], { env: { LC_ALL: "C" }, stdio: ["ignore", "ignore", "pipe"] });
  const exited = once(child, "exit");
  const connection = { host, port: 5432, database: "postgres", ssl: false };
  const admin = new pg.Client({ ...connection, user: "fixture",
    connectionTimeoutMillis: 3000, query_timeout: 5000 });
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
    await work(admin, connection);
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
      await assert.rejects(access(socket), { code: "ENOENT" });
      console.log("Verified server exit and socket removal");
    }
  }
}

async function runWindows(pg, work) {
  const bin = process.env.SOUQAK_PILOT_PG_BIN;
  assert.ok(bin && isAbsolute(bin), "Set SOUQAK_PILOT_PG_BIN to an absolute PostgreSQL 17.12 bin directory");
  const exe = name => join(bin, name + ".exe");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  assert.match(execFileSync(exe("postgres"), ["--version"], { env, encoding: "utf8", timeout: 5000 }),
    /PostgreSQL\) 17\.12\b/);
  await access(exe("pg_ctl"));
  const root = await mkdtemp(join(tmpdir(), "souqak-dashboard-service-"));
  const data = join(root, "data");
  const password = randomBytes(32).toString("hex");
  const passwordFile = join(root, "init-password");
  const host = "127.0.0.1";
  try {
    try {
      await writeFile(passwordFile, password + "\n", { mode: 0o600 });
      execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
        "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { env, timeout: 30000 });
    } finally {
      await rm(passwordFile, { force: true });
    }
    const reservation = createServer().listen(0, host);
    await once(reservation, "listening");
    const { port } = reservation.address();
    await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
    const child = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
      "-c", "unix_socket_directories=", "-c", "lc_messages=C"],
    { env, stdio: ["ignore", "ignore", "pipe"] });
    let ready = false;
    child.stderr.setEncoding("utf8");
    let tail = "";
    child.stderr.on("data", chunk => {
      tail += chunk;
      if (tail.includes("ready to accept connections")) ready = true;
      tail = tail.slice(-64);
    });
    const connection = { host, port, database: "postgres", password, ssl: false };
    const admin = new pg.Client({ ...connection, user: "fixture",
      connectionTimeoutMillis: 3000, query_timeout: 5000 });
    try {
      await once(child, "spawn");
      for (let i = 0; !ready && i < 400 && child.exitCode === null; i++) await delay(50);
      assert.ok(ready, "startup failed");
      await admin.connect();
      const { rows } = await admin.query(`
        SELECT current_setting('listen_addresses') AS listen, inet_server_addr() AS addr,
               inet_server_port() AS port, current_setting('data_directory') AS dir`);
      assert.equal(rows[0].listen, host);
      assert.equal(rows[0].addr, host);
      assert.equal(rows[0].port, port);
      assert.equal(resolve(rows[0].dir), data);
      await work(admin, connection);
    } finally {
      try {
        await admin.end();
      } finally {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          const exited = once(child, "exit");
          execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "-t", "15", "stop"],
            { env, timeout: 20000 });
          assert.deepEqual(await exited, [0, null]);
        }
      }
    }
  } finally {
    await removeFixture(root, data);
  }
  console.log("Verified Windows PostgreSQL shutdown and fixture removal");
}

const groups = {
  vendor: { orders: "new processing completed cancelled", products: "published", notifications: "read" },
  supplier: { quotes: "new processing", orders: "pending", products: "low", notifications: "read" },
  investor: { stores: "saved watching", opportunities: "new reviewed", notifications: "read" },
  factory: { requests: "new review ready completed", quotes: "ready", products: "low", notifications: "read" },
};
const asOf = "2026-12-13";
const ages = [0, 6, 7, 29, 30, 89, 90, -1];
const date = age => new Date(Date.parse(asOf) - age * 86400000).toISOString().slice(0, 10);
const file = name => readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");

async function seed(db, first, second) {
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
    INSERT INTO souqak.stores VALUES ('a',true),('b',true);`);
  await db.query("INSERT INTO souqak.identities VALUES ($1,'k2_a'),($2,'k2_b')", [first, second]);
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'a',true),($2,'b',true)", [first, second]);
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
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'a',true)", [second]);
  await db.query(`INSERT INTO dashboard.entitlements
    SELECT $1,merchant_id,area,tab FROM dashboard.entitlements WHERE merchant_id='a'`, [second]);
  await db.query(`
    GRANT USAGE ON SCHEMA dashboard TO k2_reader;
    GRANT EXECUTE ON FUNCTION dashboard.reader(text,text,text) TO k2_reader;
    GRANT SELECT ON dashboard.activity TO k2_reader`);
}

test("native J1/J2 homes, scope, revocation and rollback", async () => {
  const windows = process.platform === "win32";
  const deps = process.env.SOUQAK_DASHBOARD_PG_DEPS;
  if (windows) assert.ok(deps && isAbsolute(deps), "Set SOUQAK_DASHBOARD_PG_DEPS to a local directory with pg installed");
  const pg = windows ? createRequire(join(deps, "package.json"))("pg") : (await import("pg")).default;
  const run = windows ? runWindows : runDarwin;
  await run(pg, async (admin, connection) => {
    assert.equal((await admin.query("SHOW server_version_num")).rows[0].server_version_num, "170012");
    const clock = () => Date.parse(asOf + "T00:00:00Z");
    let code;
    const auth = createAuth(clock, (_, __, proof) => { code = proof; });
    function login() {
      const email = randomUUID() + "@example.invalid", secret = randomUUID();
      assert.ok(auth.register(email, secret).ok && auth.confirm(code).ok);
      const { session } = auth.signIn(email, secret);
      return { session, userId: auth.resolve(session).accountId };
    }
    const a = login(), b = login();
    await seed(admin, a.userId, b.userId);
    if (windows) {
      await admin.query(`ALTER ROLE k2_a PASSWORD '${connection.password}';
        ALTER ROLE k2_b PASSWORD '${connection.password}'`);
    }
    const grant = { permissions: ["vendor.catalog.read"], manage: true, owner: true };
    await admin.query(await file("2026-12-13-team-state"));
    const pool = new pg.Pool({ ...connection, user: "fixture", max: 1 });
    const clients = new Map();
    try {
      const team = createTeamRepository(pool, auth, "a", clock, () => true);
      const other = createTeamRepository(pool, auth, "b", clock, () => true);
      assert.ok(await team.initialize([a, b].map(({ userId }) => ({ userId, merchantId: "a", ...grant }))));
      assert.ok(await other.initialize([{ userId: b.userId, merchantId: "b", ...grant }]));
      const teams = new Map([["a", team], ["b", other]]);
      const readTeam = merchantId => teams.get(merchantId).read();
      let cached = await team.read();
      const secondary = await other.read();
      const actor = createActorResolver(auth, () => ({
        memberships: [...cached.memberships, ...secondary.memberships], products: [], orders: [], requests: [], files: [],
      }));
      const ga = actor.select(a.session, "a"), gb = actor.select(b.session, "b");
      let wrong = false, after = async () => {};
      const commands = [];
      for (const [id, user] of [[a.userId, "k2_a"], [b.userId, "k2_b"]]) {
        const db = new pg.Client({ ...connection, user });
        await db.connect();
        clients.set(id, db);
      }
      const read = createDashboardService(actor, async id => {
        const db = clients.get(wrong ? b.userId : id);
        return {
          async query(sql, values) {
            commands.push(sql);
            const result = await db.query(sql, values);
            if (sql.includes("WITH allowed")) {
              assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
              await after();
            }
            return result;
          },
          release(discard) { assert.equal(discard, false); },
        };
      }, readTeam, clock);
      for (const [person, gen, business] of [[a, ga, "a"], [b, gb, "b"]]) {
        for (const [area, tabs] of Object.entries(groups)) {
          for (const [period, days] of Object.entries({ "7d": 7, "30d": 30, "90d": 90, all: 91 })) {
            const home = await read(person.session, gen, { action: area + ".home.read", period });
            const expected = ages.filter(n => n >= 0 && n < days && (business === "a" || n === 0));
            assert.deepEqual(home.tabs.map(t => t.id), Object.keys(tabs));
            for (const tab of home.tabs) {
              assert.deepEqual(tab.items.map(i => i.id).sort(), tabs[tab.id].split(" ").flatMap(status =>
                expected.map(n => status + "-" + (ages.indexOf(n) + 1))).sort());
              assert.ok(tab.items.every(i => i.title.en === business));
            }
            assert.equal(home.kpis.length, 4);
            for (const card of home.kpis) {
              assert.notEqual(card.status, "cancelled");
              assert.equal(card.value, expected.length);
            }
            const length = period === "all" && business === "b" ? 1 : days;
            assert.deepEqual(home.series, Array.from({ length }, (_, i) => {
              const age = length - i - 1;
              return { date: date(age), value: expected.includes(age) ? Object.values(tabs)[0].split(" ").length : 0 };
            }));
          }
        }
      }
      const db = clients.get(a.userId);
      const clean = async () => assert.deepEqual((await db.query(
        "SELECT current_setting('souqak.merchant_id',true) AS scope, current_setting('transaction_read_only') AS ro"
      )).rows, [{ scope: "", ro: "off" }]);
      const factoryInput = { action: "factory.home.read", period: "7d" };
      const factoryBefore = await read(a.session, ga, factoryInput);
      const otherFactoryBefore = await read(b.session, gb, factoryInput);
      assert.ok(factoryBefore && otherFactoryBefore);
      try {
        after = async () => {
          const { rowCount } = await admin.query(
            "DELETE FROM dashboard.entitlements WHERE user_id=$1 AND merchant_id='a' AND area='factory' AND tab='requests'",
            [a.userId]);
          assert.equal(rowCount, 1);
        };
        assert.equal(await read(a.session, ga, factoryInput), null);
        await clean();
        after = async () => {};
        assert.equal(await read(a.session, ga, factoryInput), null);
        assert.equal(commands.at(-1), "ROLLBACK");
        await clean();
        assert.deepEqual(await read(b.session, gb, factoryInput), otherFactoryBefore);
      } finally {
        after = async () => {};
        await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'a','factory','requests') ON CONFLICT DO NOTHING",
          [a.userId]);
      }
      assert.deepEqual(await read(a.session, ga, factoryInput), factoryBefore);
      const input = { action: "vendor.home.read" };
      const home = () => read(a.session, ga, input);
      assert.equal(await read(a.session, gb, input), null);
      const switched = actor.select(b.session, "a");
      assert.equal(await read(b.session, gb, input), null);
      assert.equal((await read(b.session, switched, input)).tabs[0].items[0].title.en, "a");
      // Both logins can read A. The wrong session_user must still be denied.
      wrong = true;
      assert.equal(await home(), null);
      wrong = false;
      await clean();
      await admin.query("REVOKE SELECT ON dashboard.activity FROM k2_reader");
      await assert.rejects(home(), { message: "Dashboard unavailable" });
      assert.equal(commands.at(-1), "ROLLBACK");
      await clean();
      await admin.query("GRANT SELECT ON dashboard.activity TO k2_reader");
      assert.ok(await home());
      after = () => admin.query("DELETE FROM dashboard.entitlements WHERE user_id=$1 AND area='vendor' AND tab='orders'", [a.userId]);
      assert.equal(await home(), null);
      await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'a','vendor','orders')", [a.userId]);
      after = () => admin.query("UPDATE souqak.memberships SET active=false WHERE merchant_id='a'");
      assert.equal(await home(), null);
      await admin.query("UPDATE souqak.memberships SET active=true WHERE merchant_id='a'");
      // J2 deliberately keeps its earlier snapshot and all K2 grants stay in place.
      after = async () => assert.ok(await team.change(cached.revision, b.session, a.userId, { ...grant, owner: false }));
      assert.equal(await home(), null);
      assert.ok(actor.resolveSelection(a.session, ga));
      const count = commands.length;
      assert.equal(await home(), null);
      assert.equal(commands.length, count);
      cached = await team.read();
      assert.equal(await home(), null);
      const fresh = actor.select(a.session, "a");
      after = async () => {};
      assert.ok(await read(a.session, fresh, input));
      after = async () => assert.ok(await team.remove(cached.revision, b.session, a.userId));
      assert.equal(await read(a.session, fresh, input), null);
      assert.ok(actor.resolveSelection(a.session, fresh));
      assert.equal(await read(a.session, fresh, input), null);
      after = async () => {};
      assert.ok(await read(b.session, switched, input));
      after = () => auth.signOut(b.session);
      assert.equal(await read(b.session, switched, input), null);
      await clean();
    } finally {
      await Promise.all([pool.end(), ...Array.from(clients.values(), db => db.end())]);
    }
  });
});
