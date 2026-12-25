// Two workers with their own login on two real connections, on a PostgreSQL that tools/migrate.mjs built.
// worker-claims.mjs has one connection only, so this is where two claims meet at the same moment. Synthetic
// data only. It starts and removes its own server:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/worker-native.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import pg from "pg";
import { runJobs, workerJobs } from "../lib/server/jobs.ts";
import { createServerDatabase } from "../lib/server/worker-db.ts";
import { migrate } from "../tools/migrate.mjs";
import { startCluster } from "./fixtures/disposable-cluster.mjs";

const count = 100;

/** Keeps each worker in its first piece of work until the other one has a piece too, however late one of them started. */
function meeting() {
  const here = new Set(), both = Promise.withResolvers();
  return async name => {
    if (here.add(name).size === 2) both.resolve();
    await both.promise;
  };
}

test("two workers at the same moment", { timeout: 240_000 }, async t => {
  const cluster = await startCluster(t);
  const server = await cluster.connect("postgres");
  const password = randomBytes(24).toString("hex");
  await server.query(`CREATE ROLE owner_login LOGIN CREATEROLE PASSWORD '${password}'`);
  await server.query("CREATE DATABASE any_name OWNER owner_login");
  const address = login => `postgresql://${login}:${password}@127.0.0.1:${server.port}/any_name?sslmode=disable`;
  await migrate({ env: {
    SOUQAK_OWNER_DATABASE_URL: address("owner_login"), SOUQAK_DATABASE_URL: address("try_app"),
    SOUQAK_WORKER_DATABASE_URL: address("try_worker"), SOUQAK_PAYMENTS_DATABASE_URL: address("try_payments"),
  } });
  const admin = await cluster.connect("any_name");
  const rows = async (sql, values) => (await admin.query(sql, values)).rows;
  await admin.query("INSERT INTO souqak.identities (user_id) VALUES ('person-a')");

  // A claim that waited instead of passing by would end with an error, not hold up the test.
  const pools = [0, 1].map(() => new pg.Pool({ connectionString: address("try_worker"), max: 4,
    options: "-c lock_timeout=2000" }));
  t.after(() => Promise.all(pools.map(pool => pool.end())));
  const [one, two] = pools.map(pool => createServerDatabase(pool, "sq_worker"));

  /** One hundred files to scan and one hundred contents to delete. */
  async function fill() {
    const [files, leftovers] = [0, 1].map(() => Array.from({ length: count }, () => randomUUID()).sort());
    await admin.query(`INSERT INTO souqak.files (id, person_id, purpose, name, media_type, bytes, sha256, storage_key,
        uploaded_by, upload_key)
      SELECT 'f-' || key, 'person-a', 'application-document', 'a.pdf', 'application/pdf', 4, repeat('a', 64), key,
        'person-a', key FROM unnest($1::uuid[]) AS key`, [files]);
    await admin.query(`INSERT INTO souqak.file_leftovers (storage_key, uploading, due)
      SELECT key, false, now() FROM unnest($1::uuid[]) AS key`, [leftovers]);
    return { files, leftovers };
  }

  await t.test("a claim passes by what another worker is taking, and does not wait for it", async () => {
    const { files, leftovers } = await fill();
    for (const [call, all] of [["next_file_scans", files], ["next_file_cleaning", leftovers]]) {
      const claim = `SELECT souqak.${call}($1) AS keys`;
      const other = await pools[0].connect();
      let mine;
      try {
        await other.query("BEGIN");
        mine = (await other.query(claim, [40])).rows[0].keys;
        // The other claim is not saved yet.
        const theirs = (await two.query(claim, [count])).rows[0].keys;
        assert.deepEqual([mine.length, theirs.length], [40, 60], call);
        assert.deepEqual([...mine, ...theirs].sort(), all, call);
        await other.query("COMMIT");
      } finally {
        other.release(true);
      }
      assert.deepEqual((await two.query(claim, [count])).rows[0].keys, [], call);
    }
    await admin.query("DELETE FROM souqak.files; DELETE FROM souqak.file_leftovers");
  });

  await t.test("they share one hundred files and one hundred leftovers, and do each once", async t => {
    const { files, leftovers } = await fill();
    const scanned = [], deleted = [];
    const scanning = meeting(), cleaning = meeting();
    const stop = new AbortController();
    // A worker that gets nothing never comes to the meeting. Then this ends the test, and the log says what was left.
    const limit = setTimeout(() => stop.abort(), 60_000);
    t.after(() => { clearTimeout(limit); stop.abort(); });
    const worker = async (name, database) => runJobs((await workerJobs({
      integrations: { mail: null, sms: null, payment: null, files: {
        store: {
          get: async key => ({ bytes: key.length, stream: new Blob([key]).stream() }),
          delete: async key => { await cleaning(name); deleted.push([key, name]); },
        },
        scanner: { scan: async content => {
          await scanning(name);
          scanned.push([await new Response(content).text(), name]);
          return "clean";
        } },
      } },
      worker: database, payments: null,
    })).jobs, stop.signal, { graceMs: 5_000, roundMs: 60_000, longestPauseMs: 100, shortPauseMs: 0 });
    const workers = Promise.all([worker("one", one), worker("two", two)]);
    const open = async () => (await rows(`SELECT (SELECT count(*)::int FROM souqak.files WHERE scan = 'waiting')
      + (SELECT count(*)::int FROM souqak.file_leftovers) AS open`))[0].open;
    while (!stop.signal.aborted && await open()) await pause(10);
    stop.abort();
    assert.deepEqual(await workers, [true, true]);
    for (const [list, expected] of [[scanned, files], [deleted, leftovers]]) {
      assert.deepEqual(list.map(([key]) => key).sort(), expected);
      assert.deepEqual([...new Set(list.map(([, name]) => name))].sort(), ["one", "two"]);
    }
    assert.deepEqual(await rows("SELECT DISTINCT scan FROM souqak.files"), [{ scan: "clean" }]);
  });
});
