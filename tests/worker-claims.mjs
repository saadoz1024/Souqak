// Embedded PostgreSQL. Run with: node --test tests/worker-claims.mjs
//
// The worker's jobs on the real functions, read word for word out of the migrations, over small tables made
// here. It shows that a claim is saved before the work begins, so two workers share it. This database has one
// connection, so two claims never run at the same moment: "skip locked" is NOT shown here.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { runJobs, workerJobs } from "../lib/server/jobs.ts";

const migrations = new URL("../db/migrations/", import.meta.url);
const files = (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort();
const texts = await Promise.all(files.map(name => readFile(new URL(name, migrations), "utf8")));
const all = texts.join("\n").replaceAll("\r\n", "\n");

/** The last text of a function, because a later migration may replace it. */
function newest(name) {
  const text = [...all.matchAll(new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION souqak\\.${name}\\([^]*?\\n\\$\\$;`, "gm"))].at(-1);
  assert.ok(text, `No migration makes souqak.${name}`);
  return text[0];
}

/** An index, word for word too: with it the database may take another way to the same rows. */
function index(name) {
  const text = all.match(new RegExp(`^CREATE INDEX ${name} [^;]*;`, "m"));
  assert.ok(text, `No migration makes the index ${name}`);
  return text[0];
}

const count = 100;
const limits = { graceMs: 1_000, roundMs: 30_000, longestPauseMs: 50, shortPauseMs: 0 };

test("the worker's claims", { timeout: 60_000 }, async t => {
  const db = new PGlite();
  t.after(() => db.close());
  // Only the columns the functions read. What an expired order gives back is tested with the orders.
  await db.exec(`
    CREATE SCHEMA souqak; CREATE SCHEMA inventory;
    CREATE TABLE souqak.files (id text PRIMARY KEY, storage_key uuid NOT NULL UNIQUE, parent_id text, name text,
      scan text NOT NULL DEFAULT 'waiting', scan_due timestamptz NOT NULL DEFAULT clock_timestamp(),
      uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp());
    CREATE TABLE souqak.file_leftovers (storage_key uuid PRIMARY KEY, uploading boolean NOT NULL, due timestamptz NOT NULL);
    CREATE TABLE souqak.shopper_orders (id text PRIMARY KEY, status text NOT NULL, held_until timestamptz NOT NULL);
    CREATE TABLE souqak.shopper_order_lines (order_id text, product_id text, option_id text);
    CREATE TABLE inventory.stock (product_id text);
    CREATE TABLE souqak.product_combinations (id text, product_id text);
    CREATE TABLE ended (order_id text NOT NULL, result text NOT NULL);
    CREATE FUNCTION souqak.finish_order(target text, result text) RETURNS void LANGUAGE sql AS $$
      UPDATE souqak.shopper_orders SET status = result WHERE id = target;
      INSERT INTO public.ended VALUES (target, result) $$;`);
  await db.exec(index("files_to_scan"));
  for (const name of ["next_file_scans", "set_scan_result", "next_file_cleaning", "file_cleaned", "expire_unpaid_orders"])
    await db.exec(newest(name));
  const rows = async (sql, values) => (await db.query(sql, values)).rows;
  // A case that fails still ends its workers, else the process would never end.
  const stops = [];
  t.after(() => stops.forEach(stop => stop.abort()));
  const stopper = () => stops[stops.push(new AbortController()) - 1];

  /** A worker with everything that works on files and orders. `scanned` and `deleted` get a line for each time. */
  async function worker(name, { scanned, deleted }, signal, more = {}) {
    const { jobs } = await workerJobs({
      integrations: { mail: null, sms: null, payment: null, files: {
        store: {
          get: async key => ({ bytes: key.length, stream: new Blob([key]).stream() }),
          delete: async key => { deleted.push([key, name]); },
          ...more.store,
        },
        scanner: { scan: async content => {
          scanned.push([await new Response(content).text(), name]);
          return "clean";
        } },
      } },
      worker: { query: async (sql, values) => {
        const { rows, affectedRows } = await db.query(sql, values);
        return { rows, rowCount: affectedRows || rows.length };
      } },
      payments: null,
    });
    return runJobs(jobs, signal, limits);
  }

  const open = async () => (await rows(`SELECT (SELECT count(*)::int FROM souqak.files WHERE scan = 'waiting')
    + (SELECT count(*)::int FROM souqak.file_leftovers)
    + (SELECT count(*)::int FROM souqak.shopper_orders WHERE status = 'awaiting_payment') AS open`))[0].open;

  await t.test("two workers share one hundred files, leftovers and orders, and do each once", async () => {
    const keys = Array.from({ length: count }, () => randomUUID()).sort();
    const leftovers = Array.from({ length: count }, () => randomUUID()).sort();
    await db.query("INSERT INTO souqak.files (id, storage_key) SELECT 'f-' || key, key FROM unnest($1::uuid[]) AS key", [keys]);
    await db.query("INSERT INTO souqak.file_leftovers SELECT key, false, now() FROM unnest($1::uuid[]) AS key", [leftovers]);
    await db.query(`INSERT INTO souqak.shopper_orders SELECT 'ord-' || n, 'awaiting_payment', now() - interval '1 minute'
      FROM generate_series(1, $1::int) AS n`, [count]);
    // Not due: these stay.
    await db.exec(`INSERT INTO souqak.shopper_orders VALUES ('held', 'awaiting_payment', now() + interval '1 hour'),
      ('paid', 'paid', now() - interval '1 hour')`);

    const did = { scanned: [], deleted: [] };
    const stop = stopper();
    const workers = Promise.all([worker("one", did, stop.signal), worker("two", did, stop.signal)]);
    // One stays: the order that is still held. It needs about 40 looks. The limit makes a mistake fail here, not hang.
    for (let look = 0; look < 500 && await open() > 1; look++) await new Promise(resolve => { setTimeout(resolve, 5); });
    stop.abort();
    assert.deepEqual(await workers, [true, true]);

    for (const [list, expected] of [[did.scanned, keys], [did.deleted, leftovers]]) {
      assert.deepEqual(list.map(([key]) => key).sort(), expected);
      assert.deepEqual([...new Set(list.map(([, name]) => name))].sort(), ["one", "two"]);
    }
    assert.deepEqual(await rows("SELECT scan, count(*)::int FROM souqak.files GROUP BY scan"), [{ scan: "clean", count }]);
    assert.deepEqual(await rows("SELECT result, count(*)::int, count(DISTINCT order_id)::int AS orders FROM ended GROUP BY result"),
      [{ result: "expired", count, orders: count }]);
    assert.deepEqual(await rows("SELECT id, status FROM souqak.shopper_orders WHERE id IN ('held', 'paid') ORDER BY id"),
      [{ id: "held", status: "awaiting_payment" }, { id: "paid", status: "paid" }]);
  });

  await t.test("asked for one file, the database gives one, also when its statistics are old", async () => {
    await db.exec("TRUNCATE souqak.files");
    const keys = Array.from({ length: 5 }, () => randomUUID()).sort();
    const add = some => db.query("INSERT INTO souqak.files (id, storage_key) SELECT 'f-' || key, key FROM unnest($1::uuid[]) AS key", [some]);
    // The statistics are from a time with one file. That is when one call could take all five.
    await add(keys.slice(0, 1));
    await db.exec("ANALYZE souqak.files");
    await add(keys.slice(1));
    const claims = [];
    for (let call = 0; call < 6; call++) claims.push((await rows("SELECT souqak.next_file_scans(1) AS keys"))[0].keys);
    assert.deepEqual(claims.map(claimed => claimed.length), [1, 1, 1, 1, 1, 0]);
    assert.deepEqual(claims.flat().sort(), keys);
    await db.exec("TRUNCATE souqak.files");
  });

  await t.test("what a stopped worker had not begun, the next one does at once", async () => {
    const keys = Array.from({ length: 5 }, () => randomUUID()).sort();
    await db.query("INSERT INTO souqak.files (id, storage_key) SELECT 'f-' || key, key FROM unnest($1::uuid[]) AS key", [keys]);
    const did = { scanned: [], deleted: [] };
    const first = stopper(), second = stopper();
    // It is asked to stop while it reads its first file, and finishes that one.
    const get = async key => {
      first.abort();
      return { bytes: key.length, stream: new Blob([key]).stream() };
    };
    assert.equal(await worker("first", did, first.signal, { store: { get } }), true);
    assert.equal(did.scanned.length, 1);
    const ended = worker("second", did, second.signal);
    // One stays: the order that is still held.
    for (let look = 0; look < 300 && await open() > 1; look++) await new Promise(resolve => { setTimeout(resolve, 10); });
    second.abort();
    assert.equal(await ended, true);
    assert.deepEqual(did.scanned.map(([key]) => key).sort(), keys);
    assert.deepEqual(did.scanned.map(([, name]) => name), ["first", ...Array(4).fill("second")]);
  });

  await t.test("what a stopped worker had begun is done by the next one, but not before 10 minutes", async t => {
    t.mock.method(console, "warn", () => {});
    const file = randomUUID(), leftover = randomUUID();
    await db.query("INSERT INTO souqak.files (id, storage_key) VALUES ('f-left', $1)", [file]);
    await db.query("INSERT INTO souqak.file_leftovers VALUES ($1, false, now())", [leftover]);
    const round = async more => {
      const did = { scanned: [], deleted: [] };
      const stop = stopper();
      const ended = worker("next", did, stop.signal, more);
      await new Promise(resolve => { setTimeout(resolve, 100); });
      stop.abort();
      return { whole: await ended, scanned: did.scanned.map(([key]) => key), deleted: did.deleted.map(([key]) => key) };
    };
    // The storage never answers, and the process ends in the middle.
    const silent = () => new Promise(() => {});
    assert.deepEqual(await round({ store: { get: silent, delete: silent } }), { whole: false, scanned: [], deleted: [] });
    const later = minutes => db.query(`WITH a AS (UPDATE souqak.files SET scan_due = scan_due - $1::interval WHERE id = 'f-left')
      UPDATE souqak.file_leftovers SET due = due - $1::interval`, [`${minutes} minutes`]);
    await later(9);
    assert.deepEqual(await round(), { whole: true, scanned: [], deleted: [] });
    await later(1);
    assert.deepEqual(await round(), { whole: true, scanned: [file], deleted: [leftover] });
    assert.equal(await open(), 1);
  });
});
