import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const runAsync = promisify(execFile);

test("isolated PostgreSQL 17 bootstrap and merchant boundaries", { timeout: 120_000 }, async t => {
  const bin = process.env.SOUQAK_PILOT_PG_BIN;
  assert.ok(bin, "Set SOUQAK_PILOT_PG_BIN to the native PostgreSQL 17 bin directory");
  const root = await mkdtemp(join(tmpdir(), "souqak-merchant-pilot-"));
  const data = join(root, "data");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const admin = "sq_pilot_admin";
  const db = "souqak_merchant_pilot";
  const host = "127.0.0.1";
  const secret = randomBytes(32).toString("hex");
  const passwordFile = join(root, "init-password");
  let server, log;
  t.after(async () => {
    try {
      if (server?.pid && server.exitCode === null && server.signalCode === null) {
        const closed = once(server, "exit");
        execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
        await closed;
      }
    } finally {
      await log?.close();
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await writeFile(passwordFile, secret + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", admin, "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 30_000 });
  await rm(passwordFile);

  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", port,
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");

  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, { PGPASSWORD: secret, PGCONNECT_TIMEOUT: "2", PGCLIENTENCODING: "UTF8",
    SOUQAK_PILOT_PORT: port, SOUQAK_PILOT_ADMIN_PASSWORD: secret });
  const sql = (text, database = db) => execFileSync(exe("psql"), [
    "-qXAtw", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-U", admin, "-d", database, "-c", text,
  ], { env, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }).trim();
  for (let attempt = 0; ; attempt++) {
    try {
      t.diagnostic("Native PostgreSQL " + sql("SHOW server_version", "postgres"));
      break;
    } catch (error) {
      if (server.exitCode !== null || attempt === 29) throw error;
      await delay(150);
    }
  }
  sql("CREATE DATABASE " + db, "postgres");
  assert.equal(sql("SELECT to_regnamespace('team_private') IS NULL"), "t");
  const bootstrap = () => runAsync(process.execPath, [
    fileURLToPath(new URL("../tools/merchant-pilot-db.mjs", import.meta.url)),
  ], { env, timeout: 30_000 });
  await Promise.all([bootstrap(), bootstrap()]);
  assert.equal(sql("SELECT count(*) FROM pilot_bootstrap.history"), "15");
  assert.equal(sql("SELECT count(*) FROM team_private.state"), "2");
  assert.equal(sql("SELECT nspowner::regrole FROM pg_namespace WHERE nspname = 'team_private'"), "sq_pilot_owner");

  for (const [suffix, store, other, quantity, otherQuantity] of [
    ["a", "pilot-cedar", "pilot-dune", 7, 13],
    ["b", "pilot-dune", "pilot-cedar", 13, 7],
  ]) {
    const team = `SET SESSION AUTHORIZATION sq_pilot_team_${suffix};`;
    const inventory = `SET SESSION AUTHORIZATION sq_pilot_inventory_${suffix};`;
    assert.equal(sql(`${team} SELECT merchant_id FROM team_private.state`), store);
    assert.equal(sql(`${team} UPDATE team_private.state SET payload = payload
      WHERE merchant_id = '${other}' RETURNING merchant_id`), "");
    assert.throws(() => sql(`${team} INSERT INTO team_private.state (merchant_id, payload)
      SELECT '${other}', payload FROM team_private.state`), /row-level security/);
    assert.throws(() => sql(`${inventory} SELECT * FROM team_private.state`), /permission denied/);
    assert.throws(() => sql(`${inventory} SELECT * FROM inventory.stock`), /permission denied/);
    assert.throws(() => sql(`${team} SELECT * FROM inventory.stock`), /permission denied/);
    assert.equal(sql(`${inventory} SET souqak.merchant_id = '${store}';
      SELECT id FROM souqak.products`), store + "-cup");
    assert.equal(sql(`${inventory} SET souqak.merchant_id = '${store}';
      SELECT on_hand FROM inventory.read_stock('${store}-owner', '${store}', '${store}-v1', '${store}-cup')`),
    String(quantity));
    assert.equal(sql(`${inventory} SET souqak.merchant_id = '${other}';
      SELECT on_hand FROM inventory.read_stock('${other}-owner', '${other}', '${other}-v1', '${other}-cup')`), "");
    assert.equal(sql(`${inventory} SET souqak.merchant_id = '${other}';
      SELECT outcome FROM inventory.adjust_stock('${other}-owner', '${other}', '${other}-v1',
        '${other}-cup', '1', '99')`), "denied");
    assert.equal(sql(`SELECT on_hand FROM inventory.stock WHERE merchant_id = '${other}'`), String(otherQuantity));
  }

  sql(`SET SESSION AUTHORIZATION sq_pilot_team_a;
    UPDATE team_private.state SET revision = 1, payload = jsonb_set(payload, '{events}',
      '[{"action":"change","merchantId":"pilot-cedar","actor":"pilot-cedar-owner","target":"pilot-cedar-owner","at":0}]')
    WHERE merchant_id = 'pilot-cedar'`);
  assert.equal(sql(`SET SESSION AUTHORIZATION sq_pilot_inventory_a; SET souqak.merchant_id = 'pilot-cedar';
    SELECT outcome FROM inventory.adjust_stock('pilot-cedar-owner', 'pilot-cedar', 'pilot-cedar-v1',
      'pilot-cedar-cup', '1', '9')`), "ok");
  const state = () => sql(`SELECT merchant_id, revision, payload FROM team_private.state ORDER BY merchant_id;
    SELECT product_id, revision, on_hand FROM inventory.stock ORDER BY product_id;
    SELECT * FROM pilot_bootstrap.history ORDER BY position`);
  const before = state();
  await bootstrap();
  assert.equal(state(), before);
  sql("UPDATE pilot_bootstrap.history SET sha256 = 'changed' WHERE position = 1");
  const changed = state();
  await assert.rejects(bootstrap(), /Pilot migration history is not a valid prefix/);
  assert.equal(state(), changed);
});
