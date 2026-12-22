import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdtemp, open, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createConnection, createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { checkPilotPins } from "./fixtures/pilot-migrations.mjs";

export const loopback = "127.0.0.1";
const database = "souqak_merchant_pilot";
const adminUser = "sq_pilot_admin";
const runner = fileURLToPath(new URL("../tools/merchant-pilot-db.mjs", import.meta.url));
const exec = promisify(execFile);

async function within(promise, milliseconds, label) {
  const abort = new AbortController();
  try {
    return await Promise.race([
      promise,
      delay(milliseconds, undefined, { signal: abort.signal }).then(() => {
        throw new Error(label + " timed out");
      }),
    ]);
  } finally {
    abort.abort();
  }
}

function isWithin(root, path) {
  const location = relative(root, path);
  return location !== "" && location !== ".." && !location.startsWith(".." + sep) && !isAbsolute(location);
}

async function loadPool(deps) {
  const root = await realpath(deps);
  const require = createRequire(join(root, "package.json"));
  const manifest = await realpath(require.resolve("pg/package.json"));
  const entry = await realpath(require.resolve("pg"));
  assert.ok(isWithin(root, manifest) && isWithin(root, entry), "pg must resolve inside SOUQAK_CHECKOUT_PG_DEPS");
  assert.equal(JSON.parse(await readFile(manifest, "utf8")).version, "8.23.1");
  return require(entry).Pool;
}

async function pidFileState(data) {
  const path = join(data, "postmaster.pid");
  try {
    const [pid, directory] = (await readFile(path, "utf8")).split(/\r?\n/);
    return {
      status: "present",
      pid: /^[1-9]\d*$/.test(pid) ? Number(pid) : undefined,
      ownsDirectory: !!directory && isAbsolute(directory) && relative(data, directory) === "",
    };
  } catch (error) {
    return { status: error.code === "ENOENT" ? "missing" : "unreadable" };
  }
}

function processState(pid) {
  try {
    process.kill(pid, 0);
    return "present";
  } catch (error) {
    return error.code === "ESRCH" ? "absent" : "unverified";
  }
}

async function stopCheckoutCluster(t, child, closed, data, port, exe, env) {
  const running = () => child.exitCode === null && child.signalCode === null;
  for (const mode of ["fast", "immediate"]) {
    if (!running()) break;
    const owner = await pidFileState(data);
    if (owner.pid !== child.pid || !owner.ownsDirectory || !running()) break;
    try {
      await exec(exe("pg_ctl"), ["-D", data, "-m", mode, "-t", "8", "-w", "stop"], {
        env, timeout: 10_000, windowsHide: true,
      });
    } catch {
      t.diagnostic("pg_ctl " + mode + " stop did not complete successfully");
    }
    try {
      await within(closed, 2_000, "PostgreSQL child close");
      break;
    } catch {
      t.diagnostic("PostgreSQL child close still pending after " + mode + " stop");
    }
  }

  const exit = await within(closed, 3_000, "PostgreSQL child close").then(() => true, () => false);
  const [portCheck, pidFile] = await Promise.all([portState(port), pidFileState(data)]);
  const pid = processState(child.pid);
  const verified = exit && pid === "absent" && portCheck === "closed" && pidFile.status === "missing";
  if (!verified) {
    t.diagnostic(JSON.stringify({
      pid: child.pid, process: pid, childClosed: exit, port, portState: portCheck,
      dataDirectory: data, pidFileState: pidFile.status, pidFilePid: pidFile.pid,
    }));
  }
  return verified;
}

async function portState(port) {
  const socket = createConnection({ host: loopback, port });
  socket.setTimeout(1_000, () => socket.destroy(new Error("Loopback port probe timed out")));
  try {
    await once(socket, "connect");
    return "open";
  } catch (error) {
    return error.code === "ECONNREFUSED" ? "closed" : "unverified";
  } finally {
    socket.destroy();
  }
}

export async function assertPortClosed(port) {
  assert.equal(await portState(port), "closed", "Loopback port " + port + " must refuse connections");
}

async function availablePort() {
  const reservation = createServer().listen(0, loopback);
  await once(reservation, "listening");
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  return port;
}

export async function openCheckoutDatabase(t) {
  const bin = process.env.SOUQAK_PILOT_PG_BIN;
  const deps = process.env.SOUQAK_CHECKOUT_PG_DEPS;
  assert.ok(bin && isAbsolute(bin), "Set SOUQAK_PILOT_PG_BIN to an absolute PostgreSQL 17.12 bin directory");
  assert.ok(deps && isAbsolute(deps), "Set SOUQAK_CHECKOUT_PG_DEPS to the absolute pg 8.23.1 dependency root");
  const Pool = await loadPool(deps);

  const scratchParent = await realpath(tmpdir());
  const root = await mkdtemp(join(scratchParent, "souqak-checkout-http-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const pools = [];
  const sockets = new Set();
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const run = (name, args) => execFileSync(exe(name), args, {
    env: cleanEnv, stdio: "ignore", timeout: 30_000, windowsHide: true,
  });
  let postgres, postgresClosed, log, port;
  t.after(async () => {
    const drains = Promise.allSettled(pools.map(async pool => pool.end()));
    let drained = false;
    let terminated = !postgres?.pid;
    try {
      try {
        const outcomes = await within(drains, 4_000, "Checkout pool drain");
        drained = outcomes.every(result => result.status === "fulfilled");
      } catch {
        t.diagnostic("Checkout pool drain exceeded its deadline");
      }
      if (postgres?.pid) {
        terminated = await stopCheckoutCluster(t, postgres, postgresClosed, data, port, exe, cleanEnv);
      }
    } finally {
      for (const socket of sockets) socket.destroy();
      await log?.close();
    }
    assert.ok(terminated, "PostgreSQL termination could not be verified. Scratch retained at " + root);
    const resolvedRoot = await realpath(root);
    assert.equal(relative(scratchParent, resolvedRoot), basename(root), "Scratch root must remain under its original parent");
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    await assert.rejects(lstat(root), { code: "ENOENT" });
    t.diagnostic("PostgreSQL child exited, database port closed and scratch directory removed");
    assert.ok(drained, "Checkout pools did not all drain cleanly");
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600, flag: "wx" });
  run("initdb", ["-D", data, "-U", adminUser, "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"]);
  await rm(passwordFile);
  port = await availablePort();
  log = await open(join(root, "postgres.log"), "wx");
  postgres = spawn(exe("postgres"), ["-D", data, "-h", loopback, "-p", String(port),
    "-c", "unix_socket_directories=", "-c", "log_min_error_statement=panic", "-c", "log_error_verbosity=terse"], {
    env: cleanEnv, stdio: ["ignore", log.fd, log.fd], windowsHide: true,
  });
  postgresClosed = new Promise(resolve => postgres.once("close", resolve));
  await once(postgres, "spawn");
  postgres.unref();

  function pool(user, password, db, max, options = "-c default_transaction_read_only=off") {
    const connection = new Pool({
      host: loopback, port, user, password, database: db, max, options, ssl: false,
      client_encoding: "UTF8", connectionTimeoutMillis: 1_500, statement_timeout: 12_000,
      application_name: "souqak-checkout-http",
      stream() {
        const socket = new Socket();
        sockets.add(socket);
        socket.once("close", () => sockets.delete(socket));
        return socket;
      },
    });
    connection.on("error", () => {
      // pg discards a failed idle client. The fixture checks subsequent queries and shutdown.
    });
    pools.push(connection);
    return connection;
  }

  const startup = pool(adminUser, adminPassword, "postgres", 1);
  for (let attempt = 0; ; attempt++) {
    try {
      const { rows: [server] } = await startup.query(
        "SELECT current_setting('server_version_num') AS version, " +
        "current_setting('data_directory') AS directory, host(inet_server_addr()) AS host, " +
        "inet_server_port() AS port");
      assert.equal(server.version, "170012");
      assert.equal(server.host, loopback);
      assert.equal(server.port, port);
      assert.equal(server.directory.replaceAll("\\", "/").toLowerCase(), data.replaceAll("\\", "/").toLowerCase());
      break;
    } catch (error) {
      if (error.code === "ERR_ASSERTION") throw error;
      if (postgres.exitCode !== null || attempt === 29) throw new Error("Disposable PostgreSQL could not start");
      await delay(150);
    }
  }

  await startup.query("CREATE DATABASE souqak_merchant_pilot");
  execFileSync(process.execPath, [runner, "--initialize"], {
    env: {
      ...cleanEnv, SOUQAK_PILOT_PG_BIN: bin,
      SOUQAK_PILOT_PORT: String(port), SOUQAK_PILOT_ADMIN_PASSWORD: adminPassword,
    },
    stdio: "ignore", timeout: 30_000, windowsHide: true,
  });
  const setup = pool(adminUser, adminPassword, database, 1);
  const observer = pool(adminUser, adminPassword, database, 1, "-c default_transaction_read_only=on");
  const pins = JSON.parse(await readFile(new URL("../db/pilot/migrations.json", import.meta.url), "utf8"));
  checkPilotPins(pins);
  const files = (await readdir(new URL("../db/migrations/", import.meta.url))).filter(name => name.endsWith(".sql"));
  assert.deepEqual(pins.filter(([, , kind]) => kind === undefined).map(([name]) => name), files.sort());
  const { rows: history } = await observer.query(
    "SELECT position, filename, sha256 FROM pilot_bootstrap.history ORDER BY position");
  assert.deepEqual(history, pins.map(([filename, sha256], index) => ({ position: index + 1, filename, sha256 })));
  await setup.query("GRANT CONNECT ON DATABASE souqak_merchant_pilot TO sq_shopper");
  t.diagnostic(`PostgreSQL 17.12 and pg 8.23.1, all ${pins.length} applied migration pins verified`);

  async function createShopper(login, accountId) {
    assert.match(login, /^sq_checkout_shopper_[ab](?:_expiry)?$/);
    const password = randomBytes(32).toString("hex");
    await setup.query("CREATE ROLE " + login + " LOGIN IN ROLE sq_shopper PASSWORD '" + password + "'");
    await setup.query("INSERT INTO souqak.identities (user_id, principal) VALUES ($1,$2)", [accountId, login]);
    return pool(login, password, database, 2);
  }

  return { setup, observer, createShopper };
}

// Run directly, this file proves that the database for local-cart-browser.mjs still opens.
if (import.meta.main) test("the checkout database opens with every migration", { timeout: 240_000 },
  t => openCheckoutDatabase(t));
