// Every migration on a real PostgreSQL 17: on an empty database, and on one that already holds rows when
// the newer migrations run. Both must end with the same schema and access. Disposable clusters, invented
// data.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/migrations-native.mjs
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { access, apply, contents, database, startPilot, steps, tables } from "./fixtures/disposable-cluster.mjs";
import { fill } from "./fixtures/drill-fill.mjs";
import { backfills, rowChanges } from "./fixtures/drill-rows.mjs";

const files = readdirSync(new URL("../db/migrations/", import.meta.url)).filter(name => name.endsWith(".sql")).sort();

// pg_dump 17 writes a random key in its \restrict lines.
const schema = cluster => cluster.run("pg_dump", ["--schema-only", "-d", database])
  .split("\n").filter(line => !/^\\(un)?restrict /.test(line)).join("\n");

async function run(cluster, step, task) {
  try {
    await task();
  } catch (error) {
    throw new Error(`${step.name}: ${error.message}${error.where ? "\n" + error.where : ""}`, { cause: error });
  }
}

test("every migration applies to an empty database that has no rows at all", { timeout: 300_000 }, async t => {
  const cluster = await startPilot(t);
  const own = (await steps()).filter(step => !step.fixture);
  assert.deepEqual(own.map(step => step.name), files, "the pilot's order is the order of the file names");
  for (const step of own) await run(cluster, step, () => apply(cluster.admin, step));
  t.diagnostic(`${own.length} migrations, ${(await tables(cluster.admin)).length} tables`);
});

test("a database that holds rows takes the newer migrations and ends like an empty one",
  { timeout: 480_000 }, async t => {
    const empty = await startPilot(t);
    const list = await steps();
    for (const step of list) await run(empty, step, () => apply(empty.admin, step));
    const wanted = { access: await access(empty.admin), schema: schema(empty) };
    await empty.stop();

    const filled = await startPilot(t);
    const changed = [];
    let checked = 0;
    await fill(filled.admin, list, async (step, work) => {
      const before = await tables(filled.admin);
      const was = await contents(filled.admin, before);
      await run(filled, step, work);
      // The columns that were there before, read again. A table or column that is gone fails the query.
      const now = await contents(filled.admin, before);
      for (const [name, rows] of was) {
        // Both lists are sorted. Each old row is looked for once, so one of two equal rows cannot go unseen.
        const kept = now.get(name);
        checked += rows.length;
        let at = 0;
        if (rows.some(row => { while (at < kept.length && kept[at] !== row) at++; return at++ >= kept.length; })) changed.push(`${step.name} ${name}`);
      }
    });
    assert.deepEqual(changed, rowChanges, "rows that a migration changed or removed");
    for (const [what, query, expected] of backfills) {
      const { rows: [row] } = await filled.admin.query(query);
      assert.equal(Number(Object.values(row)[0]), expected, what);
    }
    assert.deepEqual(await access(filled.admin), wanted.access);
    assert.equal(schema(filled), wanted.schema);
    const held = (await contents(filled.admin, await tables(filled.admin))).values();
    const counts = [...held].map(rows => rows.length).filter(Boolean);
    t.diagnostic(`${checked} old rows checked across the steps, ${backfills.length} backfills, `
      + `${wanted.access.length} lines of access equal; at the end ${counts.reduce((a, b) => a + b, 0)} rows `
      + `in ${counts.length} tables`);
  });
