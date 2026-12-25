// tools/start.mjs and the files in deploy/production, without Docker.
// tests/production-image.mjs and tests/production-system.mjs need Docker and are run by hand.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { cleanEnv, complete, main, newSystem, readCommand, settingsFrom, writeSettings } from "../tools/start.mjs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const compose = read("deploy/production/compose.yaml");
const dockerfile = read("deploy/production/Dockerfile").replace(/^#.*\n/gm, "");
const ignore = read("deploy/production/Dockerfile.dockerignore").split("\n").filter(line => line && !line.startsWith("#"));

const services = [...compose.split(/^volumes:$/m)[0].matchAll(/^  ([a-z-]+):$/gm)].map(([, name]) => name);
/** The part of one service in compose.yaml, without comments. */
const service = name => compose.replace(/^ *#.*\n/gm, "").split(`\n  ${name}:\n`)[1]?.split(/^(?:  )?[a-z-]+:$/m)[0] ?? "";

/** Whether a file reaches the builder, by Docker's rules: the last line that fits it or a folder above it decides. */
function reaches(file) {
  const parts = file.split("/");
  const paths = parts.map((_, index) => parts.slice(0, index + 1).join("/"));
  const signs = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" };
  const last = ignore.findLast(line => {
    const pattern = line.replace("!", "").split(/(\*\*\/|\*\*|\*|\?)/).map(part => signs[part] ?? RegExp.escape(part)).join("");
    return paths.some(path => new RegExp(`^${pattern}$`).test(path));
  });
  return last === undefined || last.startsWith("!");
}

/** main() of start.mjs with a pretended Docker. `answer` is what Docker prints when start.mjs asks it something. */
async function run(local, args, answer = () => "", { calls = [], fails = () => false } = {}) {
  const said = [];
  const code = await main(args, {
    local,
    docker(call) {
      calls.push(call.join(" "));
      return { ok: !fails(call.join(" ")), text: answer(call.join(" ")) };
    },
    health: async () => ({ alive: true, ready: true }),
    say: line => said.push(line),
  });
  return { code, calls, said: said.join("\n") };
}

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
  assert.equal(secrets.length, 14);
  assert.equal(new Set(secrets.map(([, value]) => value)).size, 14);
  assert.notEqual(newSystem("main", 3200).SYSTEM_OWNER_PASSWORD, system.SYSTEM_OWNER_PASSWORD);

  const file = join(made, "app.env");
  const changed = readFileSync(file, "utf8")
    .replace(/^SOUQAK_DATABASE_URL=.*$/m, "SOUQAK_DATABASE_URL=postgresql://elsewhere.example/shop")
    // How a block is switched off: every setting of it empty.
    .replace(/^(SOUQAK_PAYMENT(?:_\w+)?)=.*$/gm, "$1=")
    .replace(/^SOUQAK_MAIL_FROM=.*\n/m, "").trimEnd();
  writeFileSync(file, changed);
  assert.deepEqual(writeSettings(made, "main", 4000), system);
  const now = parseEnv(readFileSync(file, "utf8"));
  assert.equal(now.SOUQAK_DATABASE_URL, "postgresql://elsewhere.example/shop");
  for (const name of ["", "_URL", "_KEY", "_NOTICE_SECRET"]) assert.equal(now[`SOUQAK_PAYMENT${name}`], "", name);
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
  const users = file => services.filter(name => service(name).includes(file));
  assert.deepEqual(users("/owner.env"), ["migrate"]);
  assert.deepEqual(users("/worker.env"), ["migrate", "worker"]);
});

test("every switch of access-switches.ts is open in the local system", () => {
  const app = settingsFrom(newSystem("main", 3200))["app.env"];
  const switches = [...read("lib/server/access-switches.ts").matchAll(/: "(SOUQAK_[A-Z_]+)"/g)].map(([, name]) => name);
  assert.ok(switches.length >= 7);
  for (const name of [...switches, "SOUQAK_MESSAGES"]) assert.equal(app[name], "1", name);
});

const connections = new URL("../lib/server/integrations.ts", import.meta.url);
test("the first start fills every connection but the map", { skip: !existsSync(connections) && "comes with the join" }, async () => {
  const { readIntegrations } = await import(connections.href);
  const { states } = readIntegrations(settingsFrom(newSystem("main", 3200))["app.env"]);
  assert.deepEqual(Object.keys(states).filter(name => states[name] === "off"), ["map"]);
});

test("the key for digital codes is 32 bytes in base64, and follows from system.env", () => {
  const system = newSystem("main", 3200);
  const key = settingsFrom(system)["app.env"].SOUQAK_CODES_KEY;
  assert.match(key, /^[A-Za-z0-9+/]{43}=$/);
  assert.equal(Buffer.from(key, "base64").toString("hex"), system.SYSTEM_CODES_KEY);
});

const example = "deploy/production/env.example";
test("env.example names every setting of the local files", { skip: !existsSync(new URL("../" + example, import.meta.url)) && "comes with the join" }, () => {
  const named = Object.keys(parseEnv(read(example)));
  const used = Object.values(settingsFrom(newSystem("main", 3200))).flatMap(Object.keys);
  assert.deepEqual(used.filter(name => !named.includes(name)), []);
});

test("settings of the shell do not reach Compose", () => {
  assert.deepEqual(cleanEnv({ PATH: "x", SOUQAK_ORIGIN: "a", SYSTEM_APP_PORT: "1", COMPOSE_FILE: "b" }), { PATH: "x" });
});

test("every image is pinned by digest and every port is open on this computer only", () => {
  const images = [...compose.matchAll(/^    image: (.*)$/gm)].map(([, image]) => image).filter(image => !image.startsWith("${COMPOSE_PROJECT_NAME}-"));
  assert.equal(images.length, 5);
  for (const image of [...images, /^FROM (node:\S+)/m.exec(dockerfile)?.[1]]) assert.match(image, /^[a-z/]+:[\w.-]+@sha256:[0-9a-f]{64}$/);
  const ports = [...compose.matchAll(/^ {4}ports:\n((?: {6}.*\n)+)/gm)]
    .flatMap(([, lines]) => lines.split("\n").filter(line => /^ {6}- /.test(line)));
  assert.equal(ports.length, 8);
  for (const port of ports) assert.match(port, /^ {6}- "127\.0\.0\.1:/);
});

test("a file that the scanner could not look into is not clean, and its daily update needs no second set of signatures", () => {
  const settings = Object.fromEntries([...service("scanner").matchAll(/^      CLAMD_CONF_(\w+): "(\w+)"$/gm)].map(([, name, value]) => [name, value]));
  assert.deepEqual(settings, { AlertExceedsMax: "yes", AlertEncryptedDoc: "yes", AlertEncryptedArchive: "yes", ConcurrentDatabaseReload: "no" });
});

test("an unhealthy scanner is restarted before anything waits for it, and a healthy one is left alone", async t => {
  const ill = await run(folder(t), ["up"], call => call.includes("service=scanner") && call.includes("health=unhealthy") ? "4f1d" : "");
  const restart = ill.calls.findIndex(call => call.endsWith(" restart scanner"));
  assert.ok(restart > 0 && restart < ill.calls.findIndex(call => call.includes(" up --detach ")), ill.calls.join("\n"));
  assert.ok(ill.calls.some(call => call.startsWith("ps ") && call.includes("project=souqak-system-main ")));
  const well = await run(folder(t), ["up"]);
  assert.ok(!well.calls.some(call => call.includes("restart")));
  assert.equal(well.code, 0);
  // As long as start.mjs waits: the image's 6 minutes can be too short for the first download.
  assert.match(service("scanner"), /^    healthcheck:\n      start_period: 15m$/m);
  assert.ok(well.calls.some(call => call.includes(`--wait-timeout ${15 * 60} `) && call.endsWith(" scanner mailbox")));
});

test("the database is healthy only with the database souqak in it", () => {
  assert.match(service("database"), /test: \["CMD-SHELL", "pg_isready -h 127\.0\.0\.1 [^"]*&& psql -U postgres -d souqak -c 'SELECT 1'"\]/);
});

test("whatever people or --wait rely on has a health check", () => {
  for (const name of ["app", "payment-company", "sign-in-company"]) assert.match(service(name), /^    healthcheck: *(?:&[a-z-]+|\*[a-z-]+)?$/m, name);
  assert.match(service("payment-company"), /process\.env\.PORT\+'\/health'/);
});

test("only a service that does nothing else owns the shared network", () => {
  assert.deepEqual(services.filter(name => service(name).includes("network_mode:")), ["mailbox", "app", "worker", "payment-company", "sign-in-company"]);
  assert.deepEqual(new Set([...compose.matchAll(/^    network_mode: (.*)$/gm)].map(([, mode]) => mode)), new Set(["service:network"]));
  assert.match(service("network"), /^    entrypoint: \["sleep", "infinity"\]$/m);
  assert.equal(/^    image: (.*)$/m.exec(service("network"))?.[1], /^FROM (node:\S+)/m.exec(dockerfile)?.[1]);
});

test("down keeps the data, and says which command would delete it", async t => {
  const local = folder(t);
  await run(local, ["up"]);
  const { calls, said } = await run(local, ["down"]);
  assert.ok(calls.at(-1).endsWith(" down"));
  assert.match(said, /docker volume prune --all/);
});

test("one command starts the servers, then prepares the database, then starts the app and the worker", async t => {
  const local = folder(t);
  const { calls, said } = await run(local, ["up"]);
  const place = end => calls.findIndex(call => call.endsWith(end));
  const order = [place(" build app payment-company sign-in-company"), place(" database storage scanner mailbox"),
    place(" run --rm migrate"), place(" app worker payment-company sign-in-company")];
  assert.deepEqual(order, order.toSorted((one, other) => one - other), calls.join("\n"));
  assert.ok(order[0] > 0, calls.join("\n"));
  for (const index of [order[1], order[3]]) assert.match(calls[index], / up --detach .*--wait /);

  const app = parseEnv(readFileSync(join(local, "main", "app.env"), "utf8"));
  const system = parseEnv(readFileSync(join(local, "main", "system.env"), "utf8"));
  for (const secret of [app.SOUQAK_CODES_KEY, ...Object.values(system).filter(value => value.length === 64)]) {
    assert.ok(!`${calls.join("\n")}\n${said}`.includes(secret));
  }
});

test("neither the app nor the worker starts on a database that could not be prepared", async t => {
  const calls = [];
  await assert.rejects(run(folder(t), ["up"], undefined, { calls, fails: call => call.endsWith(" run --rm migrate") }),
    /This step failed: Preparing the database/);
  assert.ok(calls.at(-1).endsWith(" run --rm migrate"));
});

test("a later start stops the old app and worker before it changes the database, and the first one stops nothing", async t => {
  const local = folder(t);
  const first = await run(local, ["up"]);
  assert.ok(!first.calls.some(call => call.includes(" stop ")), first.calls.join("\n"));

  const { calls } = await run(local, ["up"]);
  const place = end => calls.findIndex(call => call.endsWith(end));
  const order = [place(" database storage scanner mailbox"), place(" stop app worker"), place(" run --rm migrate"),
    place(" app worker payment-company sign-in-company")];
  assert.ok(order[0] > 0, calls.join("\n"));
  assert.deepEqual(order, order.toSorted((one, other) => one - other), calls.join("\n"));
  assert.equal(new Set(order).size, 4, calls.join("\n"));

  // While they cannot be stopped nothing changes the database, and after a failed change nothing starts them.
  for (const end of [" stop app worker", " run --rm migrate"]) {
    const until = [];
    await assert.rejects(run(local, ["up"], undefined, { calls: until, fails: call => call.endsWith(end) }), /This step failed: /);
    assert.ok(until.at(-1).endsWith(end), until.join("\n"));
  }
});

test("Compose has every service, and starts again whatever ends by itself", () => {
  assert.deepEqual(services, ["network", "database", "storage", "scanner", "mailbox", "migrate", "app", "worker",
    "payment-company", "sign-in-company"]);
  assert.deepEqual(services.filter(name => !/^    restart: unless-stopped$/m.test(service(name))), ["migrate"]);
  for (const [name, file] of [["migrate", "migrate"], ["worker", "worker"], ["payment-company", "test-payment-company"],
    ["sign-in-company", "test-sign-in-company"]]) {
    assert.ok(service(name).includes(`command: ["node", "tools/${file}.mjs"]`), name);
  }
  // A worker that ends at once must not count as started: the first check comes after the interval.
  assert.match(service("worker"), /^    healthcheck:\n      test: \["CMD", "true"\]\n      interval: 10s$/m);
});

test("the image gets what it needs, and no demo or sample data", () => {
  for (const file of ["package-lock.json", "next.config.ts", "app/layout.tsx", "lib/server/db.ts", "public/design/logo.svg", "db/pilot/migrations.json",
    "db/pilot/roles.sql", "db/migrations/one.sql", "tools/migrate.mjs", "deploy/production/stop.mjs"]) assert.ok(reaches(file), file);
  for (const file of ["public/review-gallery/index.html", "public/demo-app/index.html", "tools/demo/build.mjs", "tests/health.test.ts", ".env", "README.md",
    "db/pilot/2026-12-20-fictional-stores.sql", "db/pilot/2026-12-21-synthetic-order-reads.sql", "deploy/production/local/main/owner.env"]) assert.ok(!reaches(file), file);
  assert.doesNotMatch(dockerfile, /tools\/demo|npm run build/);
});

test("what Git ignores as a credential does not reach the image either", () => {
  const names = read(".gitignore").split("# Local tools and credentials\n")[1].split("\n\n")[0].split("\n").filter(line => !line.startsWith("!"));
  assert.ok(names.length > 15);
  for (const name of names) {
    const file = name.replace("*", "some").replace(/\/$/, "/file");
    for (const place of ["lib/server/", "db/", "public/"]) assert.ok(!reaches(place + file), place + file);
  }
});

test("a builder that copies the demo or sample data all the same is stopped", { skip: spawnSync("sh", ["-c", "true"]).error && "no sh here" }, t => {
  const check = /^RUN (for name in public\/review-gallery(?:.*\\\n)*.*)$/m.exec(dockerfile.split(/^FROM base AS runtime$/m)[1] ?? "")?.[1] ?? "";
  const build = (...files) => {
    const made = folder(t);
    for (const file of ["public/design/logo.svg", "db/pilot/roles.sql", ...files]) {
      mkdirSync(join(made, file, ".."), { recursive: true });
      writeFileSync(join(made, file), "");
    }
    return spawnSync("sh", ["-c", check.replaceAll("\\\n", "")], { cwd: made, encoding: "utf8" });
  };
  assert.equal(build().status, 0);
  for (const file of ["public/review-gallery/index.html", "public/demo-app/index.html", "db/pilot/2026-12-20-fictional-stores.sql"]) {
    const { status, stderr } = build(file);
    assert.equal(status, 1, file);
    assert.match(stderr, /must not be in the product image/);
  }
});

test("the image's test asks for every page and address that is only for demos and tests", () => {
  const asked = read("tests/production-image.mjs");
  const routes = globSync("app/**/{page,route}.{ts,tsx}", { cwd: new URL("../", import.meta.url) })
    .map(file => file.replaceAll("\\", "/").replace(/^app|\/\([^)]*\)|\/(?:page|route)\.tsx?$/g, ""))
    .filter(route => /\b(?:demo|test|local|preview)\b/.test(route));
  // Without this, a search that finds nothing would pass.
  assert.ok(routes.length);
  for (const route of routes) {
    const [start, parameter] = route.split("[");
    assert.ok(asked.includes(`"${start}${parameter ? "" : '"'}`), `tests/production-image.mjs does not ask for ${route}`);
  }
});

test("the app ends within Cloud Run's 10 seconds, even with a request that never ends", async t => {
  assert.match(dockerfile, /^CMD \["node", "--import", "\.\/stop\.mjs", "node_modules\/next\/dist\/bin\/next", "start"/m);
  for (const name of ["app", "worker"]) assert.match(service(name), /^    stop_grace_period: 10s$/m);
  // It ends as Next does: only when every request has its answer. Windows has no SIGTERM, so there it is told.
  const app = `
    import { createServer } from "node:http";
    import { connect } from "node:net";
    const server = createServer(() => process.send("asked"));
    process.on("SIGTERM", () => server.close(() => process.exit(143)));
    process.on("message", () => process.emit("SIGTERM", "SIGTERM"));
    server.listen(0, "127.0.0.1", () => {
      const socket = connect(server.address().port, "127.0.0.1", () => socket.write("GET / HTTP/1.1\\r\\nHost: x\\r\\n\\r\\n"));
    });`;
  // A clock that runs 40 times as fast, and says how long it was set for.
  const fast = `const real = setTimeout; globalThis.setTimeout = (work, ms) => { console.log("clock " + ms); return real(work, ms / 40); };`;
  const child = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(fast)}`,
    "--import", new URL("../deploy/production/stop.mjs", import.meta.url).href, "--input-type=module", "--eval", app],
  { stdio: ["ignore", "pipe", "pipe", "ipc"] });
  t.after(() => child.kill("SIGKILL"));
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", part => { said += part; });
  await Promise.race([once(child, "message"), once(child, "close").then(() => assert.fail(said))]);
  if (process.platform === "win32") child.send("stop");
  else child.kill("SIGTERM");
  const [code] = await once(child, "close", { signal: AbortSignal.timeout(5_000) });
  assert.equal(code, 143);
  const limit = Number(/^clock (\d+)$/m.exec(said)?.[1]);
  assert.ok(limit >= 5_000 && limit <= 9_000, said);
  assert.match(said, /connection was still open/);
});

test("Git ignores the settings", () => {
  assert.match(read("deploy/production/.gitignore"), /^\/local\/$/m);
  assert.ok(existsSync(new URL("../deploy/production/postgres-init.sql", import.meta.url)));
});
