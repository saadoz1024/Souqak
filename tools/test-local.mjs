import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const groups = {
  unit: discoverUnits,
  tracker: () => [".claude/skills/track-board/scripts/build.test.js"],
  // Several other .mjs test programs start native PostgreSQL or an app server.
  integration: () => [
    "tests/basket-price-inventory.mjs",
    "tests/inventory.mjs",
    "tests/merchant-handover.mjs",
    "tests/shopper-basket.mjs",
    "tests/stock-reservation.mjs",
  ],
};

function discoverUnits() {
  try {
    return readdirSync("tests", { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && /\.test\.(?:ts|mjs|js|cjs)$/.test(entry.name))
      .map(entry => join(entry.parentPath, entry.name).split(sep).join("/"))
      .sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function runGroup(group, files) {
  if (group === "integration") {
    try {
      import.meta.resolve("@electric-sql/pglite");
    } catch (error) {
      fail(`integration requires @electric-sql/pglite 0.3.14 (${error.code ?? "resolution failed"}).`);
      return;
    }
  }

  const summaries = new Map();
  const stream = run({ files, concurrency: 1, execArgv: [] });
  stream.on("test:summary", summary => {
    if (summary.file) summaries.set(relative(root, resolve(summary.file)).split(sep).join("/"), summary);
    if (!summary.success) process.exitCode = 1;
  });
  await pipeline(stream.compose(spec), process.stdout, { end: false });

  // Node reports a successfully loaded empty file as a passing test in the
  // overall summary. Count only the cases recorded in each file's summary.
  for (const file of files) {
    const counts = summaries.get(file)?.counts;
    if (!counts?.tests) fail(`No test cases ran in ${file}.`);
    if (counts?.skipped || counts?.todo) {
      fail(`${file} has ${counts.skipped} skipped and ${counts.todo} todo test cases.`);
    }
  }
}

async function main(args) {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 24 || (major === 24 && minor < 10)) {
    fail("Local tests require Node 24.10 or newer.");
    return;
  }
  const list = args.includes("--list");
  const names = args.filter(arg => arg !== "--list");
  if (names.some(name => !Object.hasOwn(groups, name))) {
    fail("Usage: node tools/test-local.mjs [--list] [unit] [tracker] [integration]");
    return;
  }

  process.chdir(root);
  const selected = Object.keys(groups).filter(name => !names.length || names.includes(name));
  let temp;
  try {
    if (!list) {
      // The shopper suite uses a temporary database directory for its reopen case.
      temp = mkdtempSync(join(tmpdir(), "souqak-local-run-"));
      Object.assign(process.env, { TMPDIR: temp, TMP: temp, TEMP: temp });
    }
    for (const name of selected) {
      const files = groups[name]();
      if (!files.length) {
        fail(`No ${name} suites found under tests/.`);
        continue;
      }
      console.log(`${name} (${files.length} ${files.length === 1 ? "file" : "files"})`);
      if (list) for (const file of files) console.log(`  ${file}`);
      const missing = files.filter(file => !statSync(file, { throwIfNoEntry: false })?.isFile());
      for (const file of missing) fail(`Missing ${name} suite: ${file}`);
      if (!list && !missing.length) await runGroup(name, files);
    }
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  fail(`Local tests could not complete: ${error.message}`);
}
