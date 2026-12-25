// The whole system of tools/start.mjs on empty volumes. Needs Docker, the worker, tools/migrate.mjs, the two test
// companies, lib/server/clamav.ts and some minutes, so it is run by hand: node --test tests/production-system.mjs
// It makes a system of its own and removes only that one at the end.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const name = "systemtest";
const project = `souqak-system-${name}`;
const folder = `${root}deploy/production/local/${name}`;
const origin = "http://127.0.0.1:3400";
const docker = (...args) => execFileSync("docker", args, { cwd: root, encoding: "utf8", timeout: 120_000 }).trim();
const inProject = (...args) => ["compose", "--project-name", project, "--env-file", `${folder}/system.env`,
  "--file", "deploy/production/compose.yaml", ...args];
const compose = (...args) => docker(...inProject(...args));
const start = (...args) => spawnSync(process.execPath, ["tools/start.mjs", ...args, "--name", name],
  { cwd: root, stdio: "inherit", timeout: 1_800_000 }).status;
const volumes = () => docker("volume", "ls", "--quiet", "--filter", `label=com.docker.compose.project=${project}`)
  .split("\n").filter(Boolean).sort();
const sql = text => compose("exec", "-T", "database", "psql", "-U", "postgres", "-d", "souqak", "-Atc", text);
let mine = false;

async function health(status) {
  let last;
  for (let tries = 0; tries < 30; tries += 1) {
    const response = await fetch(origin + "/api/health").catch(() => null);
    last = response?.status;
    if (last === status) return response.json();
    await pause(1_000);
  }
  assert.fail(`/api/health answers ${last}, not ${status}`);
}

before(() => {
  if (existsSync(folder) || volumes().length) throw new Error(`An earlier ${project} is still here. Look at it first.`);
  mine = true;
});
after(() => {
  if (!mine || !existsSync(`${folder}/system.env`)) return;
  compose("down", "--volumes");
  rmSync(folder, { recursive: true, force: true });
});

test("one command starts it on empty volumes", async () => {
  assert.equal(start("up", "--ports", "3400"), 0);
  assert.deepEqual(await health(200), { alive: true, ready: true });
});

test("everything that has a health check is healthy", () => {
  const states = Object.fromEntries(compose("ps", "--format", "{{.Service}} {{.Health}}").split("\n").map(line => line.trim().split(" ")));
  for (const name of ["database", "storage", "scanner", "mailbox", "app", "worker", "payment-company", "sign-in-company"]) {
    assert.equal(states[name], "healthy", name);
  }
});

test("the worker has everything it needs", () => {
  const said = compose("logs", "--no-log-prefix", "worker");
  assert.match(said, /^The worker runs: /m);
  assert.doesNotMatch(said, /Not connected|did not start/);
});

test("the database's health check notices that the database souqak is missing", () => {
  const [, command] = JSON.parse(docker("inspect", "--format", "{{json .Config.Healthcheck.Test}}", compose("ps", "--quiet", "database")));
  const status = text => spawnSync("docker", inProject("exec", "-T", "database", "sh", "-c", text), { cwd: root, timeout: 60_000 }).status;
  assert.equal(status(command), 0);
  assert.notEqual(status(command.replaceAll("-d souqak", "-d never_made")), 0);
});

test("the scanner refuses what it could not look into, and nothing else", async () => {
  // Without this one, a scanner that refuses everything would pass.
  assert.equal(await scan(pdf("BT ET")), "clean");
  // About 100 KB that grow to 110 MiB. ClamAV looks into 100 MiB at most.
  assert.equal(await scan(pdf(Buffer.alloc(110 * 1024 * 1024, " "))), "refused");
  assert.equal(await scan(pdf("BT ET", { locked: true })), "refused");
  assert.equal(await scan(lockedZip()), "refused");
});

test("a restart of the mailbox cuts nobody else off", async () => {
  compose("restart", "mailbox");
  await health(200);
});

test("up brings back a scanner whose program has ended", async () => {
  compose("exec", "-T", "scanner", "pkill", "clamd");
  const unhealthy = () => docker("ps", "--quiet", "--filter", `label=com.docker.compose.project=${project}`, "--filter", "health=unhealthy");
  // Three checks, 30 seconds apart.
  for (let tries = 0; !unhealthy(); tries += 1) {
    assert.ok(tries < 40, "The scanner is still called healthy");
    await pause(5_000);
  }
  assert.equal(start("up"), 0);
  assert.equal(await scan(pdf("BT ET")), "clean");
});

test("503 while the database is stopped, and 200 again after it", async () => {
  compose("stop", "database");
  assert.deepEqual(await health(503), { alive: true, ready: false });
  assert.equal((await fetch(origin + "/api/health?only=alive")).status, 200);
  compose("start", "database");
  await health(200);
});

/** Stops the worker as Cloud Run does, SIGTERM and 10 seconds later SIGKILL, while a job of it waits for an answer. Then starts it again. */
async function stopInTheMiddle() {
  const worker = compose("ps", "--quiet", "worker");
  const logs = () => { const { stdout, stderr } = spawnSync("docker", ["logs", worker], { encoding: "utf8", timeout: 60_000 }); return [stdout, stderr]; };
  // Its jobs ask every 3 seconds and keep their connection. So a database that falls silent now leaves one of them
  // waiting, for up to 20 seconds (worker-db.ts).
  for (let tries = 0; sql("SELECT count(*) FROM pg_stat_activity WHERE usename = 'souqak_worker' AND state_change > now() - interval '2 seconds'") === "0"; tries += 1) {
    assert.ok(tries < 60, "The worker asks the database nothing");
    await pause(500);
  }
  const before = logs();
  let seconds;
  compose("pause", "database");
  try {
    // Longer than the pauses of the two quickest jobs, 3 and 5 seconds: after a failure one of them pauses for longer.
    await pause(7_000);
    const asked = performance.now();
    docker("stop", "-t", "10", worker);
    seconds = (performance.now() - asked) / 1_000;
  } finally {
    compose("unpause", "database");
  }
  const code = Number(docker("inspect", "--format", "{{.State.ExitCode}}", worker));
  const said = logs().map((text, index) => text.slice(before[index].length)).join("");
  docker("start", worker);
  return { code, seconds, said };
}

async function endsBeforeTheKill(t) {
  const { code, seconds, said } = await stopInTheMiddle();
  t.diagnostic(`docker stop -t 10 on the worker: code ${code} after ${seconds.toFixed(1)} seconds`);
  // 137: it was killed.
  assert.equal(code, 0);
  // Without this line no job was waiting, and the stop would prove nothing.
  assert.match(said, /^The worker stopped in the middle of: /m);
}

test("the worker ends by itself after SIGTERM while a job hangs, before it is killed", endsBeforeTheKill);

test("the owner of the database is no superuser", () => {
  assert.equal(sql("SELECT rolsuper, rolcreaterole FROM pg_roles WHERE rolname = 'souqak_owner'"), "f|t");
});

test("down keeps data and settings, and up finds them again", async () => {
  sql("CREATE TABLE public.kept AS SELECT 42 AS number");
  const settings = readFileSync(`${folder}/system.env`, "utf8");
  const before = volumes();
  assert.equal(before.length, 4);
  assert.equal(start("down"), 0);
  assert.deepEqual(volumes(), before);
  assert.equal(await fetch(origin).then(() => "answers", () => "stopped"), "stopped");
  assert.equal(start("up"), 0);
  assert.equal(readFileSync(`${folder}/system.env`, "utf8"), settings);
  assert.equal(sql("SELECT number FROM public.kept"), "42");
  await health(200);
});

/** Asks the scanner in the way the app does. */
async function scan(file) {
  const { createClamav } = await import("../lib/server/clamav.ts");
  return createClamav({ address: "127.0.0.1:3403" }).scan(new Blob([file]).stream());
}

/** A PDF of one page that draws `content`. With `locked` it asks for a password that nobody knows. */
function pdf(content, { locked = false } = {}) {
  const hex = bytes => `<${randomBytes(bytes).toString("hex")}>`;
  const page = deflateSync(content);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>",
    Buffer.concat([Buffer.from(`<< /Length ${page.length} /Filter /FlateDecode >>\nstream\n`), page, Buffer.from("\nendstream")]),
    ...locked ? [`<< /Filter /Standard /V 2 /R 3 /Length 128 /P -44 /O ${hex(32)} /U ${hex(32)} >>`] : [],
  ];
  let file = Buffer.from("%PDF-1.7\n");
  const places = objects.map((object, index) => {
    const place = String(file.length).padStart(10, "0");
    file = Buffer.concat([file, Buffer.from(`${index + 1} 0 obj\n`), Buffer.from(object), Buffer.from("\nendobj\n")]);
    return `${place} 00000 n \n`;
  });
  const size = objects.length + 1;
  return Buffer.concat([file, Buffer.from(`xref\n0 ${size}\n0000000000 65535 f \n${places.join("")}trailer\n<< /Size ${size} /Root 1 0 R`
    + ` /ID [${hex(16)} ${hex(16)}]${locked ? " /Encrypt 5 0 R" : ""} >>\nstartxref\n${file.length}\n%%EOF\n`)]);
}

/** A ZIP with one file, encrypted with a password that nobody knows. */
function lockedZip() {
  const name = Buffer.from("letter.txt");
  // The encryption puts 12 bytes before the file's own.
  const data = randomBytes(12 + 40);
  const about = Buffer.alloc(26);
  about.writeUInt16LE(20, 0);
  // Bit 0: encrypted.
  about.writeUInt16LE(1, 2);
  about.writeUInt32LE(data.length, 14);
  about.writeUInt32LE(data.length - 12, 18);
  about.writeUInt16LE(name.length, 22);
  const local = Buffer.concat([Buffer.from("PK\x03\x04"), about, name, data]);
  const central = Buffer.concat([Buffer.from("PK\x01\x02\x14\x00"), about, Buffer.alloc(14), name]);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(1, 4);
  end.writeUInt16LE(1, 6);
  end.writeUInt32LE(central.length, 8);
  end.writeUInt32LE(local.length, 12);
  return Buffer.concat([local, central, Buffer.from("PK\x05\x06"), end]);
}
