// Database tests: `npm run test:db`, and the "database" job in pr-checks.yml.
//
//   node tools/test-db.mjs [migrations] [embedded] [native] [--shard=1/2] [--list]
//
// Test files are found by rule, so a new one needs no line added here:
//   embedded  tests/*.mjs that uses PGlite, the in-process PostgreSQL
//   native    tests/*-native.mjs, or tests/*.mjs that runs initdb itself
//             (both need PostgreSQL 17 and SOUQAK_PG_BIN)
// Any other tests/*.mjs file fails the run until it is listed in leftOut with a reason.
// *.test.mjs files are unit tests and run with the unit tests.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

// Roles come from db/pilot/roles.sql. These two are added here only while that file lacks them.
const comingRoles = ["sq_app", "sq_accounts"];

const leftOut = {
  "basket-import-loopback.mjs": "needs a running local web server",
  "checkout-auth-fixture.mjs": "helper for local-cart-browser.mjs, no tests",
  "dashboard-service-fixture.mjs": "helper for dashboard-service.mjs, no tests",
  "discount-catalog-fixture.mjs": "browser check",
  "fac-007-launcher.mjs": "local launcher, no tests",
  "local-cart-browser.mjs": "browser test",
  "local-storefront.mjs": "local launcher, no tests",
  "merchant-handover-tab.mjs": "browser test",
  "order-review-loopback.mjs": "needs a running local web server",
  "render-production.mjs": "checks a built web server, no database",
  "team-removal.mjs": "browser test",
  // Native suites that cannot run on the job's Linux PostgreSQL container as written.
  "catalog-integration.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "catalog-upgrade.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "dashboard-repository.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "dashboard-service.mjs": "outside Windows, looks for PostgreSQL only at the macOS arm64 embedded path",
  "directories.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "directory-legacy.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "directory-reconsent.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "document-metadata.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "document-repository.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "document-service.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "document-withdrawal.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "native-catalog.mjs": "looks for PostgreSQL only at the macOS arm64 embedded path",
  "recovery-rehearsal.mjs": "takes the PostgreSQL folder as an argument, default is the macOS arm64 path",
  "merchant-pilot-db.mjs": "two cases need the Docker CLI, which the PostgreSQL container has not",
  "checkout-native-postgres.mjs": "helper for local-cart-browser.mjs, no tests. Expects 19 pinned migrations, there are 21",
};

// Each older native suite reads its own variable names; all mean the same two folders.
const binNames = [
  "SOUQAK_PILOT_PG_BIN", "SOUQAK_TEAM_TEST_PG_BIN", "SOUQAK_HANDOVER_TEST_PG_BIN",
  "SOUQAK_ORDER_READ_PG_BIN", "SOUQAK_WEB062_PG_BIN", "SOUQAK_REHEARSAL_PG_BIN", "SOUQAK_ACC011_PG_BIN",
];
const depsNames = [
  "SOUQAK_CHECKOUT_PG_DEPS", "SOUQAK_AFTERCARE_PG_DEPS", "SOUQAK_APPEARANCE_PG_DEPS",
  "SOUQAK_DASHBOARD_PG_DEPS", "SOUQAK_REHEARSAL_PG_DEPS",
];

// Suites that skip themselves unless asked.
const optIns = ["SOUQAK_TEST_TEAM_GRANT_CHANGE"];

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function discover() {
  const found = { embedded: [], native: [] };
  const names = readdirSync("tests").filter(name => name.endsWith(".mjs") && !name.endsWith(".test.mjs"));
  for (const name of names.sort()) {
    if (Object.hasOwn(leftOut, name)) continue;
    const source = readFileSync(join("tests", name), "utf8");
    if (name.endsWith("-native.mjs")) found.native.push(`tests/${name}`);
    else if (/@electric-sql\/pglite/.test(source)) found.embedded.push(`tests/${name}`);
    else if (/\binitdb\b/.test(source)) found.native.push(`tests/${name}`);
    else fail(`tests/${name} belongs to no database part. Make it use PGlite or PostgreSQL, `
      + "or list it in leftOut in tools/test-db.mjs with the reason.");
  }
  for (const name of Object.keys(leftOut)) {
    if (!existsSync(join("tests", name))) fail(`tools/test-db.mjs leaves out tests/${name}, which is gone.`);
  }
  return found;
}

async function migrate() {
  const files = readdirSync("db/migrations").filter(name => name.endsWith(".sql")).sort();
  if (!files.length) return fail("No migrations found in db/migrations.");
  const { PGlite } = await import("@electric-sql/pglite");
  // PGlite starts in template1, where it cannot grant rights on the database. Reopen in postgres.
  const first = new PGlite();
  const cluster = await first.dumpDataDir("none");
  await first.close();
  const db = new PGlite({ loadDataDir: cluster, database: "postgres" });
  let file = "db/pilot/roles.sql";
  try {
    await db.exec(readFileSync(file, "utf8").replaceAll("souqak_merchant_pilot", "postgres"));
    for (const role of comingRoles) {
      const { rows } = await db.query("SELECT FROM pg_roles WHERE rolname = $1", [role]);
      if (!rows.length) await db.exec(`CREATE ROLE ${role} NOLOGIN`);
    }
    // An ordinary owner that may only SET ROLE sq_publish, as in the pilot. Changing the session
    // user, not only the role, keeps the superuser out of reach of SET ROLE and RESET ROLE.
    await db.exec("SET SESSION AUTHORIZATION sq_pilot_owner");
    for (file of files) await db.exec(readFileSync(join("db/migrations", file), "utf8"));
    console.log(`${files.length} migrations applied in order to an empty database, as sq_pilot_owner.`);
  } catch (error) {
    fail(`Migration failed: ${file}: ${error.message}`);
  } finally {
    await db.close();
  }
}

// The pilot runner refuses to go on when db/pilot/migrations.json and the files differ. It checks
// that before it starts psql, so only one ending means "they match": this psql could not be started.
// Any other missing file, such as the list itself, is a failure.
function checkPilotList() {
  const folder = join(root, "no-such-folder");
  const psql = join(folder, process.platform === "win32" ? "psql.exe" : "psql");
  const { status, stdout, stderr } = spawnSync(process.execPath, ["tools/merchant-pilot-db.mjs"], {
    env: { ...process.env, SOUQAK_PILOT_PG_BIN: folder },
    encoding: "utf8",
  });
  if (status !== 0 && stderr.includes(`spawnSync ${psql} ENOENT`)) {
    console.log("db/pilot/migrations.json matches the migrations.");
  } else {
    fail(`Pilot migration list check failed:\n${stderr || stdout}`);
  }
}

async function runFiles(files) {
  const concurrency = Number(process.env.SOUQAK_TEST_CONCURRENCY ?? 2);
  const counted = new Map();
  const stream = run({ files: files.map(file => resolve(file)), concurrency });
  stream.on("test:summary", summary => {
    if (summary.file) counted.set(resolve(summary.file), summary);
    if (!summary.success) process.exitCode = 1;
  });
  await pipeline(stream.compose(spec), process.stdout, { end: false });

  let total = 0;
  for (const file of files) {
    const { counts, duration_ms: ms } = counted.get(resolve(file)) ?? {};
    console.log(`  ${file}: ${counts?.tests ?? 0} tests, ${((ms ?? 0) / 1000).toFixed(1)}s`);
    total += counts?.tests ?? 0;
    if (!counts?.tests) fail(`No test cases ran in ${file}.`);
    else if (counts.skipped || counts.todo) fail(`${file} has skipped or todo test cases.`);
  }
  console.log(`${total} tests in ${files.length} files.`);
}

async function main(args) {
  const list = args.includes("--list");
  const shardArg = args.find(arg => arg.startsWith("--shard="));
  const names = args.filter(arg => arg !== "--list" && arg !== shardArg);
  const all = ["migrations", "embedded", "native"];
  const shard = shardArg?.match(/^--shard=([1-9])\/([1-9])$/);
  if (names.some(name => !all.includes(name)) || (shardArg && !shard)) {
    return fail("Usage: node tools/test-db.mjs [migrations] [embedded] [native] [--shard=1/2] [--list]");
  }

  process.chdir(root);
  const found = discover();
  if (process.exitCode) return;
  for (const variable of optIns) process.env[variable] = "1";
  const bin = process.env.SOUQAK_PG_BIN;

  for (const name of names.length ? names : all) {
    let files = found[name];
    if (files && shard) files = files.filter((_, index) => index % shard[2] === shard[1] - 1);
    console.log(`\n== ${name}${files ? ` (${files.length} files)` : ""}`);
    if (list) {
      for (const file of files ?? []) console.log(`  ${file}`);
      continue;
    }
    if (name === "migrations") {
      await migrate();
      checkPilotList();
      continue;
    }
    if (!files.length) {
      fail(`No ${name} database tests found.`);
      continue;
    }
    if (name === "native") {
      if (!bin) {
        const message = "Native tests NOT RUN: set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder.";
        // Asked for by name (as CI does), a part that cannot run is a failure.
        if (names.length) fail(message);
        else console.log(message);
        continue;
      }
      if (!statSync(bin, { throwIfNoEntry: false })?.isDirectory()) {
        fail(`SOUQAK_PG_BIN is not a folder: ${bin}`);
        continue;
      }
      for (const variable of binNames) process.env[variable] = resolve(bin);
      for (const variable of depsNames) process.env[variable] = resolve(root);
    }
    await runFiles(files);
  }
}

await main(process.argv.slice(2));
