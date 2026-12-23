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

function run(root, part, extra = {}) {
  const { NODE_TEST_CONTEXT: _context, SOUQAK_PG_BIN: _bin, SOUQAK_MAIN_REF: _ref, ...env } = process.env;
  const result = spawnSync(process.execPath, ["tools/test-db.mjs", part],
    { cwd: root, env: { ...env, ...extra }, encoding: "utf8", timeout: 120_000 });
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
  addMigration(root, "SET LOCAL ROLE sq_publish; SET LOCAL ROLE sq_pilot_owner; CREATE TABLE souqak.throwaway (id int);");
  const { status, output } = run(root, "migrations");
  assert.equal(status, 0, output);
  assert.match(output, /migrations applied in order/);
  assert.match(output, /migrations\.json matches the migrations/);
});

for (const [what, sql, reason] of [
  ["creates a role", "CREATE ROLE sq_throwaway;", /permission denied to create role/],
  ["takes another role", "SET LOCAL ROLE sq_guest;", /permission denied to set role/],
  ["leaves a role behind", "SET LOCAL ROLE sq_publish;", /ends as the role sq_publish/],
  ["ends as the administrator", "RESET ROLE;", /ends as the role sq_pilot_admin/],
  ["makes a table as the administrator", "RESET ROLE; CREATE TABLE souqak.stray (id int); SET LOCAL ROLE sq_pilot_owner;",
    /Not owned by sq_pilot_owner: souqak\.stray/],
  ["cannot meet the fictional stores' rows", "ALTER TABLE souqak.products ADD COLUMN extra int NOT NULL;",
    /contains null values/],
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

function git(root, ...args) {
  const result = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
    { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}

test("fails a released migration that was changed, even with its new digest", t => {
  const root = copy(t);
  git(root, "init", "-q");
  git(root, "add", "db");
  git(root, "commit", "-qm", "released");
  addMigration(root, "SELECT 1;");
  const added = run(root, "migrations", { SOUQAK_MAIN_REF: "HEAD" });
  assert.equal(added.status, 0, added.output);
  assert.match(added.output, /entries that main lists are unchanged/);

  const list = join(root, "db/pilot/migrations.json");
  const pins = JSON.parse(readFileSync(list, "utf8"));
  const file = join(root, "db/migrations", pins[1][0]);
  const sql = readFileSync(file, "utf8").replaceAll("\r\n", "\n") + "-- edited\n";
  writeFileSync(file, sql);
  pins[1][1] = createHash("sha256").update(sql).digest("hex");
  writeFileSync(list, JSON.stringify(pins));
  const changed = run(root, "migrations", { SOUQAK_MAIN_REF: "HEAD" });
  assert.equal(changed.status, 1, changed.output);
  assert.match(changed.output, /changes or moves/);
  const unknown = run(root, "migrations", { SOUQAK_MAIN_REF: "no-such-ref" });
  assert.equal(unknown.status, 1, unknown.output);
  assert.match(unknown.output, /Cannot read the pilot list/);
});

test("fails test files that no job runs", t => {
  const root = copy(t);
  const names = ["a.ts", "b.js", "c.cjs", "d-native.ts", "deeper/e.test.mjs", "deeper/f.mjs"];
  mkdirSync(join(root, "tests/deeper"));
  for (const name of names) writeFileSync(join(root, "tests", name), 'import test from "node:test";\n');
  const { status, output } = run(root, "native");
  assert.equal(status, 1, output);
  for (const name of names) assert.ok(output.includes(`No job runs tests/${name}.`), output);
});

// One good case beside each, in a file of the embedded part.
for (const [what, body] of [
  ["a failing case", `test("bad", () => { throw Error("bad"); });`],
  ["a skipped case", `test.skip("later", () => {});`],
  ["a skipped block", `describe.skip("later", () => { test("x", () => {}); });`],
  ["a block with a skip reason", `describe("later", { skip: "why" }, () => { test("x", () => {}); });`],
  ["a skipped block inside a block", `describe("outer", () => { test("x", () => {}); describe.skip("inner", () => {}); });`],
  ["a todo block", `describe.todo("later");`],
  ["a block that throws", `describe("bad", () => { throw Error("bad"); });`],
  ["a block that rejects", `describe("bad", async () => { throw Error("bad"); });`],
  ["a failing hook in a block", `describe("bad", () => { after(() => { throw Error("bad"); }); test("x", () => {}); });`],
  ["a case that never ends", `test("waits", () => new Promise(resolve => setTimeout(resolve, 60_000)));`],
  ["no case at all", ""],
  ["nothing wrong", `describe("fine", () => { test("x", () => {}); });`],
]) test(`the run judges a file with ${what}`, t => {
  const root = copy(t);
  // Only this file, so the copy runs in seconds.
  rmSync(join(root, "tests"), { recursive: true });
  mkdirSync(join(root, "tests"));
  const good = what === "no case at all" ? "" : `test("good", () => {});`;
  writeFileSync(join(root, "tools/test-db.mjs"), readFileSync(join(root, "tools/test-db.mjs"), "utf8")
    .replace(/const leftOut = \{[\s\S]*?\n\};/, "const leftOut = {};")
    .replace(/const notRun = \{[\s\S]*?\n\};/, "const notRun = {};")
    .replace(/const needsBuild = .*;/, "const needsBuild = [];"));
  writeFileSync(join(root, "tests/throwaway.mjs"), `// @electric-sql/pglite
import { after, describe, test } from "node:test";
${good}
${body}
`);
  const { status, output } = run(root, "embedded", { SOUQAK_TEST_LIMIT_SECONDS: "5" });
  assert.equal(status, what === "nothing wrong" ? 0 : 1, output);
  assert.match(output, /tests\/throwaway\.mjs: \d+ tests/);
});

test("the last job on GitHub needs every other job", () => {
  const workflow = readFileSync(join(repo, ".github/workflows/pr-checks.yml"), "utf8").replaceAll("\r\n", "\n");
  const jobs = [...workflow.slice(workflow.indexOf("\njobs:")).matchAll(/^  ([\w-]+):$/gm)].map(([, name]) => name);
  assert.equal(jobs.at(-1), "all-checks");
  const needs = workflow.match(/  all-checks:\n    needs: \[([^\]]*)\]/)[1].split(", ");
  assert.deepEqual(needs, jobs.slice(0, -1));
});
