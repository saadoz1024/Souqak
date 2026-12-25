// lib/server/worker-db.ts and the rights of sq_worker and sq_payments, on a real PostgreSQL that
// tools/migrate.mjs built. Synthetic data only. It starts and removes its own server:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/worker-db-native.mjs
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { appDatabase, createDatabase, isCommitUnknown } from "../lib/server/db.ts";
import { createServerDatabase, paymentsDatabase, workerDatabase } from "../lib/server/worker-db.ts";
import { migrate } from "../tools/migrate.mjs";
import { startCluster } from "./fixtures/disposable-cluster.mjs";

const secret = () => randomBytes(24).toString("hex");

test("the worker and the payments connection", { timeout: 240_000 }, async t => {
  const cluster = await startCluster(t);
  const server = await cluster.connect("postgres");
  const password = secret();
  await server.query(`CREATE ROLE owner_login LOGIN CREATEROLE PASSWORD '${password}'`);
  await server.query("CREATE DATABASE any_name OWNER owner_login");
  const address = login => `postgresql://${login}:${password}@127.0.0.1:${server.port}/any_name?sslmode=disable`;
  const env = {
    SOUQAK_OWNER_DATABASE_URL: address("owner_login"), SOUQAK_DATABASE_URL: address("try_app"),
    SOUQAK_WORKER_DATABASE_URL: address("try_worker"), SOUQAK_PAYMENTS_DATABASE_URL: address("try_payments"),
  };
  await migrate({ env });
  // Again, as at every start: db/roles.sql then runs on a finished database, and what it grants there counts too.
  assert.deepEqual((await migrate({ env })).added, []);
  const admin = await cluster.connect("any_name");
  await admin.query(`
    CREATE ROLE both_login LOGIN PASSWORD '${password}' IN ROLE sq_worker, sq_payments;
    CREATE ROLE app_and_payments LOGIN PASSWORD '${password}' IN ROLE sq_app, sq_payments;
    CREATE ROLE strong_payments LOGIN BYPASSRLS PASSWORD '${password}' IN ROLE sq_payments;
    CREATE ROLE super_payments LOGIN SUPERUSER PASSWORD '${password}' IN ROLE sq_payments`);
  const logged = t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  const pool = login => new pg.Pool({ connectionString: address(login), max: 2 });
  async function using(database, work) {
    try { return await work(database); } finally { await database.close(); }
  }
  const settings = ["SOUQAK_DATABASE_URL", "SOUQAK_WORKER_DATABASE_URL", "SOUQAK_PAYMENTS_DATABASE_URL"];
  const before = settings.map(name => process.env[name]);
  t.after(() => settings.forEach((name, i) => {
    if (before[i] === undefined) delete process.env[name]; else process.env[name] = before[i];
  }));

  // Everything of ours that a role may call, through its own grants, its groups or PUBLIC.
  const callable = async role => (await admin.query(`
    SELECT p.oid::regprocedure::text AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE pg_get_userbyid(n.nspowner) = 'sq_owner' AND has_schema_privilege($1, n.oid, 'USAGE')
      AND has_function_privilege($1, p.oid, 'EXECUTE') ORDER BY 1`, [role])).rows.map(row => row.name);

  /** Calls each function for real, with empty arguments: the server looks at the right before it runs one. */
  async function refused(ask, names) {
    const { rows } = await admin.query(`SELECT format('SELECT %s(%s)', p.oid::regproc, (
        SELECT string_agg('NULL::' || format_type(type, NULL), ',' ORDER BY place)
        FROM unnest(p.proargtypes) WITH ORDINALITY AS given(type, place))) AS call
      FROM pg_proc p WHERE p.oid::regprocedure::text = ANY($1)`, [names]);
    assert.equal(rows.length, names.length);
    for (const { call } of rows) await assert.rejects(ask(call), { code: "42501" }, call);
  }

  await t.test("nothing that says paid or refunded is open to the website or the worker", async () => {
    // What a payments migration does: a function for sq_payments alone. So there is always one to check.
    await admin.query(`SET ROLE sq_owner;
      CREATE FUNCTION souqak.settle_probe() RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
        AS $$ SELECT 'settled' $$;
      REVOKE ALL ON FUNCTION souqak.settle_probe() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION souqak.settle_probe() TO sq_payments; RESET ROLE`);
    const settles = await callable("sq_payments");
    assert.ok(settles.includes("souqak.settle_probe()"));
    // Until the payments migration brings settle_payment, the demo's pretended payment is the shopper's own call.
    const pretended = settles.some(name => name.startsWith("souqak.settle_payment(")) ? []
      : ["souqak.settle_simulated_payment(text,text)"];
    for (const [role, expected] of [["sq_app", pretended], ["try_app", pretended], ["sq_worker", []], ["try_worker", []]]) {
      const open = await callable(role);
      assert.ok(open.length, role);
      assert.deepEqual(open.filter(name => settles.includes(name) || /^souqak\.(settle|refund)_/.test(name)), expected, role);
    }
    // refund_part writes a refund into our own ledger. Only our own functions call it.
    const refund = "souqak.refund_part(text,text,bigint,text,text)";
    await using(createDatabase(pool("try_app")), async app => {
      const ask = sql => app.query(null, sql);
      await refused(ask, [...settles, refund, "souqak.next_file_scans(integer)", "souqak.set_scan_result(uuid,text)"]);
      await assert.rejects(ask("SET ROLE sq_payments"), { code: "42501" });
    });
    await using(createServerDatabase(pool("try_worker"), "sq_worker"), worker =>
      refused(worker.query, [...settles, refund]));
    await using(createServerDatabase(pool("try_payments"), "sq_payments"), async payments => {
      assert.deepEqual((await payments.query("SELECT souqak.settle_probe() AS answer")).rows, [{ answer: "settled" }]);
      await refused(payments.query, [refund]);
    });
    await admin.query("DROP FUNCTION souqak.settle_probe()");
  });

  await t.test("both logins see functions only, never a table", async () => {
    // Whoever gives the worker one more function adds it here, on purpose.
    assert.deepEqual(await callable("try_worker"), ["souqak.claim_outbox(text[],integer)",
      "souqak.expire_unpaid_orders(integer)", "souqak.file_cleaned(uuid)", "souqak.mark_outbox_failed(bigint,uuid,text)",
      "souqak.mark_outbox_sent(bigint,uuid)", "souqak.next_file_cleaning(integer)", "souqak.next_file_scans(integer)", "souqak.set_scan_result(uuid,text)"]);
    const { rows } = await admin.query(`SELECT r.rolname, c.oid::regclass::text AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace CROSS JOIN pg_roles r
      WHERE pg_get_userbyid(n.nspowner) = 'sq_owner' AND r.rolname IN ('try_worker', 'try_payments')
        AND CASE WHEN c.relkind IN ('r','p','v','m') THEN has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
              OR has_table_privilege(r.oid, c.oid, 'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
            WHEN c.relkind = 'S' THEN has_sequence_privilege(r.oid, c.oid, 'USAGE,SELECT,UPDATE') ELSE false END`);
    assert.deepEqual(rows, []);
    const { rows: schemas } = await admin.query(`SELECT r.rolname, n.nspname FROM pg_namespace n CROSS JOIN pg_roles r
      WHERE pg_get_userbyid(n.nspowner) = 'sq_owner' AND r.rolname IN ('sq_worker', 'sq_payments')
        AND has_schema_privilege(r.oid, n.oid, 'USAGE,CREATE') ORDER BY 1`);
    assert.deepEqual(schemas, [{ rolname: "sq_payments", nspname: "souqak" }, { rolname: "sq_worker", nspname: "souqak" }]);
  });

  await t.test("a setting that is missing or wrong", async () => {
    for (const name of settings) delete process.env[name];
    assert.equal(await workerDatabase(), null);
    assert.equal(await paymentsDatabase(), null);
    for (const wrong of ["not an address " + password, address("try_worker") + "&options=-c%20role%3Dsq_owner"]) {
      process.env.SOUQAK_WORKER_DATABASE_URL = wrong;
      await assert.rejects(workerDatabase(), error => {
        assert.match(error.message, /^SOUQAK_WORKER_DATABASE_URL must be/);
        return !error.message.includes(password);
      });
    }
    // The next call reads the corrected setting. One pool for all callers.
    process.env.SOUQAK_WORKER_DATABASE_URL = address("try_worker");
    process.env.SOUQAK_PAYMENTS_DATABASE_URL = address("try_payments");
    assert.equal(await workerDatabase(), await workerDatabase());
    assert.notEqual(await workerDatabase(), await paymentsDatabase());
  });

  await t.test("each connection works with its own login and with no other", async () => {
    const me = "SELECT session_user::text AS me";
    const [worker, payments] = [await workerDatabase(), await paymentsDatabase()];
    assert.deepEqual((await worker.query(me)).rows, [{ me: "try_worker" }]);
    assert.deepEqual((await payments.query(me)).rows, [{ me: "try_payments" }]);
    // Each of the worker's five jobs, with nothing to do yet. tests/worker-roles.mjs gives them work.
    for (const [call, answer] of [["expire_unpaid_orders(20)", 0], ["next_file_scans(10)", []],
      ["next_file_cleaning(10)", []], ["set_scan_result(gen_random_uuid(),'clean')", false],
      ["file_cleaned(gen_random_uuid())", null]])
      assert.deepEqual((await worker.query(`SELECT souqak.${call} AS answer`)).rows, [{ answer }], call);
    await assert.rejects(payments.query("SELECT souqak.next_file_scans(10)"), { code: "42501" });
    for (const [group, logins] of [
      ["sq_worker", ["try_payments", "try_app", "owner_login", "both_login"]],
      ["sq_payments", ["try_worker", "try_app", "owner_login", "both_login", "app_and_payments", "strong_payments", "super_payments"]],
    ]) for (const login of logins)
      await using(createServerDatabase(pool(login), group), database =>
        assert.rejects(database.query(me), /^Error: Database login is not allowed$/, `${login} as ${group}`));
    for (const login of ["try_worker", "try_payments"])
      await using(createDatabase(pool(login)), app => assert.rejects(app.query(null, me), /not allowed/, login));
  });

  await t.test("each login has by itself what our own connections ask for, because a pooler drops that", async () => {
    process.env.SOUQAK_DATABASE_URL = address("try_app");
    const ask = `SELECT name, setting FROM pg_settings
      WHERE name IN ('statement_timeout','lock_timeout','idle_in_transaction_session_timeout','jit') ORDER BY name`;
    const [worker, payments] = [await workerDatabase(), await paymentsDatabase()];
    await using(await appDatabase(), async app => {
      for (const [login, answer] of [["try_app", await app.query(null, ask)], ["try_worker", await worker.query(ask)],
        ["try_payments", await payments.query(ask)]]) {
        const plain = new pg.Client({ connectionString: address(login) });
        await plain.connect();
        assert.deepEqual((await plain.query(ask)).rows, answer.rows, login);
        await plain.end();
      }
    });
  });

  await t.test("one saved statement at a time, and errors that tell what happened", async () => {
    await admin.query("CREATE TABLE public.tried (word text); GRANT SELECT, INSERT ON public.tried TO sq_worker");
    const words = async () => (await admin.query("SELECT word FROM public.tried ORDER BY 1")).rows.map(row => row.word);
    const worker = await workerDatabase();
    const add = "INSERT INTO public.tried VALUES ($1)";
    assert.equal((await worker.query(add, ["one"])).rowCount, 1);
    assert.deepEqual(await words(), ["one"]);
    await assert.rejects(worker.query("BEGIN"), /Transaction control/);
    await assert.rejects(worker.query("SELECT 1; SELECT 2"), { code: "42601" });
    await worker.query(add, ["two"]);
    assert.deepEqual(await words(), ["one", "two"], "nothing hangs in the refused BEGIN");

    // The server's own refusal is a clear no, and the same connection goes on.
    const alone = new pg.Pool({ connectionString: address("try_worker"), max: 1 });
    await using(createServerDatabase(alone, "sq_worker"), async single => {
      const pid = async () => (await single.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const first = await pid();
      await assert.rejects(single.query("SELECT 1/0"), error => error.code === "22012" && !isCommitUnknown(error));
      assert.equal(await pid(), first);
      // A connection that dies under a statement says nothing about it. The next call gets a new one.
      const cut = assert.rejects(single.query("SELECT pg_sleep(20)"), error => isCommitUnknown(error));
      let killed = 0;
      for (let attempt = 0; !killed && attempt < 100; attempt++) {
        killed = (await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
          WHERE pid = $1 AND state = 'active' AND query LIKE '%pg_sleep(20)%'`, [first])).rowCount;
        await new Promise(done => setTimeout(done, 20));
      }
      assert.equal(killed, 1);
      await cut;
      assert.notEqual(await pid(), first);
    });

    // Two at once are two connections, neither waits for the other.
    const pids = await Promise.all([1, 2].map(() => worker.query("SELECT pg_backend_pid() AS pid, pg_sleep(0.3)")));
    assert.notEqual(pids[0].rows[0].pid, pids[1].rows[0].pid);
  });

  await t.test("a connection that cannot open says only why, never where or who", async () => {
    const wrong = secret();
    logged.mock.resetCalls();
    // The driver throws the second one at once, with the name of the file.
    for (const connectionString of [address("try_worker").replace(password, wrong),
      address("try_worker") + "&sslrootcert=no-such-folder/root.crt"])
      await using(createServerDatabase(new pg.Pool({ connectionString, max: 1 }), "sq_worker"), database =>
        assert.rejects(database.query("SELECT 1"), /^Error: Database unavailable$/));
    const said = JSON.stringify(logged.mock.calls.map(call => call.arguments));
    for (const code of ["28P01", "ENOENT"]) assert.ok(said.includes(code), code);
    for (const hidden of [wrong, password, "try_worker", "no-such-folder"]) assert.ok(!said.includes(hidden));
  });

  await Promise.all([(await workerDatabase()).close(), (await paymentsDatabase()).close()]);
});
