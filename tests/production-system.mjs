// The whole system of tools/start.mjs on empty volumes. Needs Docker, tools/migrate.mjs and some minutes, so it is
// run by hand: node --test tests/production-system.mjs
// It makes a system of its own and removes only that one at the end.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const name = "systemtest";
const project = `souqak-system-${name}`;
const folder = `${root}deploy/production/local/${name}`;
const origin = "http://127.0.0.1:3400";
const docker = (...args) => execFileSync("docker", args, { cwd: root, encoding: "utf8", timeout: 120_000 }).trim();
const compose = (...args) => docker("compose", "--project-name", project, "--env-file", `${folder}/system.env`,
  "--file", "deploy/production/compose.yaml", ...args);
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

test("503 while the database is stopped, and 200 again after it", async () => {
  compose("stop", "database");
  assert.deepEqual(await health(503), { alive: true, ready: false });
  assert.equal((await fetch(origin + "/api/health?only=alive")).status, 200);
  compose("start", "database");
  await health(200);
});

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
