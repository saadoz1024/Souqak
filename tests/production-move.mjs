// A5: another database, storage and mail server are settings only. One system starts on its first set of servers,
// then only its env files change, and the same image works on a second set while the first one is stopped.
// Needs Docker, so it is run by hand:   node --test --test-reporter=spec tests/production-move.mjs
//
// It starts one image build, then at most 9 containers: network, database, storage, mailbox, app and worker, and the
// second database, storage and mailbox. NOT the virus scanner, which alone needs 3 to 4 GiB, and no test company:
// nobody uploads or pays here. It makes a system of its own (ports 3500 to 3507 and 3511) and removes only that one.
//
// Expected, besides the measured memory of every container:
//   changed: SOUQAK_DATABASE_URL SOUQAK_PAYMENTS_DATABASE_URL SOUQAK_S3_ENDPOINT SOUQAK_S3_BUCKET SOUQAK_S3_KEY
//     SOUQAK_S3_SECRET SOUQAK_SMTP_URL SOUQAK_SMS_URL SOUQAK_WORKER_DATABASE_URL SOUQAK_OWNER_DATABASE_URL
//   ✔ the first set works
//   ✔ only the env files change
//   ✔ everything works on the second set while the first one is stopped
//   ✔ back on the first set: its data is still there, and nothing of the second
//   tests 4, pass 4, fail 0, skipped 0
// Control: A5_KEEP=SOUQAK_SMTP_URL before the command leaves that one address as it was, like an address written into
// the code. Then the third test must be red. The same goes for SOUQAK_S3_ENDPOINT and SOUQAK_DATABASE_URL.
//
// Not covered, see T5.3: a database with TLS, a real S3 or mail company, moving the data, backup and restore.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { cleanEnv, writeSettings } from "../tools/start.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const name = "movetest";
const project = `souqak-system-${name}`;
const folder = `${root}deploy/production/local/${name}`;
const app = "http://127.0.0.1:3500";
const mailboxes = { first: "http://127.0.0.1:3505", second: "http://127.0.0.1:3511" };
const second = service => `${project}-second-${service}`;
const secret = () => randomBytes(32).toString("hex");

// Progress goes to the screen: held back, more than 1 MB of it (a slow download) would stop the command.
const docker = (...args) => execFileSync("docker", args, { cwd: root, env: cleanEnv(process.env), encoding: "utf8",
  timeout: 1_800_000, stdio: ["ignore", "pipe", "inherit"] }).trim();
const compose = (...args) => docker("compose", "--project-name", project, "--env-file", `${folder}/system.env`,
  "--file", "deploy/production/compose.yaml", ...args);
const look = (container, what) => docker("inspect", "--format", `{{${what}}}`, container);
const containers = (...services) => compose("ps", "--all", "--quiet", ...services).split("\n");

/** Looks again and again, because a server needs a moment. */
async function until(what, work) {
  let last;
  for (let tries = 0; tries < 60; tries += 1) {
    try {
      const found = await work();
      if (found) return found;
    } catch (error) { last = error; }
    await pause(1_000);
  }
  assert.fail(`Waited a minute for ${what}. ${last?.message.split("\n")[0] ?? ""}`);
}
const healthy = () => until("/api/health with 200", async () => (await fetch(`${app}/api/health`)).status === 200);

async function post(path, body) {
  const response = await fetch(app + path, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(30_000),
    headers: { Origin: app, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, result: (await response.json().catch(() => null))?.result };
}
const signIn = async ({ email, password }) => (await post("/api/account/sign-in", { email, password })).status;

const mailsTo = async (mailbox, { email }) =>
  (await (await fetch(`${mailbox}/api/v1/search?${new URLSearchParams({ query: `to:${email}` })}`)).json()).messages;

/** An invented person who registers with the code from this mailbox. */
async function newPerson(mailbox) {
  const person = { email: `move-${randomBytes(6).toString("hex")}@example.com`, password: `${randomBytes(18).toString("base64url")}-Aa1` };
  const { status, result } = await post("/api/account/register", person);
  assert.ok(status < 300, `Registering answered ${status}`);
  const [mail] = await until("the code by mail", async () => {
    const found = await mailsTo(mailbox, person);
    return found.length && found;
  });
  const { Text } = await (await fetch(`${mailbox}/api/v1/message/${mail.ID}`)).json();
  const code = /\b\d{8}\b/.exec(Text)?.[0];
  assert.ok(code, "The mail holds no code of 8 digits");
  const confirmed = await post("/api/account/register/confirm", { code, password: person.password, ticket: result.ticket });
  assert.ok(confirmed.status < 300, `Confirming answered ${confirmed.status}`);
  assert.ok(await signIn(person) < 300, "The new person cannot sign in");
  return person;
}

/** Writes (with `content`) and reads a file with the settings and the code of the running app. */
const file = (key, ...content) => compose("exec", "-T", "app", "node", "--input-type=module", "--eval", `
  import { readIntegrations } from "./lib/server/integrations.ts";
  // The app gives no storage without a scanner. Nobody asks this one.
  const { store } = readIntegrations({ ...process.env, SOUQAK_CLAMAV: "scanner:3310" }).files;
  const [, key, content] = process.argv;
  if (content) await store.put(key, Buffer.from(content));
  const found = await store.get(key);
  console.log(found ? await new Response(found.stream).text() : "nothing");`, key, ...content);

/** Gives settings that a file has another value, and returns their names. */
function change(name, values) {
  let text = readFileSync(`${folder}/${name}`, "utf8");
  for (const [setting, value] of Object.entries(values)) {
    const line = new RegExp(`^${setting}=.*$`, "gm");
    assert.equal(text.match(line)?.length, 1, `${setting} must stand in ${name} once`);
    text = text.replace(line, () => `${setting}=${value}`);
  }
  writeFileSync(`${folder}/${name}`, text);
  return Object.keys(values);
}

const people = {}, keys = { first: randomUUID(), second: randomUUID() }, firstFiles = {};
let mine = false, image;

before(() => {
  const old = docker("ps", "--all", "--quiet", "--filter", `name=${project}`)
    + docker("volume", "ls", "--quiet", "--filter", `label=com.docker.compose.project=${project}`);
  if (existsSync(folder) || old) throw new Error(`An earlier ${project} is still here. Look at it first.`);
  mine = true;
  writeSettings(folder, name, 3500);
  change("app.env", { SOUQAK_CLAMAV: "" });
});
after(() => {
  if (!mine) return;
  const left = ["database", "storage", "mailbox"].map(second).filter(one => docker("ps", "--all", "--quiet", "--filter", `name=${one}`));
  if (left.length) docker("rm", "--force", "--volumes", ...left);
  compose("down", "--volumes");
  rmSync(folder, { recursive: true, force: true });
});

test("the first set works", async () => {
  compose("build", "app");
  compose("up", "--detach", "--wait", "--wait-timeout", "300", "database", "storage", "mailbox");
  compose("run", "--rm", "migrate");
  compose("up", "--detach", "--no-build", "--wait", "--wait-timeout", "180", "app", "worker");
  await healthy();
  people.first = await newPerson(mailboxes.first);
  assert.equal(file(keys.first, "first"), "first");
  image = look(containers("app")[0], ".Image");
});

test("only the env files change", async () => {
  const password = { database: secret(), owner: secret(), app: secret(), worker: secret(), payments: secret() };
  const storage = { key: secret(), secret: secret() };
  // The same images as the first set, by the names that its containers have. The settings go in a file, because a
  // command that fails is shown with all its words.
  const run = (service, settings, options, ...command) => {
    const file = `${folder}/second-${service}.env`;
    writeFileSync(file, Object.entries(settings).map(pair => pair.join("=") + "\n").join(""), { mode: 0o600 });
    docker("run", "--detach", "--name", second(service), "--network", `${project}_default`, "--network-alias", `second-${service}`,
      "--env-file", file, ...options, look(containers(service)[0], ".Config.Image"), ...command);
  };
  run("database", { POSTGRES_PASSWORD: password.database, SYSTEM_OWNER_PASSWORD: password.owner,
    POSTGRES_INITDB_ARGS: "--auth-host=scram-sha-256" }, ["--volume", `${root}deploy/production/postgres-init.sql:/docker-entrypoint-initdb.d/souqak.sql:ro`]);
  run("storage", { ROOT_ACCESS_KEY: storage.key, ROOT_SECRET_KEY: storage.secret, VGW_REGION: "us-east-1" }, ["--entrypoint", "sh"],
    "-c", "mkdir -p /data/second && exec versitygw --port :7070 --health /health posix /data");
  run("mailbox", { MP_DISABLE_VERSION_CHECK: "true" }, ["--publish", "127.0.0.1:3511:8025"]);
  // As compose.yaml asks: over the network, because during the first start only the socket answers.
  await until("the second database", () => docker("exec", second("database"), "sh", "-c",
    "pg_isready -q -h 127.0.0.1 -U postgres -d souqak && psql -U postgres -d souqak -Atc 'SELECT 1'") === "1");
  await until("the second storage", () => docker("exec", second("storage"), "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:7070/health") === "");
  await until("the second mailbox", async () => (await fetch(`${mailboxes.second}/readyz`)).ok);

  // With the first set stopped, whatever still leads there fails.
  compose("stop", "app", "worker", "database", "storage", "mailbox");
  const login = (user, word) => `postgresql://${user}:${word}@second-database:5432/souqak?sslmode=disable`;
  const moved = {
    "app.env": {
      SOUQAK_DATABASE_URL: login("second_app", password.app),
      SOUQAK_PAYMENTS_DATABASE_URL: login("second_payments", password.payments),
      SOUQAK_S3_ENDPOINT: "http://second-storage:7070",
      SOUQAK_S3_BUCKET: "second",
      SOUQAK_S3_KEY: storage.key,
      SOUQAK_S3_SECRET: storage.secret,
      SOUQAK_SMTP_URL: "smtp://second-mailbox:1025",
      SOUQAK_SMS_URL: "http://second-mailbox:8025",
    },
    "worker.env": { SOUQAK_WORKER_DATABASE_URL: login("second_worker", password.worker) },
    "owner.env": { SOUQAK_OWNER_DATABASE_URL: login("souqak_owner", password.owner) },
  };
  const changed = Object.entries(moved).flatMap(([name, values]) => {
    firstFiles[name] = readFileSync(`${folder}/${name}`, "utf8");
    delete values[process.env.A5_KEEP];
    return change(name, values);
  });
  console.log(`changed: ${changed.join(" ")}`);
  compose("run", "--rm", "migrate");
  compose("up", "--detach", "--no-build", "--wait", "--wait-timeout", "180", "app", "worker");
  for (const container of containers("app", "worker")) assert.equal(look(container, ".Image"), image, "Another image runs");
});

test("everything works on the second set while the first one is stopped", async () => {
  for (const container of containers("database", "storage", "mailbox")) assert.equal(look(container, ".State.Running"), "false");
  await healthy();
  const refused = await signIn(people.first);
  assert.ok(refused >= 400 && refused < 500, `The person of the first database got ${refused}`);
  people.second = await newPerson(mailboxes.second);
  assert.equal(file(keys.second, "second"), "second");
  assert.equal(file(keys.first), "nothing");
  assert.ok(docker("exec", second("storage"), "ls", "/data/second").includes(keys.second), "The file is not in the second storage");
  assert.notEqual(docker("exec", second("database"), "psql", "-U", "postgres", "-d", "souqak", "-Atc",
    "SELECT count(*) FROM pg_stat_activity WHERE usename = 'second_worker'"), "0", "The worker is not on the second database");
  assert.equal(look(containers("worker")[0], ".RestartCount"), "0");
  console.log(docker("stats", "--no-stream", "--format", "memory: {{.Name}} {{.MemUsage}}"));
});

test("back on the first set: its data is still there, and nothing of the second", async () => {
  assert.ok(people.second, "The test before this one has to pass first");
  compose("stop", "app", "worker");
  for (const [name, text] of Object.entries(firstFiles)) writeFileSync(`${folder}/${name}`, text);
  compose("up", "--detach", "--wait", "--wait-timeout", "300", "database", "storage", "mailbox");
  compose("up", "--detach", "--no-build", "--wait", "--wait-timeout", "180", "app", "worker");
  await healthy();
  assert.ok(await signIn(people.first) < 300, "The first person is gone");
  const refused = await signIn(people.second);
  assert.ok(refused >= 400 && refused < 500, `The person of the second database got ${refused}`);
  assert.equal(file(keys.first), "first");
  assert.equal(file(keys.second), "nothing");
  assert.deepEqual(await mailsTo(mailboxes.first, people.second), []);
});
