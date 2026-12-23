// A real backup and restore on PostgreSQL 17: a filled database is saved to files, the server is stopped,
// and a second server is built from those files alone. Disposable clusters, invented data.
// The steps are those of docs/operations/backup-restore.md.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/backup-restore-native.mjs
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { access, contents, database, startCluster, startPilot, steps, tables } from "./fixtures/disposable-cluster.mjs";
import { fill } from "./fixtures/drill-fill.mjs";

const login = "drill_app_login";
const vendor = { personId: "drill-vendor-owner", businessId: "drill-vendor" };
const supplier = { personId: "drill-supplier-owner", businessId: "drill-supplier" };
const own = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";

const lines = async (client, query) => (await client.query(query)).rows.map(row => row.line);

/** What access() of the fixtures does not read. */
const queries = {
  triggers: `SELECT concat_ws(' ', t.tgrelid::regclass, t.tgenabled, pg_get_triggerdef(t.oid)) AS line
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal AND ${own} ORDER BY 1`,
  constraints: `SELECT concat_ws(' ', n.nspname, c.conrelid::regclass, c.conname, c.convalidated,
      pg_get_constraintdef(c.oid, true)) AS line
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE ${own} ORDER BY 1`,
  indexes: `SELECT concat_ws(' ', i.indexrelid::regclass, i.indisvalid, pg_get_indexdef(i.indexrelid)) AS line
    FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE ${own} ORDER BY 1`,
  functions: `SELECT concat_ws(' ', p.oid::regprocedure, p.prosecdef, p.proconfig::text) AS line
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE ${own} ORDER BY 1`,
  extensions: `SELECT concat_ws(' ', extname, extversion, extnamespace::regnamespace) AS line
    FROM pg_extension ORDER BY 1`,
  types: `SELECT concat_ws(' ', t.oid::regtype, t.typowner::regrole, t.typacl::text) AS line
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE ${own} ORDER BY 1`,
  memberships: `SELECT concat_ws(' ', member::regrole, roleid::regrole, grantor::regrole, inherit_option,
      set_option, admin_option) AS line FROM pg_auth_members ORDER BY 1`,
  roleLimits: `SELECT concat_ws(' ', rolname, rolconnlimit, rolvaliduntil) AS line
    FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1`,
  settings: `SELECT concat_ws(' ', d.datname, s.setrole::regrole, s.setconfig::text) AS line
    FROM pg_db_role_setting s LEFT JOIN pg_database d ON d.oid = s.setdatabase ORDER BY 1`,
  database: `SELECT concat_ws(' ', pg_encoding_to_char(encoding), datcollate, datctype, datconnlimit) AS line
    FROM pg_database WHERE datname = current_database()`,
};

// PostgreSQL reads "no access list" as a fixed default, and pg_dump leaves out a list that says exactly
// that default. So these two forms of one right are made equal, and nothing else: for a table or schema
// the owner alone with every right, for a function the owner and everybody (PUBLIC) running it.
const asDefault = line => line
  .replace(/^((?:relation|schema) .*) (\w+)=(?:arwdDxtm|rwU|UC)\/\2$/, "$1")
  .replace(/^(function .* (\w+) [tf]) =X\/\2,\2=X\/\2 /, "$1 ");

/** Everything that a restored database must have in common with the one that was saved. */
async function picture(cluster, client) {
  const names = await lines(client, `SELECT c.oid::regclass::text AS line
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'S' AND ${own} ORDER BY 1`);
  const sequences = [];
  for (const name of names) {
    const { rows: [at] } = await client.query(`SELECT last_value, is_called FROM ${name}`);
    sequences.push(`${name} ${at.last_value} ${at.is_called}`);
  }
  const rows = await contents(client, await tables(client));
  const catalog = {};
  for (const [name, query] of Object.entries(queries)) catalog[name] = await lines(client, query);
  // pg_dump 17 writes a random key in its \restrict lines. A check read back from a dump groups the same
  // ANDs with other parentheses, so those are left out here; `constraints` above compares the grouping.
  const schema = cluster.run("pg_dump", ["--schema-only", "-d", database])
    .split("\n").filter(line => !/^\\(un)?restrict /.test(line))
    .map(line => line.includes(" CHECK (") ? line.replace(/[()]/g, "") : line).join("\n");
  const rights = (await access(client)).map(asDefault).sort();
  return { rows, sequences, access: rights, ...catalog, schema };
}

function same(copy, source) {
  assert.deepEqual([...copy.rows.keys()], [...source.rows.keys()], "tables");
  for (const [table, rows] of source.rows) assert.deepEqual(copy.rows.get(table), rows, "rows of " + table);
  for (const name of Object.keys(source).filter(name => name !== "rows"))
    assert.deepEqual(copy[name], source[name], name);
}

const sha256 = async file => createHash("sha256").update(await readFile(file)).digest("hex");

/** The app's own connection code over the limited login, as the server uses it. */
function app(t, client, password) {
  const db = createDatabase(new pg.Pool({ host: client.host, port: client.port, database, user: login,
    password, ssl: false, max: 2, connectionTimeoutMillis: 3_000 }));
  t.after(() => db.close());
  const call = async (who, sql, values) => (await db.query(who, sql, values)).rows;
  return {
    call,
    list: async who => (await call(who,
      "SELECT souqak.list_products(NULL, NULL, NULL, NULL, 1, 100) AS answer"))[0].answer,
    create: async (who, name) => (await call(who, "SELECT souqak.create_product($1, $2) AS answer",
      [randomUUID(), { nameAr: "منتج", nameEn: name, descriptionAr: "وصف", descriptionEn: "Invented",
        priceMinor: 1500, originalPriceMinor: 1500, currency: "SAR" }]))[0].answer,
    close: () => db.close(),
  };
}

test("a backup restores on a second server as the same database, and it works", { timeout: 600_000 },
  async t => {
    const folder = await mkdtemp(join(tmpdir(), "souqak-backup-"));
    t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
    const rolesFile = join(folder, "roles.sql"), dumpFile = join(folder, "database.dump");

    const source = await startPilot(t);
    await fill(source.admin, await steps());
    // A login as an administrator makes it for the app, settings on it, and one default privilege: the
    // migrations make none of these, and a recovery must not lose them.
    const oldPassword = randomBytes(32).toString("hex");
    await source.admin.query(`
      CREATE ROLE ${login} LOGIN PASSWORD '${oldPassword}' IN ROLE sq_app;
      GRANT CONNECT ON DATABASE ${database} TO ${login};
      ALTER ROLE ${login} SET lock_timeout = '3s';
      ALTER ROLE ${login} IN DATABASE ${database} SET statement_timeout = '5s';
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO sq_pilot_team_a;
      UPDATE souqak.memberships SET permissions = permissions || ARRAY['vendor.catalog.write']
        WHERE user_id = '${vendor.personId}';
      UPDATE souqak.memberships SET permissions = permissions || ARRAY['supplier.catalog.read']
        WHERE user_id = '${supplier.personId}'`);
    const before = app(t, source.admin, oldPassword);
    assert.equal((await before.create(vendor, "Saved before the backup")).outcome, "ok");

    const wanted = await picture(source, source.admin);
    // A comparison of two empty lists proves nothing.
    for (const name of ["sequences", "triggers", "constraints", "functions", "memberships", "settings"])
      assert.ok(wanted[name].length, "the source has " + name);
    for (const kind of ["column ", "policy ", "default "])
      assert.ok(wanted.access.some(line => line.startsWith(kind)), "the source has a line of " + kind);

    let started = performance.now();
    source.run("pg_dumpall", ["--roles-only", "--no-role-passwords", "-f", rolesFile]);
    source.run("pg_dump", ["--format=custom", "-f", dumpFile, "-d", database]);
    const dumpMs = performance.now() - started;
    const files = [rolesFile, dumpFile];
    const checksums = await Promise.all(files.map(sha256));

    const late = await before.create(vendor, "Written after the backup");
    assert.equal(late.outcome, "ok");
    await before.close();
    // From here on only the two files exist, as after the loss of a server.
    await source.stop();

    const copy = await startCluster(t);
    assert.deepEqual(await Promise.all(files.map(sha256)), checksums, "the files are the ones that were written");
    const rolesText = await readFile(rolesFile, "utf8");
    assert.doesNotMatch(rolesText, /PASSWORD/, "the roles file holds no password");
    // The one role that a new server already has.
    const existing = /^CREATE ROLE sq_pilot_admin;\r?\n/m;
    assert.match(rolesText, existing);
    await writeFile(rolesFile, rolesText.replace(existing, ""));

    started = performance.now();
    copy.run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", "postgres", "-f", rolesFile]);
    copy.run("pg_restore", ["--create", "--exit-on-error", "-d", "postgres", dumpFile]);
    const restoreMs = performance.now() - started;

    const admin = await copy.connect();
    const found = await picture(copy, admin);
    same(found, wanted);

    // Passwords are not in the files, so the login must get a new one.
    await assert.rejects(copy.connect(database, login, oldPassword), { code: "28P01" });
    const newPassword = randomBytes(32).toString("hex");
    await admin.query(`ALTER ROLE ${login} PASSWORD '${newPassword}'`);
    const after = app(t, admin, newPassword);

    for (const sql of ["SELECT * FROM auth_private.accounts", "SELECT * FROM money.events",
      "SELECT notes FROM souqak.orders"])
      await assert.rejects(after.call(supplier, sql), { code: "42501" }, sql);

    const mine = await after.list(vendor);
    assert.equal(mine.outcome, "ok");
    assert.equal(mine.items.length, 4, "three old products and the one saved before the backup");
    assert.ok(!mine.items.some(item => item.id === late.product.id), "the write after the backup is gone");

    const orders = "SELECT id FROM souqak.orders ORDER BY id";
    assert.deepEqual((await after.call(supplier, orders)).map(row => row.id), ["drill-order-1", "drill-order-2"]);
    assert.deepEqual(await after.call(vendor, orders), []);
    const intruder = { personId: supplier.personId, businessId: vendor.businessId };
    assert.deepEqual(await after.call({ ...vendor, businessId: supplier.businessId }, orders), []);
    assert.equal((await after.list(intruder)).outcome, "denied");
    assert.equal((await after.create(intruder, "Not allowed")).outcome, "denied");

    const fresh = await after.create(vendor, "Written on the copy");
    assert.equal(fresh.outcome, "ok");
    // The sequence goes on from the backup, so the number of the lost product is given out again.
    assert.equal(fresh.product.number, late.product.number);
    const { rows: history } = await admin.query("SELECT action FROM souqak.product_history WHERE product_id = $1",
      [fresh.product.id]);
    assert.equal(history.length, 1, "the trigger wrote the history of the new product");
    await assert.rejects(admin.query("UPDATE sourcing.versions SET notes = 'changed' WHERE sent_at IS NOT NULL"),
      "a sent quote stays as it was sent");

    const filled = [...wanted.rows.values()].map(rows => rows.length).filter(Boolean);
    t.diagnostic(`${wanted.rows.size} tables, ${filled.reduce((a, b) => a + b, 0)} rows in ${filled.length} of them, `
      + `${wanted.sequences.length} sequences, ${wanted.access.length} lines of access, `
      + `${wanted.triggers.length} triggers, ${wanted.constraints.length} constraints`);
    t.diagnostic(`dump ${(dumpMs / 1000).toFixed(1)} s, restore ${(restoreMs / 1000).toFixed(1)} s, `
      + `dump file ${(await stat(dumpFile)).size} bytes, roles file ${Buffer.byteLength(rolesText)} bytes`);
  });
