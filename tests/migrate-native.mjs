// tools/migrate.mjs and tools/make-staff.mjs on a real PostgreSQL, from an empty database, with an owner
// who is NOT a superuser, as on Supabase. Synthetic data only. It starts and removes its own server:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/migrate-native.mjs
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { normalizeEmail } from "../lib/server/auth.ts";
import { createDatabase } from "../lib/server/db.ts";
import { makeStaff } from "../tools/make-staff.mjs";
import { migrate } from "../tools/migrate.mjs";
import { startCluster } from "./fixtures/disposable-cluster.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const pins = JSON.parse(await readFile(join(repository, "db/pilot/migrations.json"), "utf8"));
const real = pins.filter(([, , kind]) => kind === undefined).map(([file]) => file);
const secret = () => randomBytes(24).toString("hex");
const run = promisify(execFile);

test("a database is built, upgraded and guarded by an owner who is no superuser", { timeout: 400_000 }, async t => {
  const cluster = await startCluster(t);
  const server = await cluster.connect("postgres");
  const passwords = { owner: secret(), app: secret(), worker: secret(), payments: secret(), outsider: secret() };
  // What a provider has before we come: an owner with CREATEROLE, roles of its own that get everything the
  // owner makes, by default, and a database that is open to everybody, which is no second Souqak.
  await server.query(`
    GRANT ALL ON DATABASE postgres TO PUBLIC;
    CREATE ROLE owner_login LOGIN CREATEROLE PASSWORD '${passwords.owner}';
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE outsider LOGIN PASSWORD '${passwords.outsider}' IN ROLE anon, authenticated`);

  async function provide(name) {
    await server.query(`CREATE DATABASE ${name} OWNER owner_login`);
    const admin = await cluster.connect(name);
    await admin.query(`GRANT USAGE ON SCHEMA public TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE owner_login GRANT ALL ON SCHEMAS TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE owner_login GRANT ALL ON TABLES TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE owner_login GRANT ALL ON SEQUENCES TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE owner_login GRANT ALL ON FUNCTIONS TO anon, authenticated`);
    return admin;
  }
  const settings = (database, end = "?sslmode=disable", host = "127.0.0.1") => {
    const address = (login, password) => `postgresql://${login}:${password}@${host}:${server.port}/${database}${end}`;
    return {
      SOUQAK_OWNER_DATABASE_URL: address("owner_login", passwords.owner),
      SOUQAK_DATABASE_URL: address("try_app", passwords.app),
      SOUQAK_WORKER_DATABASE_URL: address("try_worker", passwords.worker),
      SOUQAK_PAYMENTS_DATABASE_URL: address("try_payments", passwords.payments),
    };
  };
  const command = (tool, args, env) => run(process.execPath, [join(repository, "tools", tool), ...args],
    { env: { ...process.env, ...env }, timeout: 120_000 }).then(answer => ({ ...answer, code: 0 }), error => error);
  const as = async (login, database, work) => {
    const client = new pg.Client({ host: "127.0.0.1", port: server.port, database, user: login,
      password: passwords[login.replace(/^try_|_login$/, "")] });
    await client.connect();
    try { return await work(client); } finally { await client.end(); }
  };

  const name = "any_name";
  const admin = await provide(name);
  let env = settings(name);
  const roles = async () => (await server.query("SELECT rolname FROM pg_roles WHERE rolname ~ '^(sq|try)_' AND rolname <> 'sq_pilot_admin' ORDER BY 1"))
    .rows.map(row => row.rolname);
  const history = async client => (await client.query("SELECT filename FROM souqak_migrations.history ORDER BY position"))
    .rows.map(row => row.filename);

  await t.test("a dry run does everything and leaves nothing", async () => {
    const result = await migrate({ env, dryRun: true });
    assert.deepEqual(result.added, real);
    assert.deepEqual(await roles(), []);
    assert.deepEqual((await admin.query("SELECT nspname FROM pg_namespace WHERE nspname IN ('souqak','souqak_migrations')")).rows, []);
  });

  await t.test("an owner without superuser rights runs every migration, two runs at once do no harm", async () => {
    const both = await Promise.all([1, 2].map(() => command("migrate.mjs", [], env)));
    for (const { code, stdout, stderr } of both) {
      assert.equal(code, 0, stderr);
      for (const password of Object.values(passwords)) assert.ok(!(stdout + stderr).includes(password));
    }
    assert.deepEqual(both.map(({ stdout }) => Number(stdout.match(/(\d+) added/)[1])).sort((a, b) => a - b), [0, real.length]);
    assert.deepEqual(await history(admin), real);
    const { rows: [owner] } = await admin.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname='owner_login'");
    assert.deepEqual(owner, { rolsuper: false, rolbypassrls: false });
    // The invented stores belong to the local pilot only.
    assert.deepEqual((await admin.query("SELECT id FROM souqak.stores")).rows, []);
  });

  await t.test("the app signs in, and the other two logins reach no table", async () => {
    const open = (login, password) => createDatabase(new pg.Pool({ host: "127.0.0.1", port: server.port, database: name,
      user: login, password, max: 1 }));
    const app = open("try_app", passwords.app);
    try {
      assert.deepEqual((await app.query(null, "SELECT * FROM souqak.public_catalog")).rows, []);
      assert.deepEqual((await app.query(null, "SELECT session_user::text AS me")).rows, [{ me: "try_app" }]);
      await assert.rejects(app.query(null, "SELECT * FROM souqak.staff"), { code: "42501" });
    } finally {
      await app.close();
    }
    for (const [login, group] of [["try_worker", "sq_worker"], ["try_payments", "sq_payments"]]) {
      // The website's connection takes only its own kind of login.
      const wrong = open(login, passwords[login.replace("try_", "")]);
      await assert.rejects(wrong.query(null, "SELECT 1"), /not allowed/);
      await wrong.close();
      await as(login, name, async client => {
        const { rows: [me] } = await client.query(`SELECT pg_has_role('${group}','USAGE') AS mine,
          pg_has_role('sq_app','MEMBER') OR pg_has_role('sq_owner','MEMBER') AS more`);
        assert.deepEqual(me, { mine: true, more: false });
        await assert.rejects(client.query("SELECT * FROM souqak.stores"), { code: "42501" });
      });
    }
  });

  await t.test("the server's own roles, and PUBLIC through them, reach nothing of ours", async () => {
    // The defaults above do work: a table of the owner itself is open to anon.
    await as("owner_login", name, client => client.query("CREATE TABLE public.not_ours AS SELECT 1 AS one"));
    await as("outsider", name, async client => {
      await client.query("SET ROLE anon");
      assert.deepEqual((await client.query("SELECT * FROM public.not_ours")).rows, [{ one: 1 }]);
      const { rows: ours } = await client.query(`SELECT quote_ident(n.nspname) || '.' || quote_ident(c.relname) AS name
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r','p','v','m','S') AND pg_get_userbyid(n.nspowner) = 'sq_owner'`);
      assert.ok(ours.length > 60, `only ${ours.length} tables found`);
      for (const { name: table } of ours) await assert.rejects(client.query(`SELECT * FROM ${table} LIMIT 1`), { code: "42501" });
    });
    // Asked for each table by itself: a closed schema would otherwise hide an open table.
    const { rows } = await admin.query(`
      SELECT r.rolname AS role, c.oid::regclass::text AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN pg_roles r
      WHERE pg_get_userbyid(n.nspowner) = 'sq_owner' AND r.rolname IN ('anon','authenticated','outsider','sq_worker','sq_payments')
        AND CASE WHEN c.relkind IN ('r','p','v','m') THEN has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
              OR has_table_privilege(r.oid, c.oid, 'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
            WHEN c.relkind = 'S' THEN has_sequence_privilege(r.oid, c.oid, 'USAGE,SELECT,UPDATE') ELSE false END
      UNION ALL SELECT r.rolname, n.nspname || ' ' || given
      FROM pg_namespace n CROSS JOIN pg_roles r CROSS JOIN unnest('{USAGE,CREATE}'::text[]) AS given
      WHERE pg_get_userbyid(n.nspowner) = 'sq_owner' AND r.rolname IN ('anon','authenticated','outsider','sq_worker','sq_payments')
        AND has_schema_privilege(r.oid, n.oid, given) ORDER BY 1, 2`);
    // These two call functions there, so they must see the schema. Nobody else, and nobody may add to it.
    assert.deepEqual(rows, [{ role: "sq_payments", name: "souqak USAGE" }, { role: "sq_worker", name: "souqak USAGE" }]);
  });

  await t.test("a run refuses a table that somebody opened, and one that somebody else owns", async () => {
    for (const [open, close] of [
      ["GRANT SELECT ON souqak.orders TO PUBLIC", "REVOKE SELECT ON souqak.orders FROM PUBLIC"],
      ["GRANT SELECT (id) ON souqak.stores TO anon", "REVOKE SELECT (id) ON souqak.stores FROM anon"],
      ["GRANT USAGE ON SCHEMA souqak TO authenticated", "REVOKE USAGE ON SCHEMA souqak FROM authenticated"],
      ["CREATE TABLE souqak.stray ()", "DROP TABLE souqak.stray"],
    ]) {
      await admin.query(open);
      await assert.rejects(migrate({ env }), /Open to roles that are not ours/, open);
      await admin.query(close);
    }
    assert.deepEqual((await migrate({ env })).added, []);
  });

  await t.test("a run refuses a function that PUBLIC may call, also when nobody ever said so", async () => {
    const refund = "souqak.refund_part(text,text,bigint,text,text)";
    for (const [open, close, name] of [
      // What a migration leaves behind that forgets its REVOKE.
      ["SET ROLE sq_owner; CREATE FUNCTION souqak.stray() RETURNS integer LANGUAGE sql AS 'SELECT 1'; RESET ROLE",
        "DROP FUNCTION souqak.stray()", "souqak.stray()"],
      [`GRANT EXECUTE ON FUNCTION ${refund} TO PUBLIC`, `REVOKE EXECUTE ON FUNCTION ${refund} FROM PUBLIC`, refund],
    ]) {
      await admin.query(open);
      await assert.rejects(migrate({ env }), error => {
        assert.match(error.message, /^Open to roles that are not ours or to PUBLIC/);
        assert.ok(error.message.endsWith(": " + name), error.message);
        return true;
      }, open);
      await admin.query(close);
    }
    assert.deepEqual((await migrate({ env })).added, []);
  });

  await t.test("a second system on the same server is refused, and the first one keeps its logins", async () => {
    const second = await provide("second_one");
    // The same login names as the first system, with passwords of its own.
    const theirs = settings("second_one");
    for (const setting of ["SOUQAK_DATABASE_URL", "SOUQAK_WORKER_DATABASE_URL", "SOUQAK_PAYMENTS_DATABASE_URL"])
      theirs[setting] = theirs[setting].replace(/:[0-9a-f]{48}@/, `:${secret()}@`);
    await assert.rejects(migrate({ env: theirs }), /already holds Souqak in the database any_name/);
    assert.deepEqual((await second.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'souqak%'")).rows, []);
    await as("try_app", name, async () => {});
  });

  await t.test("a new password in the address becomes the login's password", async () => {
    passwords.app = secret();
    await assert.rejects(as("try_app", name, async () => {}), { code: "28P01" });
    env = settings(name);
    const result = await migrate({ env });
    assert.match(result.logins[0], /try_app .*set again/);
    await as("try_app", name, async () => {});
  });

  await t.test("a new connection of each login has our time limits, although it asks for none", async () => {
    // As behind a pooler that drops what the app asks for. What somebody changed, the next run puts back.
    await admin.query("ALTER ROLE try_app RESET ALL; ALTER ROLE try_worker SET jit = on");
    await migrate({ env });
    const found = {};
    for (const login of ["try_app", "try_worker", "try_payments"])
      found[login] = await as(login, name, async client => {
        const show = async option => Object.values((await client.query("SHOW " + option)).rows[0])[0];
        return [await show("statement_timeout"), await show("lock_timeout"),
          await show("idle_in_transaction_session_timeout"), await show("jit")];
      });
    assert.deepEqual(found, { try_app: ["5s", "3s", "10s", "off"],
      try_worker: ["15s", "3s", "0", "off"], try_payments: ["15s", "3s", "0", "off"] });
  });

  await t.test("a run says where each address leads, without its password", async () => {
    // With a pooler, projects share one host and only the login tells them apart. Nobody connects to it here.
    const elsewhere = { ...env, SOUQAK_DATABASE_URL: env.SOUQAK_DATABASE_URL
      .replace("try_app", "try_app.other-project").replace(/127\.0\.0\.1:\d+/, "pooler.example.invalid:6543") };
    const { code, stdout, stderr } = await command("migrate.mjs", ["--dry-run"], elsewhere);
    assert.equal(code, 0, stderr);
    for (const line of [`Database any_name, as owner_login at 127.0.0.1:${server.port}: `,
      "SOUQAK_DATABASE_URL names try_app.other-project at pooler.example.invalid:6543.\n",
      `SOUQAK_WORKER_DATABASE_URL names try_worker at 127.0.0.1:${server.port}.\n`,
      `SOUQAK_PAYMENTS_DATABASE_URL names try_payments at 127.0.0.1:${server.port}.\n`])
      assert.ok(stdout.includes(line), line + stdout);
    for (const password of Object.values(passwords)) assert.ok(!(stdout + stderr).includes(password));
  });

  await t.test("a run names every other login that still has rights of ours", async () => {
    assert.deepEqual((await migrate({ env })).others, []);
    await server.query(`
      CREATE ROLE team NOLOGIN IN ROLE sq_app; CREATE ROLE through_team LOGIN IN ROLE team;
      CREATE ROLE former_owner LOGIN; GRANT sq_owner TO former_owner WITH INHERIT FALSE, SET TRUE`);
    // The worker gets a login with another name. The old one keeps its password and its rights.
    const renamed = { ...env,
      SOUQAK_WORKER_DATABASE_URL: env.SOUQAK_WORKER_DATABASE_URL.replace("try_worker", "new_worker") };
    const { code, stdout, stderr } = await command("migrate.mjs", ["--dry-run"], renamed);
    await server.query("DROP ROLE through_team, team, former_owner");
    assert.equal(code, 0, stderr);
    assert.deepEqual([...stdout.matchAll(/^Another login also has our rights: (.*?\))/gm)].map(([, login]) => login),
      ["former_owner (sq_owner)", "through_team (sq_app)", "try_worker (sq_worker)"]);
  });

  await t.test("a login of somebody else is never taken over", async () => {
    const taken = settings(name);
    taken.SOUQAK_WORKER_DATABASE_URL = taken.SOUQAK_WORKER_DATABASE_URL.replace("try_worker", "outsider");
    await assert.rejects(migrate({ env: taken }), /SOUQAK_WORKER_DATABASE_URL exists already/);
    await as("outsider", name, async () => {});
    taken.SOUQAK_WORKER_DATABASE_URL = taken.SOUQAK_DATABASE_URL;
    await assert.rejects(migrate({ env: taken }), /a login of their own/);
  });

  await t.test("a changed history and a changed file are refused", async () => {
    for (const [change, back] of [
      ["UPDATE souqak_migrations.history SET sha256='x' || sha256 WHERE position=3", "UPDATE souqak_migrations.history SET sha256=substr(sha256,2) WHERE position=3"],
      ["UPDATE souqak_migrations.history SET position=1000 WHERE position=3", "UPDATE souqak_migrations.history SET position=3 WHERE position=1000"],
      ["INSERT INTO souqak_migrations.history VALUES (1000,'2099-01-01-newer.sql','x')", "DELETE FROM souqak_migrations.history WHERE position=1000"],
    ]) {
      await admin.query(change);
      await assert.rejects(migrate({ env }), /history of this database differs/, change);
      await admin.query(back);
    }
    const copy = await copyOf("changed", real.length);
    const file = join(copy, "migrations", real[5]);
    await writeFile(file, (await readFile(file, "utf8")).replace("BEGIN;", "-- one more line\nBEGIN;"));
    await assert.rejects(migrate({ env, folder: pathToFileURL(copy + "/") }), /its checksum differs/);
  });

  /** Our db folder as it was when the list had only `count` migrations. */
  async function copyOf(label, count) {
    const copy = join(cluster.root, label);
    await mkdir(join(copy, "migrations"), { recursive: true });
    await mkdir(join(copy, "pilot"));
    await cp(join(repository, "db/roles.sql"), join(copy, "roles.sql"));
    for (const file of real.slice(0, count)) await cp(join(repository, "db/migrations", file), join(copy, "migrations", file));
    await writeFile(join(copy, "pilot/migrations.json"),
      JSON.stringify(pins.filter(([file, , kind]) => kind === "fixture" || real.indexOf(file) < count)));
    return copy;
  }

  await t.test("an older database gets only what is new, all of it or nothing", async () => {
    const older = "older_one";
    const there = await provide(older);
    const count = real.length - 10;
    const folder = pathToFileURL(await copyOf("older", count) + "/");
    // Only this test puts more than one system on a server. The command itself has no such option.
    assert.equal((await migrate({ env: settings(older), folder, sharedServer: true })).added.length, count);
    // The last migration fails after the others that were waiting have run.
    const broken = await copyOf("broken", real.length);
    const last = join(broken, "migrations", real.at(-1));
    const sql = (await readFile(last, "utf8")).replaceAll("\r\n", "\n").replace(/\nCOMMIT;/, "\nSELECT 1/0;\nCOMMIT;");
    await writeFile(last, sql);
    const list = JSON.parse(await readFile(join(broken, "pilot/migrations.json"), "utf8"));
    list.at(-1)[1] = createHash("sha256").update(sql).digest("hex");
    await writeFile(join(broken, "pilot/migrations.json"), JSON.stringify(list));
    await assert.rejects(migrate({ env: settings(older), folder: pathToFileURL(broken + "/"), sharedServer: true }),
      new RegExp(real.at(-1).replaceAll(".", "\\.") + ": division by zero"));
    assert.equal((await history(there)).length, count);
    const { before, added } = await migrate({ env: settings(older), sharedServer: true });
    assert.deepEqual([before, added], [count, real.slice(count)]);
    assert.deepEqual(await history(there), real);
  });

  await t.test("tables without our history are left alone", async () => {
    const foreign = await provide("foreign_one");
    await foreign.query("CREATE SCHEMA souqak");
    await assert.rejects(migrate({ env: settings("foreign_one"), sharedServer: true }), /without the history of this runner/);
  });

  await t.test("wrong settings are refused before anything is sent, and never shown", async () => {
    const password = secret();
    const at = (host, end) => ({ SOUQAK_OWNER_DATABASE_URL: `postgresql://owner:${password}@${host}/souqak${end}` });
    const refused = async (wrong, message) => assert.rejects(migrate({ env: wrong }), error => {
      assert.match(error.message, message);
      assert.ok(!error.message.includes(password));
      return true;
    });
    await refused({}, /is not set/);
    for (const host of ["db.example.invalid", "10.0.0.5", "167772165"])
      for (const end of ["?sslmode=disable", "?sslmode=no-verify"]) await refused(at(host, end), /must encrypt and check/);
    for (const end of ["?host=elsewhere", "?ssl=0", "?sslmode=require&uselibpqcompat=true", "?options=-c%20x=y"])
      await refused(at("db.example.invalid", end), /only ssl parameters/);
    await refused({ ...env, SOUQAK_DATABASE_URL: env.SOUQAK_DATABASE_URL.replace(name, "another") }, /names another database/);
    await refused({ ...env, SOUQAK_DATABASE_URL: env.SOUQAK_DATABASE_URL.replace(passwords.app, "short") }, /at least 16/);
    await refused({ SOUQAK_OWNER_DATABASE_URL: env.SOUQAK_DATABASE_URL }, /must own the database/);
    // Without a word about encryption it is demanded, also on this computer.
    await refused(settings(name, ""), /does not support SSL/);
  });

  await t.test("staff rights: only a confirmed account, only from the owner, one line each", async () => {
    const now = Date.now();
    const email = "First.Person@example.invalid";
    const hash = text => createHash("sha256").update(text).digest("hex");
    const register = async (address, code) => {
      const id = randomUUID();
      await admin.query("SELECT auth_private.claim($1,$2,$3,$4,32768,8,1,$5,$6,$7)",
        [hash(normalizeEmail(address)), id, randomBytes(16), randomBytes(64), hash(code), now + 3_600_000, now]);
      return id;
    };
    const lines = async () => (await admin.query("SELECT about_id, actor, action, note FROM service_private.history WHERE about='staff' ORDER BY id")).rows;
    const names = (await admin.query("SELECT name FROM souqak.permissions WHERE kind='staff' ORDER BY name")).rows.map(row => row.name);
    const id = await register(email, "one");

    await assert.rejects(makeStaff(email, "all", env), /no confirmed account/);
    assert.equal((await admin.query("SELECT auth_private.confirm($1,$2) AS done", [hash("one"), now])).rows[0].done, true);
    await assert.rejects(makeStaff(email, ["vendor.catalog.read"], env), /Not a staff right/);
    for (const login of ["SOUQAK_DATABASE_URL", "SOUQAK_WORKER_DATABASE_URL"])
      await assert.rejects(makeStaff(email, "all", { SOUQAK_OWNER_DATABASE_URL: env[login] }), /Only the owner/);
    assert.deepEqual(await lines(), []);

    assert.deepEqual((await makeStaff(id, ["staff.application.read"], env)).given, ["staff.application.read"]);
    const { code, stdout, stderr } = await command("make-staff.mjs", [` ${email} `, "--all"], env);
    assert.equal(code, 0, stderr);
    assert.match(stdout, new RegExp(`now holds ${names.length}`));
    assert.ok(!stdout.toLowerCase().includes("first.person"));
    const all = await lines();
    assert.deepEqual(all.map(line => line.note).sort(), names);
    assert.ok(all.every(line => line.about_id === id && line.actor === "owner_login" && line.action === "give"));
    // Nothing new, so nothing is written.
    assert.deepEqual((await makeStaff(email, "all", env)).given, []);
    assert.equal((await lines()).length, names.length);

    const app = createDatabase(new pg.Pool({ host: "127.0.0.1", port: server.port, database: name, user: "try_app", password: passwords.app, max: 1 }));
    try {
      const { rows: [row] } = await app.query({ personId: id }, "SELECT service_private.list_staff() AS answer");
      assert.equal(row.answer.outcome, "ok");
      assert.deepEqual(row.answer.people.map(person => person.personId), [id]);
    } finally {
      await app.close();
    }
    // Old rights of a person who was switched off stay away.
    await admin.query("UPDATE souqak.staff SET active=false WHERE user_id=$1", [id]);
    await makeStaff(id, ["staff.listing.review"], env);
    assert.deepEqual((await admin.query("SELECT active, permissions FROM souqak.staff")).rows,
      [{ active: true, permissions: ["staff.listing.review"] }]);
    assert.equal((await command("make-staff.mjs", [email], env)).code, 1);
  });

  await t.test("an encrypted connection works only with the right certificate", async () => {
    const openssl = ["openssl", "C:/Program Files/Git/usr/bin/openssl.exe"].find(file => {
      try { execFileSync(file, ["version"], { stdio: "ignore" }); return true; } catch { return false; }
    });
    assert.ok(openssl, "openssl is needed to make a certificate for this test");
    const make = label => {
      const [key, cert] = ["key", "crt"].map(end => join(cluster.root, `${label}.${end}`).replaceAll("\\", "/"));
      execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
        "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert],
      { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
      return { key, cert };
    };
    const [right, wrong] = [make("right"), make("wrong")];
    assert.ok(existsSync(right.cert));
    await server.query(`ALTER SYSTEM SET ssl_cert_file = '${right.cert}'`);
    await server.query(`ALTER SYSTEM SET ssl_key_file = '${right.key}'`);
    await server.query("ALTER SYSTEM SET ssl = on");
    await server.query("SELECT pg_reload_conf()");
    for (let attempt = 0; (await server.query("SHOW ssl")).rows[0].ssl !== "on" && attempt < 50; attempt++)
      await new Promise(done => setTimeout(done, 100));
    const over = cert => settings(name, "?sslmode=verify-full&sslrootcert=" + encodeURIComponent(cert), "localhost");
    assert.deepEqual((await migrate({ env: over(right.cert), sharedServer: true })).added, []);
    await assert.rejects(migrate({ env: over(wrong.cert) }), /certificate/);
    await assert.rejects(migrate({ env: settings(name, "", "localhost") }), /certificate/);
    await rm(right.key);
  });
});
