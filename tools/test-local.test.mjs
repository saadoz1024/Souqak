import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const tracker = ".claude/skills/track-board/scripts/build.test.js";
const integration = [
  "tests/basket-price-inventory.mjs",
  "tests/inventory.mjs",
  "tests/merchant-handover.mjs",
  "tests/shopper-basket.mjs",
  "tests/stock-reservation.mjs",
];
const passing = 'import test from "node:test"; test("synthetic case", () => {});';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "souqak-runner-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runner = join(root, "tools", "test-local.mjs");
  mkdirSync(dirname(runner));
  copyFileSync(new URL("./test-local.mjs", import.meta.url), runner);

  function write(path, source = passing) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source);
  }

  for (const path of [tracker, ...integration]) write(path);
  write("package.json", '{"type":"module"}');
  write("tests/z.test.ts");
  write("tests/nested/a.test.mjs");
  write("tests/ignored.spec.ts", 'throw Error("unexpected browser test");');
  write("tests/native.mjs", 'throw Error("unexpected native test");');
  write("tests/persistent-catalog-db.mjs", 'throw Error("unexpected disk-only test");');

  function run(...args) {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, [runner, ...args], {
      cwd: dirname(root),
      env,
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.ifError(result.error);
    return { ...result, output: result.stdout + result.stderr };
  }

  return { root, run, write };
}

test("lists nested unit, tracker and embedded suites in stable order without dependencies", t => {
  const { run } = fixture(t);
  const result = run("--list");
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), [
    "unit (2 files)",
    "  tests/nested/a.test.mjs",
    "  tests/z.test.ts",
    "tracker (1 file)",
    "  " + tracker,
    "integration (5 files)",
    ...integration.map(path => "  " + path),
  ]);
});

test("runs all selected cases when the synthetic package resolves", t => {
  const { run, write } = fixture(t);
  write("node_modules/@electric-sql/pglite/package.json", '{"exports":"./index.mjs"}');
  write("node_modules/@electric-sql/pglite/index.mjs", "export {};");
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.equal(result.stdout.match(/synthetic case/g)?.length, 8);
});

test("reports missing PGlite and still runs the other groups", t => {
  const { run } = fixture(t);
  const result = run();
  assert.equal(result.status, 1, result.output);
  assert.match(result.stderr, /integration requires @electric-sql\/pglite/);
  assert.equal(result.stdout.match(/synthetic case/g)?.length, 3);
});

test("propagates a suite's package import failure", t => {
  const { run, write } = fixture(t);
  write("tests/z.test.ts", 'import "souqak-synthetic-missing-package";');
  const result = run("unit");
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /ERR_MODULE_NOT_FOUND/);
  assert.match(result.output, /souqak-synthetic-missing-package/);
});

test("rejects missing suite files, empty unit discovery and unknown arguments", t => {
  const { root, run } = fixture(t);
  rmSync(join(root, ...integration[0].split("/")));
  const missing = run("--list", "integration");
  assert.equal(missing.status, 1, missing.output);
  assert.match(missing.stderr, /Missing integration suite: tests\/basket-price-inventory\.mjs/);

  for (const path of ["tests/z.test.ts", "tests/nested/a.test.mjs"]) {
    rmSync(join(root, ...path.split("/")));
  }
  const empty = run("unit");
  assert.equal(empty.status, 1, empty.output);
  assert.match(empty.stderr, /No unit suites found/);

  const unknown = run("typo");
  assert.equal(unknown.status, 1, unknown.output);
  assert.match(unknown.stderr, /Usage:/);
});

test("rejects a discovered file with no cases even when another file passes", t => {
  const { run, write } = fixture(t);
  write("tests/z.test.ts", "export {};");
  const result = run("unit");
  assert.equal(result.status, 1, result.output);
  assert.match(result.stderr, /No test cases ran in tests\/z\.test\.ts/);
  assert.match(result.stdout, /synthetic case/);
});

test("propagates assertion failures and keeps running later groups", t => {
  const { run, write } = fixture(t);
  write("tests/z.test.ts", `
    import assert from "node:assert/strict";
    import test from "node:test";
    test("synthetic failure", () => assert.fail("synthetic assertion"));
  `);
  const result = run("unit", "tracker");
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /synthetic assertion/);
  assert.match(result.stdout, /tracker \(1 file\)/);
  assert.equal(result.stdout.match(/synthetic case/g)?.length, 2);
});

test("returns failure for skips and todos even when all executed cases pass", t => {
  const { run, write } = fixture(t);
  write("tests/z.test.ts", `
    import test from "node:test";
    test.skip("synthetic skip", () => {});
    test.todo("synthetic todo");
  `);
  const result = run("unit");
  assert.equal(result.status, 1, result.output);
  assert.match(result.stderr, /tests\/z\.test\.ts has 1 skipped and 1 todo/);
});
