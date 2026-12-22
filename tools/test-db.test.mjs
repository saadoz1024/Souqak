import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));

// A throwaway copy of the runner and the database files, using the checkout's own PGlite.
function copy(t) {
  const root = mkdtempSync(join(tmpdir(), "souqak-test-db-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of ["db", "tests", "tools"]) cpSync(join(repo, path), join(root, path), { recursive: true });
  const pglite = join(root, "node_modules/@electric-sql/pglite");
  mkdirSync(pglite, { recursive: true });
  writeFileSync(join(pglite, "package.json"), '{"type":"module","exports":"./index.js"}');
  writeFileSync(join(pglite, "index.js"),
    `export * from ${JSON.stringify(import.meta.resolve("@electric-sql/pglite"))};`);
  return root;
}

function run(root, part) {
  const { NODE_TEST_CONTEXT: _context, SOUQAK_PG_BIN: _bin, ...env } = process.env;
  const result = spawnSync(process.execPath, ["tools/test-db.mjs", part],
    { cwd: root, env, encoding: "utf8", timeout: 120_000 });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

// Listed for the pilot too, so that only the migration itself can fail.
function addMigration(root, body) {
  const name = "2099-01-01-throwaway.sql", sql = `BEGIN;\n${body}\nCOMMIT;\n`;
  writeFileSync(join(root, "db/migrations", name), sql);
  const list = join(root, "db/pilot/migrations.json");
  const pins = JSON.parse(readFileSync(list, "utf8"));
  pins.push([name, createHash("sha256").update(sql).digest("hex")]);
  writeFileSync(list, JSON.stringify(pins));
}

test("accepts a listed migration that an ordinary owner may run", t => {
  const root = copy(t);
  addMigration(root, "SET LOCAL ROLE sq_publish; RESET ROLE; CREATE TABLE souqak.throwaway (id int);");
  const { status, output } = run(root, "migrations");
  assert.equal(status, 0, output);
  assert.match(output, /migrations applied in order/);
  assert.match(output, /migrations\.json matches the migrations/);
});

for (const [what, sql, reason] of [
  ["creates a role", "CREATE ROLE sq_throwaway;", /permission denied to create role/],
  ["takes another role", "SET LOCAL ROLE sq_guest;", /permission denied to set role/],
  ["has wrong SQL", "CREATE TABLE souqak.throwaway (id nosuchtype);", /does not exist/],
]) test(`fails a migration that ${what}`, t => {
  const root = copy(t);
  addMigration(root, sql);
  const { status, output } = run(root, "migrations");
  assert.equal(status, 1, output);
  assert.match(output, /Migration failed: 2099-01-01-throwaway\.sql/);
  assert.match(output, reason);
  assert.match(output, /migrations\.json matches the migrations/);
});

for (const missing of ["migrations.json", "2026-12-20-fictional-stores.sql"])
  test(`fails when db/pilot/${missing} is missing`, t => {
    const root = copy(t);
    rmSync(join(root, "db/pilot", missing));
    const { status, output } = run(root, "migrations");
    assert.equal(status, 1, output);
    assert.match(output, /Pilot migration list check failed/);
    assert.doesNotMatch(output, /matches the migrations/);
  });

test("fails a database test that fits no part, and a native part without PostgreSQL", t => {
  const root = copy(t);
  assert.match(run(root, "native").output, /Native tests NOT RUN/);
  assert.equal(run(root, "native").status, 1);
  writeFileSync(join(root, "tests/throwaway.mjs"), "export {};");
  const { status, output } = run(root, "embedded");
  assert.equal(status, 1, output);
  assert.match(output, /tests\/throwaway\.mjs belongs to no database part/);
});
