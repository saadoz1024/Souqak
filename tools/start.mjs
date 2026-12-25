// The one command for the whole system on this computer. It needs Docker, and nothing else.
//
//   node tools/start.mjs up       builds and starts everything, and prepares the database
//   node tools/start.mjs status   what runs, and whether people can use the app
//   node tools/start.mjs down     stops everything. The data stays
//
//   --name second    another system beside the first, with its own data and settings. Without it: main
//   --ports 3300     the first of its eight ports. Only on the first start. Without it: 3200
//
// The first start writes deploy/production/local/<name>/, which Git ignores. Later starts only add what is
// missing there, so a changed setting stays changed. To switch something off, empty every setting of it, such as
// all that start with SOUQAK_PAYMENT: a half-filled block stops the app. Only SOUQAK_CLAMAV and SOUQAK_DELIVERY
// are a block each.
//   app.env      everything the app needs: another database, storage, mail server or company goes in here
//   worker.env   the worker's own database login
//   owner.env    the login that prepares the database
//   system.env   ports and passwords of the servers in compose.yaml. Keep it: the volumes only open with it
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const production = join(root, "deploy", "production");

const portNames = ["APP", "DATABASE", "STORAGE", "SCANNER", "SMTP", "MAIL", "PAYMENT", "SIGN_IN"];
const secretNames = ["DATABASE_PASSWORD", "OWNER_PASSWORD", "APP_PASSWORD", "WORKER_PASSWORD", "PAYMENTS_PASSWORD",
  "TWO_STEP_KEY", "STORAGE_KEY", "STORAGE_SECRET", "PAYMENT_KEY", "PAYMENT_NOTICE_SECRET", "GOOGLE_SECRET", "APPLE_SECRET"];

/** Services whose program another task still writes. Until the file is there, they are left out. */
export const laterServices = {
  "worker": "tools/worker.mjs",
  "payment-company": "tools/test-payment-company.mjs",
  "sign-in-company": "tools/test-sign-in-company.mjs",
};
const servers = ["database", "storage", "scanner", "mailbox"];

/** What system.env says on the first start. */
export function newSystem(name, firstPort) {
  return {
    SYSTEM_NAME: name,
    ...Object.fromEntries(portNames.map((port, index) => [`SYSTEM_${port}_PORT`, String(firstPort + index)])),
    ...Object.fromEntries(secretNames.map(secret => [`SYSTEM_${secret}`, randomBytes(32).toString("hex")])),
  };
}

/** The other files follow from system.env, so one that got lost can be written again. */
export function settingsFrom(system) {
  const here = port => `http://127.0.0.1:${system[`SYSTEM_${port}_PORT`]}`;
  // Inside Docker's own network, therefore without encryption.
  const login = (user, password) =>
    `postgresql://${user}:${system[`SYSTEM_${password}_PASSWORD`]}@database:5432/souqak?sslmode=disable`;
  return {
    "app.env": {
      SOUQAK_ORIGIN: here("APP"),
      SOUQAK_DATABASE_URL: login("souqak_app", "APP"),
      SOUQAK_PAYMENTS_DATABASE_URL: login("souqak_payments", "PAYMENTS"),
      SOUQAK_TWO_STEP_KEY: system.SYSTEM_TWO_STEP_KEY,
      SOUQAK_CODE_DIGITS: "8",
      SOUQAK_PASSWORD_LENGTH: "12",
      // Open here only. On every other server each of these waits for its owner's yes.
      SOUQAK_PUBLIC_STORES: "1",
      SOUQAK_PUBLIC_SALES: "1",
      SOUQAK_CUSTOMER_LISTS: "1",
      SOUQAK_INVESTOR_FIGURES: "1",
      SOUQAK_RETURN_PHOTOS: "1",
      SOUQAK_SUPPLIER_PICTURES: "1",
      SOUQAK_REGISTRATION: "1",
      SOUQAK_SERVICES: "1",
      SOUQAK_AFFILIATES: "1",
      SOUQAK_BOOKING: "1",
      SOUQAK_MESSAGES: "1",
      SOUQAK_S3_ENDPOINT: "http://storage:7070",
      SOUQAK_S3_REGION: "us-east-1",
      SOUQAK_S3_BUCKET: "souqak",
      SOUQAK_S3_KEY: system.SYSTEM_STORAGE_KEY,
      SOUQAK_S3_SECRET: system.SYSTEM_STORAGE_SECRET,
      SOUQAK_CLAMAV: "scanner:3310",
      SOUQAK_SMTP_URL: `smtp://127.0.0.1:${system.SYSTEM_SMTP_PORT}`,
      SOUQAK_MAIL_FROM: "no-reply@souqak.invalid",
      SOUQAK_SMS: "test",
      SOUQAK_SMS_URL: here("MAIL"),
      SOUQAK_PAYMENT: "test",
      SOUQAK_PAYMENT_URL: here("PAYMENT"),
      SOUQAK_PAYMENT_KEY: system.SYSTEM_PAYMENT_KEY,
      SOUQAK_PAYMENT_NOTICE_SECRET: system.SYSTEM_PAYMENT_NOTICE_SECRET,
      SOUQAK_DELIVERY: "test",
      SOUQAK_OIDC_GOOGLE_ISSUER: here("SIGN_IN") + "/google",
      SOUQAK_OIDC_GOOGLE_CLIENT_ID: "souqak-test-google",
      SOUQAK_OIDC_GOOGLE_CLIENT_SECRET: system.SYSTEM_GOOGLE_SECRET,
      SOUQAK_OIDC_APPLE_ISSUER: here("SIGN_IN") + "/apple",
      SOUQAK_OIDC_APPLE_CLIENT_ID: "souqak-test-apple",
      SOUQAK_OIDC_APPLE_CLIENT_SECRET: system.SYSTEM_APPLE_SECRET,
    },
    "worker.env": { SOUQAK_WORKER_DATABASE_URL: login("souqak_worker", "WORKER") },
    "owner.env": { SOUQAK_OWNER_DATABASE_URL: login("souqak_owner", "OWNER") },
  };
}

/** Adds the names that a file does not have yet, and never changes one it has. Returns all of them. */
export function complete(file, wanted) {
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const present = parseEnv(text);
  const added = Object.entries(wanted).filter(([name]) => !Object.hasOwn(present, name));
  if (added.length) {
    const lines = added.map(([name, value]) => `${name}=${value}\n`).join("");
    appendFileSync(file, (text && !text.endsWith("\n") ? "\n" : "") + lines, { mode: 0o600 });
  }
  return { ...Object.fromEntries(added), ...present };
}

export function writeSettings(folder, name, firstPort) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const system = complete(join(folder, "system.env"), newSystem(name, firstPort));
  for (const [file, wanted] of Object.entries(settingsFrom(system))) complete(join(folder, file), wanted);
  return system;
}

export function readCommand(args) {
  const usage = "Usage: node tools/start.mjs up|down|status [--name second] [--ports 3300]";
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { name: { type: "string" }, ports: { type: "string" } } });
  } catch {
    throw new Error(usage);
  }
  const { positionals: [command, ...more], values: { name = "main", ports } } = parsed;
  if (!["up", "down", "status"].includes(command) || more.length || !/^[a-z0-9]{1,20}$/.test(name)) throw new Error(usage);
  if (ports !== undefined && (command !== "up" || !/^\d{4,5}$/.test(ports) || Number(ports) < 1024
    || Number(ports) + portNames.length - 1 > 65_535)) throw new Error(usage);
  return { command, name, ports: ports === undefined ? undefined : Number(ports) };
}

/** Settings of the shell would win over the files, so ours are taken out. */
export const cleanEnv = env =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !/^(?:SOUQAK|SYSTEM|COMPOSE)_/i.test(name)));

function callDocker(args, { quiet = false } = {}) {
  const { error, status, stdout } = spawnSync("docker", args, { cwd: root, env: cleanEnv(process.env), encoding: "utf8",
    stdio: quiet ? ["ignore", "pipe", "ignore"] : "inherit" });
  return { ok: !error && status === 0, text: stdout?.trim() ?? "" };
}

async function askHealth(system) {
  try {
    const response = await fetch(`http://127.0.0.1:${system.SYSTEM_APP_PORT}/api/health`,
      { redirect: "error", signal: AbortSignal.timeout(10_000) });
    const { alive, ready } = await response.json();
    return { alive: alive === true, ready: response.ok && ready === true };
  } catch {
    return { alive: false, ready: false };
  }
}

/** Returns the exit code. The tests hand over their own Docker, health, output and folder for the settings. */
export async function main(args, { docker = callDocker, health = askHealth, say = console.log,
  local = join(production, "local") } = {}) {
  const { command, name, ports } = readCommand(args);
  const project = `souqak-system-${name}`;
  const folder = join(local, name);
  const systemFile = join(folder, "system.env");
  const known = existsSync(systemFile);
  if (!docker(["info", "--format", "{{.ServerVersion}}"], { quiet: true }).ok) {
    throw new Error("Docker does not answer. Start Docker Desktop, wait until it is ready, and try again.");
  }
  if (command !== "up" && !known) {
    say(`The system "${name}" was never started from this folder.`);
    return 0;
  }
  if (command === "up" && !known) {
    // New passwords would not open data that is there already.
    const volumes = docker(["volume", "ls", "--quiet", "--filter", `label=com.docker.compose.project=${project}`], { quiet: true });
    if (!volumes.ok || volumes.text) {
      throw new Error(`Data of a system "${name}" exists, but its settings are not in ${folder}. `
        + "Copy them from the folder that started it, or choose another --name and --ports.");
    }
  }
  if (known && ports !== undefined) throw new Error(`The ports of "${name}" are fixed already. They stand in ${systemFile}`);

  const system = command === "up" ? writeSettings(folder, name, ports ?? 3200) : parseEnv(readFileSync(systemFile, "utf8"));
  const compose = (...args) => docker(["compose", "--project-name", project, "--env-file", systemFile,
    "--file", join(production, "compose.yaml"), ...args]).ok;
  const step = (text, ...args) => {
    say(`\n${text}`);
    if (!compose(...args)) throw new Error(`This step failed: ${text}`);
  };

  if (command === "down") {
    // Never --volumes: that would delete the data.
    step("Stopping", "down");
    say("Stopped. The data and the settings are kept. Until the next start, \"docker volume prune --all\" would delete the data.");
    return 0;
  }

  const missing = [];
  if (command === "up") {
    const later = Object.entries(laterServices).filter(([service, file]) =>
      existsSync(join(root, file)) || !missing.push(`${service}: not started, ${file} does not exist yet`));
    const services = ["app", ...later.map(([service]) => service)];
    step("Building", "build", ...services.filter(service => service !== "worker"));
    // Its container stays up when the program in it ends, and --wait gives up at once on an unhealthy one.
    const unhealthy = docker(["ps", "--quiet", "--filter", `label=com.docker.compose.project=${project}`,
      "--filter", "label=com.docker.compose.service=scanner", "--filter", "health=unhealthy"], { quiet: true });
    if (unhealthy.text) step("Restarting the virus scanner, which does not answer", "restart", "scanner");
    step("Starting the servers. The first time, the virus scanner takes some minutes",
      "up", "--detach", "--wait", "--wait-timeout", "900", ...servers);
    if (existsSync(join(root, "tools", "migrate.mjs"))) step("Preparing the database", "run", "--rm", "migrate");
    else missing.push("database: empty, tools/migrate.mjs does not exist yet");
    step("Starting the app", "up", "--detach", "--no-build", "--wait", "--wait-timeout", "180", ...services);
  } else if (!compose("ps", "--all")) {
    throw new Error("Docker could not say what runs.");
  }

  const { alive, ready } = await health(system);
  say(`\nApp      ${system.SYSTEM_APP_PORT ? `http://127.0.0.1:${system.SYSTEM_APP_PORT}` : "?"}   ${
    ready ? "ready" : alive ? "runs, but its database or a setting is not ready" : "does not answer"}`);
  say(`Mailbox  http://127.0.0.1:${system.SYSTEM_MAIL_PORT}`);
  for (const line of missing) say(line);
  return ready ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    return 1;
  });
}
