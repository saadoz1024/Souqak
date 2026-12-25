import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createLocalShopperReturnRepository } from "../lib/server/local-shopper-return-repository.ts";
import { endServer } from "./fixtures/end-server.mjs";

test("native PostgreSQL 17 admits and replays private synthetic returns", { timeout: 120_000 }, async t => {
  const bin = process.env.SOUQAK_PILOT_PG_BIN;
  const depsPath = process.env.SOUQAK_AFTERCARE_PG_DEPS;
  assert.ok(bin && depsPath, "Set SOUQAK_PILOT_PG_BIN and SOUQAK_AFTERCARE_PG_DEPS");
  const require = createRequire(resolve(depsPath, "package.json"));
  const { Pool } = require("pg");
  const root = await mkdtemp(join(tmpdir(), "souqak-native-returns-"));
  const data = join(root, "data");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  let server, log, pool, answered;
  const stop = async () => {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, "exit");
      execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
      await exited;
    }
  };
  t.after(async () => {
    try {
      await pool?.end();
    } finally {
      try {
        await endServer(server, data, answered && exe("pg_ctl"));
      } finally {
        await log?.close();
        await rm(root, { recursive: true, force: true, maxRetries: 10 });
      }
    }
  });

  const user = "sq_returns_admin";
  const password = randomBytes(32).toString("hex");
  const passwordFile = join(root, "init-password");
  await writeFile(passwordFile, password + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", user, "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const host = "127.0.0.1";
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolveClose => socket.close(resolveClose));
  log = await open(join(root, "postgres.log"), "w");
  const start = async () => {
    answered = false;
    server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
      "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
    await once(server, "spawn");
    pool = new Pool({ host, port, user, password, database: "postgres", connectionTimeoutMillis: 1000 });
    for (let attempt = 0; ; attempt++) {
      try {
        const { rows } = await pool.query("SHOW server_version");
        answered = true;
        return rows[0].server_version;
      } catch (error) {
        if (server.exitCode !== null || attempt === 29) throw error;
        await delay(150);
      }
    }
  };
  const version = await start();
  assert.match(version, /^17\./);
  t.diagnostic("Native PostgreSQL " + version);
  const migration = file => readFile(new URL("../db/migrations/" + file, import.meta.url), "utf8");
  const fixtureClient = await pool.connect();
  try {
    await fixtureClient.query(`CREATE ROLE sq_returns_owner; CREATE ROLE sq_returns_shopper;
      GRANT CREATE ON DATABASE postgres TO sq_returns_owner; SET ROLE sq_returns_owner`);
    await fixtureClient.query(await migration("2026-12-21-synthetic-order-aftercare.sql"));
    await fixtureClient.query(`INSERT INTO aftercare_private.orders (order_ref, tenant_id, buyer_id, revision, status) VALUES
      ('received', 'tenant', 'buyer', 2, 'received'), ('other', 'tenant', 'buyer', 1, 'received'),
      ('pending', 'tenant', 'buyer', 4, 'pending'), ('foreign', 'tenant', 'other-buyer', 1, 'received')`);
    const before = await fixtureClient.query("TABLE aftercare_private.orders");
    await fixtureClient.query(await migration("2026-12-21-synthetic-order-returns.sql"));
    assert.deepEqual((await fixtureClient.query("TABLE aftercare_private.orders")).rows, before.rows);
    for (const table of ["return_lines", "return_requests"]) {
      assert.deepEqual((await fixtureClient.query("TABLE aftercare_private." + table)).rows, []);
    }
    await fixtureClient.query(`INSERT INTO aftercare_private.return_lines VALUES
      ('received', 'tenant', 'buyer', 'line', 4, 'each'),
      ('received', 'tenant', 'buyer', 'second-line', 2, 'box'),
      ('other', 'tenant', 'buyer', 'other-line', 4, 'each'),
      ('pending', 'tenant', 'buyer', 'line', 4, 'each'),
      ('foreign', 'tenant', 'other-buyer', 'line', 4, 'each');
      INSERT INTO aftercare_private.return_requests
        (order_ref, tenant_id, buyer_id, line_ref, requested_units, unit_label)
        VALUES ('received', 'tenant', 'buyer', 'line', 1, 'each')`);
    await assert.rejects(fixtureClient.query(`INSERT INTO aftercare_private.return_lines VALUES
      ('received', 'wrong-tenant', 'buyer', 'bad-line', 2, 'each')`), { code: "23503" });
    await assert.rejects(fixtureClient.query(`INSERT INTO aftercare_private.return_requests
      (order_ref, tenant_id, buyer_id, line_ref, requested_units, unit_label)
      VALUES ('received', 'tenant', 'buyer', 'other-line', 1, 'each')`), { code: "23503" });
    await fixtureClient.query("RESET ROLE");
    assert.deepEqual((await fixtureClient.query(`SELECT
      has_schema_privilege('sq_returns_shopper', 'aftercare_private', 'USAGE') AS schema,
      has_table_privilege('sq_returns_shopper', 'aftercare_private.return_lines', 'SELECT') AS lines,
      has_table_privilege('sq_returns_shopper', 'aftercare_private.return_requests', 'SELECT,INSERT') AS requests,
      has_function_privilege('sq_returns_shopper',
        'aftercare_private.request_return(text,text,text,text,bigint,text)', 'EXECUTE') AS submit`)).rows,
      [{ schema: false, lines: false, requests: false, submit: false }]);
  } finally {
    fixtureClient.release(true);
  }

  const snapshot = async () => {
    const { rows } = await pool.query(`SELECT
      (SELECT jsonb_agg(o ORDER BY order_ref) FROM aftercare_private.orders o) AS orders,
      (SELECT jsonb_agg(l ORDER BY order_ref, line_ref) FROM aftercare_private.return_lines l) AS lines,
      (SELECT jsonb_agg(r ORDER BY return_ref) FROM aftercare_private.return_requests r) AS requests`);
    return rows[0];
  };
  const origin = "http://127.0.0.1:4372";
  const request = new Request(origin + "/api/local-shopper/aftercare/returns", {
    method: "POST", headers: { host: "127.0.0.1:4372", origin, referer: origin + "/local-shopper/aftercare/returns" },
  });
  let accountId = "buyer", tenantId = "tenant", granted = true;
  const action = "shopper.aftercare.returns.submit";
  const now = 1_000;
  const expiresAt = now + 60_000;
  const deps = {
    env: { SOUQAK_LOCAL_SHOPPER: "1", NODE_ENV: "test" },
    now: () => now,
    resolveIdentity: () => ({ accountId, sessionGeneration: "session", expiresAt }),
    resolveMembership: () => ({
      accountId, tenantId, role: "shopper", membershipId: "membership", generation: "generation", expiresAt,
    }),
    resolveGrant: (_, scope) => granted && scope.action === action ? {
      accountId, tenantId, action, parent: scope.parent, source: "fixture", sessionGeneration: "session",
      membershipId: "membership", generation: "generation", revision: "grant", expiresAt,
    } : null,
  };
  const input = { orderRef: "received", lineRef: "line", quantity: 3, attemptRef: "first" };
  const submit = (override = {}, depsOverride = {}) =>
    createLocalShopperReturnRepository(pool, { ...deps, ...depsOverride })(request, { ...input, ...override });
  const initial = await snapshot();
  await t.test("refusals preserve orders, lines and receipts", async () => {
    for (const quantity of [0, -1, 1.5, "3", Number.MAX_SAFE_INTEGER + 1]) {
      assert.deepEqual(await submit({ quantity }), { status: "invalid" });
    }
    assert.deepEqual(await submit({ quantity: 4 }), { status: "conflict" });
    assert.deepEqual(await submit({ orderRef: "pending" }), { status: "conflict" });
    assert.deepEqual(await submit({ orderRef: "foreign" }), { status: "denied" });
    assert.deepEqual(await submit({ lineRef: "other-line" }), { status: "denied" });
    assert.deepEqual(await submit({}, { env: { ...deps.env, NODE_ENV: "production" } }), { status: "denied" });
    assert.deepEqual(await submit({}, { resolveGrant: () => null }), { status: "denied" });
    tenantId = "wrong-tenant";
    assert.deepEqual(await submit(), { status: "denied" });
    tenantId = "tenant";
    accountId = "wrong-buyer";
    assert.deepEqual(await submit(), { status: "denied" });
    accountId = "buyer";
    assert.deepEqual(await snapshot(), initial);
  });

  await t.test("revocation rolls back a receipt admitted inside the transaction", async () => {
    const wrappedPool = { connect: async () => {
      const client = await pool.connect();
      return {
        async query(sql, values) {
          const result = await client.query(sql, values);
          if (sql.includes("request_return")) {
            assert.equal(result.rows[0].result.status, "requested");
            granted = false;
          }
          return result;
        },
        release: discard => client.release(discard),
      };
    } };
    try {
      const revoke = createLocalShopperReturnRepository(wrappedPool, deps);
      assert.deepEqual(await revoke(request, input), { status: "denied" });
      assert.deepEqual(await snapshot(), initial);
    } finally {
      granted = true;
    }
  });

  await t.test("concurrent exact retries share a receipt that survives a database restart", async () => {
    const [receipt, duplicate] = await Promise.all([submit(), submit()]);
    assert.deepEqual(duplicate, receipt);
    assert.match(receipt.returnRef, /^[0-9a-f-]{36}$/);
    assert.equal(new Date(receipt.recordedAt).toISOString(), receipt.recordedAt);
    assert.deepEqual(receipt, { status: "requested", returnRef: receipt.returnRef, orderRef: "received",
      requestedUnits: 3, unitLabel: "each", recordedAt: receipt.recordedAt });
    const admitted = await snapshot();
    assert.deepEqual(admitted.orders, initial.orders);
    assert.deepEqual(admitted.lines, initial.lines);
    assert.equal(admitted.requests.length, initial.requests.length + 1);

    await pool.end();
    pool = undefined;
    await stop();
    await start();
    assert.deepEqual(await submit(), receipt);
    assert.deepEqual(await submit({ attemptRef: "new", quantity: 1 }), { status: "conflict" });
    assert.deepEqual(await submit({ quantity: 1 }), { status: "conflict" });
    assert.deepEqual(await submit({ lineRef: "second-line" }), { status: "conflict" });
    assert.deepEqual(await submit({ orderRef: "other", lineRef: "other-line" }), { status: "conflict" });
    assert.deepEqual(await submit({ orderRef: "foreign" }), { status: "denied" });
    assert.deepEqual(await snapshot(), admitted);
  });

  await t.test("competing attempts cannot overspend a line or reuse a key on another order", async () => {
    const other = { orderRef: "other", lineRef: "other-line", quantity: 3 };
    const quantities = await Promise.all([
      submit({ ...other, attemptRef: "race-a" }), submit({ ...other, attemptRef: "race-b" }),
    ]);
    assert.deepEqual(quantities.map(result => result.status).sort(), ["conflict", "requested"]);
    const shared = await Promise.all([
      submit({ ...other, quantity: 1, attemptRef: "shared" }),
      submit({ lineRef: "second-line", quantity: 1, attemptRef: "shared" }),
    ]);
    assert.deepEqual(shared.map(result => result.status).sort(), ["conflict", "requested"]);
    const final = await snapshot();
    assert.deepEqual(final.orders, initial.orders);
    assert.deepEqual(final.lines, initial.lines);
    assert.equal(final.requests.length, initial.requests.length + 3);
  });
});
