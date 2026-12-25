// A5: another database, storage and mail server are settings only. One system starts on its first set of servers,
// then only its env files change, and the same image works on a second set while the first one is stopped.
// Needs Docker, so it is run by hand:   node --test --test-reporter=spec tests/production-move.mjs
// Only on the joined app: it needs tools/migrate.mjs and lib/server/.
//
// It starts one image build, then at most 10 containers: network, database, storage, mailbox, app and worker, a scanner
// that finds nothing, and the second database, storage and mailbox. NOT the real virus scanner, which alone needs 3 to
// 4 GiB, and no test company: nobody pays here. It makes a system of its own (ports 3500 to 3507 and 3511) and removes
// only that one, with its image. Docker's build cache stays.
// Killed halfway, it leaves things behind, and the next run refuses to start. These remove them:
//   docker rm --force --volumes $(docker ps --all --quiet --filter name=souqak-system-movetest)
//   docker volume rm $(docker volume ls --quiet --filter label=com.docker.compose.project=souqak-system-movetest)
//   docker network rm souqak-system-movetest_default
//   docker image rm souqak-system-movetest-app       and delete the folder deploy/production/local/movetest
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
// the code. Then the third test must be red. The same must happen with every other changed setting. The logins of the
// owner, the worker and the payments stop the second test already.
//
// Not covered, see T5.3: the real virus scanner, a database with TLS, a real S3 or mail company, moving the data,
// backup and restore.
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
const scanner = `${project}-test-scanner`;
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
  return { status: response.status, result: (await response.json().catch(() => null))?.result,
    cookie: response.headers.getSetCookie().map(one => one.split(";")[0]).join("; ") };
}
const signIn = ({ email, password }) => post("/api/account/sign-in", { email, password });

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
  const { status: entered, cookie } = await signIn(person);
  assert.ok(entered < 300 && cookie, "The new person cannot sign in");
  return { ...person, cookie };
}

/** One pixel. */
const picture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQqYgCAAGKAOcEpPhFAAAAAElFTkSuQmCC", "base64");

/** Stores it through the app, as somebody who applies for a store does. */
async function upload({ cookie }) {
  const response = await fetch(`${app}/api/files/mine/application-picture`, { method: "POST", signal: AbortSignal.timeout(30_000),
    headers: { Origin: app, Cookie: cookie, "X-Upload-Key": randomUUID(), "X-File-Name": "move.png" }, body: picture });
  const { result, error } = await response.json();
  assert.equal(response.status, 201, `The upload answered ${response.status} ${error ?? ""}`);
  return result.id;
}
const open = ({ cookie }, id) => fetch(`${app}/api/files/${id}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(30_000) });

/** The app gives a file only after the worker has read it from the storage too, for the scanner. */
async function assertPicture(person, id) {
  const response = await until("the picture", async () => {
    const answer = await open(person, id);
    return answer.ok && answer;
  });
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(picture), "Another picture came back");
}

/** Runs code of the app in its container, with the settings that it has there. */
const inside = code => compose("exec", "-T", "app", "node", "--input-type=module", "--eval", code);
const paymentsLogin = () => inside(`
  import { paymentsDatabase } from "./lib/server/worker-db.ts";
  const { rows } = await (await paymentsDatabase()).query("SELECT session_user AS login");
  console.log(rows[0].login);
  process.exit();`);
const sendSms = () => inside(`
  import { readIntegrations } from "./lib/server/integrations.ts";
  await readIntegrations(process.env).sms.send("+966500000000", "A test");`);
const smsIn = async mailbox => (await mailsTo(mailbox, { email: "966500000000@sms.souqak.invalid" })).length;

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

const people = {}, pictures = {}, firstFiles = {};
let mine = false, image;

before(() => {
  const old = docker("ps", "--all", "--quiet", "--filter", `name=${project}`)
    + docker("volume", "ls", "--quiet", "--filter", `label=com.docker.compose.project=${project}`);
  if (existsSync(folder) || old) throw new Error(`An earlier ${project} is still here. Look at it first.`);
  mine = true;
  writeSettings(folder, name, 3500);
  change("app.env", { SOUQAK_CLAMAV: "test-scanner:3310" });
});
after(() => {
  if (!mine) return;
  const left = [...["database", "storage", "mailbox"].map(second), scanner]
    .filter(one => docker("ps", "--all", "--quiet", "--filter", `name=${one}`));
  if (left.length) docker("rm", "--force", "--volumes", ...left);
  compose("down", "--volumes");
  if (docker("image", "ls", "--quiet", `${project}-app`)) docker("image", "rm", `${project}-app`);
  rmSync(folder, { recursive: true, force: true });
});

test("the first set works", async () => {
  compose("build", "app");
  compose("up", "--detach", "--wait", "--wait-timeout", "300", "database", "storage", "mailbox");
  // The app takes no files without a scanner. This one finds nothing, in the words of ClamAV.
  docker("run", "--detach", "--name", scanner, "--network", `${project}_default`, "--network-alias", "test-scanner",
    "--entrypoint", "node", `${project}-app`, "--eval", `require("node:net").createServer(socket => socket
      .on("data", part => { if (part.subarray(-4).equals(Buffer.alloc(4))) socket.end("stream: OK\\0"); })
      .on("error", () => {})).listen(3310)`);
  compose("run", "--rm", "migrate");
  compose("up", "--detach", "--no-build", "--wait", "--wait-timeout", "180", "app", "worker");
  await healthy();
  people.first = await newPerson(mailboxes.first);
  pictures.first = await upload(people.first);
  await assertPicture(people.first, pictures.first);
  assert.equal(paymentsLogin(), "souqak_payments");
  sendSms();
  assert.equal(await smsIn(mailboxes.first), 1);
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
  assert.equal((await signIn(people.first)).status, 401, "The second database knows the first person");
  people.second = await newPerson(mailboxes.second);
  pictures.second = await upload(people.second);
  await assertPicture(people.second, pictures.second);
  assert.equal(docker("exec", second("storage"), "ls", "/data/second").split("\n").filter(Boolean).length, 1,
    "The second storage must hold this one file");
  assert.equal((await open(people.second, pictures.first)).status, 404);
  assert.equal(paymentsLogin(), "second_payments");
  sendSms();
  assert.equal(await smsIn(mailboxes.second), 1, "The SMS is not in the second mailbox");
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
  const first = await signIn(people.first);
  assert.ok(first.status < 300, "The first person is gone");
  assert.equal((await signIn(people.second)).status, 401, "The first database knows the second person");
  await assertPicture(first, pictures.first);
  assert.equal((await open(first, pictures.second)).status, 404);
  assert.equal(paymentsLogin(), "souqak_payments");
  assert.equal(await smsIn(mailboxes.first), 1, "The SMS of the second set is in the first mailbox");
  assert.deepEqual(await mailsTo(mailboxes.first, people.second), []);
});
