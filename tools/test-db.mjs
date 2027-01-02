// Database tests: `npm run test:db`, and the "database" job in pr-checks.yml.
//
//   node tools/test-db.mjs [migrations] [embedded] [native] [app] [--shard=1/2] [--list]
//
// Test files are found by rule, so a new one needs no line added here:
//   embedded  tests/*.mjs that uses PGlite, the in-process PostgreSQL
//   native    tests/*-native.mjs, or tests/*.mjs that runs initdb itself or asks for a folder with pg
//             (both need PostgreSQL 17 and SOUQAK_PG_BIN)
//   app       the native suites that start the built app, so they also need `npm run build`
// Any other tests/*.mjs file fails the run until it is listed in leftOut with a reason. So does any
// other file under tests/ that looks like a test and that no job runs.
// *.test.mjs files are unit tests and run with the unit tests.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

const leftOut = {
  "basket-import-loopback.mjs": "needs a running local web server, except for its first case",
  "checkout-auth-fixture.mjs": "helper for local-cart-browser.mjs, no tests",
  "dashboard-service-fixture.mjs": "helper for dashboard-service.mjs, no tests",
  "discount-catalog-fixture.mjs": "browser check",
  "fac-007-launcher.mjs": "local launcher, no tests",
  "investor-conversations-stored-browser.mjs": "browser test, needs Chrome",
  "investor-watchlist-stored-browser.mjs": "browser test, needs a production build and Chrome",
  "local-cart-browser.mjs": "browser test",
  "local-conversation-replies-browser.mjs": "browser test, needs a production build and Chrome, requires no database",
  "local-storefront.mjs": "browser check function, no tests",
  "merchant-handover-tab.mjs": "browser test",
  "messages-denied.mjs": "browser test, needs `npm run build` and Chrome",
  "order-help-browser.mjs": "browser test, needs `npm run build` and Chrome",
  "order-review-loopback.mjs": "needs a running local web server, except for its first case",
  "ven-033-draft-edges.mjs": "browser test, needs `npm run build` and Chrome",
  "web-edge.mjs": "checks the built web server and Caddy, no database. The verify job runs it",
  "page-back-browser.mjs": "browser test, needs `npm run build`",
  "render-production.mjs": "checks a built web server, no database",
  "spec-catalog-browser.mjs": "browser test",
  "team-removal.mjs": "browser test",
  "merchant-pilot-compose.mjs": "needs the Docker CLI, which the PostgreSQL container has not",
  "recovery-rehearsal.mjs": "takes the PostgreSQL folder as an argument, default is the macOS arm64 path",
};

// Under tests/ but outside what the jobs run. *.spec.ts are the browser tests, run by hand.
const runElsewhere = /^(?:[^/]+\.test\.(?:ts|mjs)|e7\/[^/]+\.test\.ts|.*\.spec\.ts)$/;
const notRun = {
  "catalog-navigation.cjs": "browser check, needs Chrome",
};

const needsBuild = ["checkout-reservations-native.mjs", "merchant-appearance-smoke.mjs", "merchant-handover-http.mjs", "merchant-stock-rehearsal.mjs", "supplier-investor-sample-routes-native.mjs", "vendor-sample-routes-native.mjs"];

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

const usesPglite = source => /@electric-sql\/pglite/.test(source);

function fixturesOf(source) {
  return [...source.matchAll(/from "\.\/(fixtures\/[^"]+)"/g)].map(([, file]) => readFileSync(join("tests", file), "utf8"));
}

function findUnseen() {
  for (const entry of readdirSync("tests", { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative("tests", path).replaceAll("\\", "/");
    // Top-level .mjs files are sorted into a part below, or named in leftOut.
    if (/^[^/]+\.mjs$/.test(name) || runElsewhere.test(name) || Object.hasOwn(notRun, name)) continue;
    if (/(?:\.test|\.spec|-native)\.[cm]?[jt]sx?$/.test(name)
      || /\.[cm]?[jt]sx?$/.test(name) && /["']node:test["']/.test(readFileSync(path, "utf8").replace(/^import type .*$/gm, ""))) {
      fail(`No job runs tests/${name}. Move it to where one does, or name it with a reason in tools/test-db.mjs.`);
    }
  }
  for (const name of Object.keys(notRun)) {
    if (!existsSync(join("tests", name))) fail(`tools/test-db.mjs names tests/${name}, which is gone.`);
  }
}

function discover() {
  const found = { embedded: [], native: [], app: [] };
  const names = readdirSync("tests").filter(name => name.endsWith(".mjs") && !name.endsWith(".test.mjs"));
  for (const name of names.sort()) {
    if (Object.hasOwn(leftOut, name)) continue;
    const source = readFileSync(join("tests", name), "utf8");
    const native = needsBuild.includes(name) ? found.app : found.native;
    if (name.endsWith("-native.mjs")) native.push(`tests/${name}`);
    else if (usesPglite(source)) found.embedded.push(`tests/${name}`);
    else if (/\binitdb\b|_PG_DEPS\b/.test(source)) native.push(`tests/${name}`);
    else if (fixturesOf(source).some(usesPglite)) found.embedded.push(`tests/${name}`);
    else fail(`tests/${name} belongs to no database part. Make it use PGlite or PostgreSQL, `
      + "or list it in leftOut in tools/test-db.mjs with the reason.");
  }
  for (const name of Object.keys(leftOut)) {
    if (!existsSync(join("tests", name))) fail(`tools/test-db.mjs leaves out tests/${name}, which is gone.`);
  }
  for (const name of needsBuild) {
    if (!found.app.includes(`tests/${name}`)) fail(`tools/test-db.mjs expects the app suite tests/${name}.`);
  }
  findUnseen();
  return found;
}

// The same steps in the same order as the pilot: the migrations, with the fictional stores where
// db/pilot/migrations.json puts them, so a later migration meets rows.
function migrationSteps(files) {
  const steps = files.map(name => join("db/migrations", name));
  let pins;
  try {
    pins = JSON.parse(readFileSync("db/pilot/migrations.json", "utf8"));
  } catch {
    return steps; // The pilot list check reports it.
  }
  pins.forEach(([name, , kind], index) => {
    if (kind !== "fixture") return;
    const before = steps.indexOf(join("db/migrations", pins[index - 1]?.[0] ?? ""));
    steps.splice(before + 1, 0, join("db/pilot", name));
  });
  return steps;
}

// Objects that the session user made, not the migration owner.
const strayObjects = `SELECT name FROM (
    SELECT oid::regclass::text, relowner FROM pg_class UNION ALL
    SELECT oid::regprocedure::text, proowner FROM pg_proc UNION ALL
    SELECT nspname::text, nspowner FROM pg_namespace UNION ALL
    SELECT oid::regtype::text, typowner FROM pg_type) AS objects(name, owner)
  WHERE owner = 'sq_pilot_admin'::regrole ORDER BY name`;

// As tools/merchant-pilot-db.mjs does it: its own transaction around the body of each file.
const wrapper = /^((?:--[^\n]*\n|\n)*)BEGIN;\n([\s\S]*)\nCOMMIT;((?:\n(?:--[^\n]*)?)*\s*)$/;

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
    for (file of ["db/pilot/roles.sql", "db/pilot/app-roles.sql"])
      await db.exec(readFileSync(file, "utf8").replaceAll("souqak_merchant_pilot", "postgres"));
    // The pilot starts as an administrator and becomes the owner. Here the administrator is not a
    // superuser, so that no migration can reach one. Whatever it makes itself has the wrong owner.
    await db.exec(`CREATE ROLE sq_pilot_admin NOLOGIN; GRANT sq_pilot_owner TO sq_pilot_admin;
      SET SESSION AUTHORIZATION sq_pilot_admin`);
    for (file of migrationSteps(files)) {
      const match = readFileSync(file, "utf8").replaceAll("\r\n", "\n").match(wrapper);
      if (!match) throw new Error("It must start with BEGIN; and end with COMMIT;");
      await db.exec("BEGIN; SET LOCAL ROLE sq_pilot_owner");
      await db.exec(match[1] + match[2] + match[3]);
      const { rows: [{ role }] } = await db.query("SELECT current_user AS role");
      if (role !== "sq_pilot_owner") throw new Error(`It ends as the role ${role}. Go back to the role it started with`);
      await db.exec("COMMIT");
      const { rows } = await db.query(strayObjects);
      if (rows.length) throw new Error(`Not owned by sq_pilot_owner: ${rows.map(row => row.name).join(", ")}`);
    }
    console.log(`${files.length} migrations applied in order to an empty database, as sq_pilot_owner.`);
  } catch (error) {
    fail(`Migration failed: ${basename(file)}: ${error.message}`);
  } finally {
    await db.close();
  }
}

// A pilot database records positions and digests, so what main lists stays as it is. CI names the
// commit in SOUQAK_MAIN_REF, and then the comparison must happen.
function checkReleasedList() {
  const ref = process.env.SOUQAK_MAIN_REF;
  const shown = spawnSync("git", ["show", `${ref || "origin/main"}:db/pilot/migrations.json`], { encoding: "utf8" });
  if (shown.status !== 0) {
    if (ref) fail(`Cannot read the pilot list of ${ref}:\n${shown.stderr}`);
    else console.log("Pilot list NOT compared with main: origin/main is not here.");
    return;
  }
  const current = JSON.parse(readFileSync("db/pilot/migrations.json", "utf8"));
  const released = JSON.parse(shown.stdout);
  const changed = released.find((pin, index) => JSON.stringify(pin) !== JSON.stringify(current[index]));
  if (changed) {
    fail(`db/pilot/migrations.json changes or moves ${changed[0]}, which main lists. New migrations go after it.`);
  } else {
    console.log(`The ${released.length} entries that main lists are unchanged.`);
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
  // A suite that never ends would hold the job until GitHub stops it, without a name.
  const seconds = Number(process.env.SOUQAK_TEST_LIMIT_SECONDS ?? 420);
  const signal = AbortSignal.timeout(seconds * 1000);
  const counted = new Map();
  const skipped = new Set();
  const stream = run({ files: files.map(file => resolve(file)), concurrency, signal });
  // Cases and `describe` blocks both report here. The summaries count only the cases.
  const seen = event => {
    if (event.skip !== undefined || event.todo !== undefined) skipped.add(resolve(event.file ?? "."));
  };
  stream.on("test:pass", seen);
  stream.on("test:fail", event => {
    seen(event);
    if (event.todo === undefined) process.exitCode = 1;
  });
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
    else if (counts.skipped || counts.todo || skipped.has(resolve(file))) fail(`${file} has skipped or todo test cases.`);
  }
  console.log(`${total} tests in ${files.length} files.`);
  if (signal.aborted) fail(`Stopped after ${seconds} seconds. A file above without tests did not finish.`);
}

// The older suites start PostgreSQL on a Unix socket only.
function printNotOnWindows(files = []) {
  if (process.platform !== "win32") return;
  const names = files.filter(file => {
    const source = readFileSync(file, "utf8");
    const fixture = file.replace(/\.mjs$/, "-fixture.mjs");
    return fixture !== file && existsSync(fixture) ? /runDarwin/.test(source) && !/runWindows/.test(source)
      : source.includes("unix_socket_permissions") && !source.includes("win32");
  });
  if (names.length) console.log(`These cannot run on Windows: ${names.join(", ")}`);
}

async function main(args) {
  const list = args.includes("--list");
  const shardArg = args.find(arg => arg.startsWith("--shard="));
  const names = args.filter(arg => arg !== "--list" && arg !== shardArg);
  const all = ["migrations", "embedded", "native", "app"];
  const shard = shardArg?.match(/^--shard=([1-9])\/([1-9])$/);
  if (names.some(name => !all.includes(name)) || (shardArg && !shard)) {
    return fail("Usage: node tools/test-db.mjs [migrations] [embedded] [native] [app] [--shard=1/2] [--list]");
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
      printNotOnWindows(files);
      continue;
    }
    if (name === "migrations") {
      await migrate();
      checkPilotList();
      checkReleasedList();
      continue;
    }
    if (!files.length) {
      fail(`No ${name} database tests found.`);
      continue;
    }
    if (name === "native" || name === "app") {
      printNotOnWindows(files);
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
      // The PostgreSQL image sets PGDATA and others, which psql and pg would take over.
      for (const variable of Object.keys(process.env)) if (/^PG/i.test(variable)) delete process.env[variable];
      for (const variable of ["SOUQAK_PG_BIN", ...binNames]) process.env[variable] = resolve(bin);
      for (const variable of depsNames) process.env[variable] = resolve(root);
    }
    await runFiles(files);
  }
}

await main(process.argv.slice(2));
