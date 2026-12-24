// tools/start.mjs and the files in deploy/production, without Docker.
// tests/production-image.mjs and tests/production-system.mjs need Docker and are run by hand.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { cleanEnv, complete, laterServices, newSystem, readCommand, settingsFrom, writeSettings } from "../tools/start.mjs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const compose = read("deploy/production/compose.yaml");
const dockerfile = read("deploy/production/Dockerfile").replace(/^#.*\n/gm, "");

function folder(t) {
  const made = mkdtempSync(join(tmpdir(), "souqak-start-"));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
}

test("the command takes only what it knows, and never an order to delete", () => {
  assert.deepEqual(readCommand(["up"]), { command: "up", name: "main", ports: undefined });
  assert.deepEqual(readCommand(["up", "--name", "second", "--ports", "3300"]), { command: "up", name: "second", ports: 3300 });
  for (const args of [[], ["remove"], ["down", "--volumes"], ["down", "-v"], ["down", "all"], ["up", "--name", "../x"],
    ["up", "--name", ""], ["up", "--ports", "80"], ["up", "--ports", "65530"], ["status", "--ports", "3300"]]) {
    assert.throws(() => readCommand(args), /^Error: Usage/, args.join(" "));
  }
  assert.doesNotMatch(read("tools/start.mjs").replace(/\/\/.*$/gm, ""), /--volumes|"-v"|volume", "(?:rm|prune)/);
});

test("the first start makes new secrets, and a later one keeps every setting", t => {
  const made = folder(t);
  const system = writeSettings(made, "main", 3200);
  assert.equal(system.SYSTEM_APP_PORT, "3200");
  assert.equal(system.SYSTEM_SIGN_IN_PORT, "3207");
  const secrets = Object.entries(system).filter(([, value]) => value.length === 64);
  assert.equal(secrets.length, 12);
  assert.equal(new Set(secrets.map(([, value]) => value)).size, 12);
  assert.notEqual(newSystem("main", 3200).SYSTEM_OWNER_PASSWORD, system.SYSTEM_OWNER_PASSWORD);

  const file = join(made, "app.env");
  const changed = readFileSync(file, "utf8")
    .replace(/^SOUQAK_DATABASE_URL=.*$/m, "SOUQAK_DATABASE_URL=postgresql://elsewhere.example/shop")
    .replace(/^SOUQAK_PAYMENT=.*$/m, "SOUQAK_PAYMENT=")
    .replace(/^SOUQAK_MAIL_FROM=.*\n/m, "").trimEnd();
  writeFileSync(file, changed);
  assert.deepEqual(writeSettings(made, "main", 4000), system);
  const now = parseEnv(readFileSync(file, "utf8"));
  assert.equal(now.SOUQAK_DATABASE_URL, "postgresql://elsewhere.example/shop");
  assert.equal(now.SOUQAK_PAYMENT, "");
  assert.equal(now.SOUQAK_MAIL_FROM, "no-reply@souqak.invalid");

  rmSync(join(made, "worker.env"));
  writeSettings(made, "main", 3200);
  assert.ok(parseEnv(readFileSync(join(made, "worker.env"), "utf8")).SOUQAK_WORKER_DATABASE_URL.includes(system.SYSTEM_WORKER_PASSWORD));
});

test("a name that a file has is not written twice", t => {
  const file = join(folder(t), "some.env");
  writeFileSync(file, "A=1");
  assert.deepEqual(complete(file, { A: "2", B: "3" }), { A: "1", B: "3" });
  assert.equal(readFileSync(file, "utf8"), "A=1\nB=3\n");
});

test("only the database's preparation gets the owner's login, and the app not the worker's", () => {
  const files = settingsFrom(newSystem("main", 3200));
  assert.ok(!Object.keys(files["app.env"]).some(name => /OWNER|WORKER/.test(name)));
  const users = file => compose.split(/\n(?=  [a-z-]+:\n)/).filter(part => part.includes(file)).map(part => /^  ([a-z-]+):/.exec(part)?.[1]);
  assert.deepEqual(users("/owner.env"), ["migrate"]);
  assert.deepEqual(users("/worker.env"), ["migrate", "worker"]);
});

test("every switch of access-switches.ts is open in the local system", () => {
  const app = settingsFrom(newSystem("main", 3200))["app.env"];
  const switches = [...read("lib/server/access-switches.ts").matchAll(/: "(SOUQAK_[A-Z_]+)"/g)].map(([, name]) => name);
  assert.ok(switches.length >= 7);
  for (const name of [...switches, "SOUQAK_MESSAGES"]) assert.equal(app[name], "1", name);
});

test("settings of the shell do not reach Compose", () => {
  assert.deepEqual(cleanEnv({ PATH: "x", SOUQAK_ORIGIN: "a", SYSTEM_APP_PORT: "1", COMPOSE_FILE: "b" }), { PATH: "x" });
});

test("every image is pinned by digest and every port is open on this computer only", () => {
  const images = [...compose.matchAll(/^    image: (.*)$/gm)].map(([, image]) => image).filter(image => !image.startsWith("${COMPOSE_PROJECT_NAME}-"));
  assert.equal(images.length, 4);
  for (const image of [...images, /^FROM (node:\S+)/m.exec(dockerfile)?.[1]]) assert.match(image, /^[a-z/]+:[\w.-]+@sha256:[0-9a-f]{64}$/);
  const ports = [...compose.matchAll(/^ {4}ports:\n((?: {6}.*\n)+)/gm)]
    .flatMap(([, lines]) => lines.split("\n").filter(line => /^ {6}- /.test(line)));
  assert.equal(ports.length, 8);
  for (const port of ports) assert.match(port, /^ {6}- "127\.0\.0\.1:/);
});

test("Compose has every service, and starts the later ones with the file that start.mjs waits for", () => {
  for (const name of ["app", "worker", "database", "storage", "scanner", "mailbox", "migrate"]) {
    assert.match(compose, new RegExp(`^  ${name}:$`, "m"));
  }
  for (const [service, file] of Object.entries(laterServices)) {
    const part = compose.split(`\n  ${service}:\n`)[1]?.split(/\n  [a-z-]+:\n/)[0] ?? "";
    assert.ok(part.includes(`command: ["node", "${file}"]`), service);
  }
});

test("the demo stays out of the image", () => {
  const ignore = read("deploy/production/Dockerfile.dockerignore").split("\n").filter(line => line && !line.startsWith("#"));
  assert.equal(ignore[0], "**");
  for (const line of ["public/review-gallery", "public/demo-app"]) assert.ok(ignore.indexOf(line) > ignore.indexOf("!public/**"), line);
  // "!tools" alone would let the whole folder in.
  assert.ok(!ignore.some(line => /^!tools(?:\/(?:\*.*|demo.*)?)?$/.test(line)));
  assert.doesNotMatch(dockerfile, /tools\/demo|npm run build/);
});

test("Git ignores the settings", () => {
  assert.match(read("deploy/production/.gitignore"), /^\/local\/$/m);
  assert.ok(existsSync(new URL("../deploy/production/postgres-init.sql", import.meta.url)));
});
