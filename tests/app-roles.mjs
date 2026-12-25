// db/pilot/app-roles.sql for the two roles that have no migration of their own yet: the worker (sq_worker) and
// payments (sq_payments). The file gives them a name and CONNECT, nothing else, and stops when one holds more.
// sq_app and the runner itself are in tests/pilot-upgrade-native.mjs, what migrations give in tests/old-logins.mjs.
// Embedded PostgreSQL. Run with: node --test tests/app-roles.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const read = name => readFileSync(new URL("../db/pilot/" + name, import.meta.url), "utf8").replaceAll("souqak_merchant_pilot", "postgres");
const pair = ["sq_worker", "sq_payments"];

test("the roles of the worker and of payments", async t => {
  // As in tools/test-db.mjs: PGlite starts in template1, where nobody can be given rights on the database.
  const first = new PGlite();
  const cluster = await first.dumpDataDir("none");
  await first.close();
  const db = new PGlite({ loadDataDir: cluster, database: "postgres" });
  t.after(() => db.close());
  const roles = read("app-roles.sql");
  await db.exec(read("roles.sql"));

  /** Everything PostgreSQL has on record for a role: what it is, belongs to, owns and may use. */
  const holds = async role => (await db.query(`
    SELECT 'is ' || key AS line FROM pg_roles r, jsonb_each_text(to_jsonb(r))
      WHERE rolname = $1::text AND value = 'true' AND key <> 'rolinherit'
    UNION ALL SELECT 'belongs to ' || roleid::regrole FROM pg_auth_members WHERE member = $1::text::regrole
    UNION ALL SELECT privilege_type || ' on database ' || datname FROM pg_database, aclexplode(datacl) WHERE grantee = $1::text::regrole
    UNION ALL SELECT 'named in ' || pg_describe_object(classid, objid, objsubid) FROM pg_shdepend
      WHERE refclassid = 'pg_authid'::regclass AND refobjid = $1::text::regrole
    ORDER BY 1`, [role])).rows.map(({ line }) => line);
  const onlyConnect = async when => {
    for (const role of pair) assert.deepEqual(await holds(role), ["CONNECT on database postgres", "named in database postgres"], `${role}, ${when}`);
  };

  await t.test("a new database: a name and CONNECT, nothing else", async () => {
    await db.exec(roles);
    await onlyConnect("new database");
  });

  await t.test("a database from before them gets the same, and another run changes nothing", async () => {
    await db.exec(`DROP OWNED BY ${pair}; DROP ROLE ${pair}`);
    await db.exec(roles);
    await onlyConnect("older database");
    // Their logins are made by hand and are no reason to stop.
    await db.exec("CREATE ROLE worker_login LOGIN IN ROLE sq_worker; CREATE ROLE payments_login LOGIN IN ROLE sq_payments");
    await db.exec(roles);
    await onlyConnect("second run");
  });

  await t.test("it stops when one of them is more than a group", async () => {
    for (const role of pair) for (const right of ["LOGIN", "SUPERUSER", "BYPASSRLS", "CREATEROLE", "CREATEDB", "REPLICATION"]) {
      await db.exec(`ALTER ROLE ${role} ${right}`);
      await assert.rejects(db.exec(roles), new RegExp(`Role ${role} exists with more rights`), `${role} ${right}`);
      await db.exec(`ALTER ROLE ${role} NO${right}`);
    }
  });

  await t.test("it stops when one of them belongs to a role, or the website to one of them", async () => {
    const others = ["sq_guest", "sq_member", "sq_shopper", "sq_publish", "sq_pilot_owner", "sq_accounts", "sq_app"];
    const wrong = [...pair.flatMap(role => others.map(other => [other, role])), ["sq_payments", "sq_worker"], ["sq_worker", "sq_payments"],
      ...pair.map(role => [role, "sq_app"])];
    for (const [given, to] of wrong) {
      // With the options that sq_app may have, so that only the membership itself is wrong.
      await db.exec(`GRANT ${given} TO ${to} WITH INHERIT TRUE, SET FALSE`);
      await assert.rejects(db.exec(roles), /belongs to more roles/, `${given} to ${to}`);
      await db.exec(`REVOKE ${given} FROM ${to}`);
    }
  });

  await t.test("with everything taken back it runs again", async () => {
    await db.exec(roles);
    await onlyConnect("at the end");
  });
});
