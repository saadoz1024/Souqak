import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPilot } from "../tools/merchant-pilot-start.mjs";

const runAsync = promisify(execFile);
const runner = fileURLToPath(new URL("../tools/merchant-pilot-db.mjs", import.meta.url));

test("Compose projects use distinct pilot volumes and loopback ports", () => {
  const compose = fileURLToPath(new URL("../compose.merchant-pilot.yaml", import.meta.url));
  const { COMPOSE_PROJECT_NAME: _project, ...env } = process.env;
  const config = (projectArgs, port) => JSON.parse(execFileSync("docker", [
    "compose", "-f", compose, ...projectArgs, "config", "--format", "json",
  ], { env: { ...env, COMPOSE_DISABLE_ENV_FILE: "1", SOUQAK_PILOT_PORT: port,
    SOUQAK_PILOT_ADMIN_PASSWORD: "synthetic-config-check" },
    encoding: "utf8", timeout: 10_000 }));
  const first = config(["-p", "pilot-test-a"], "55434");
  const second = config(["-p", "pilot-test-b"], "55435");
  for (const [result, project, port] of [
    [first, "pilot-test-a", "55434"],
    [second, "pilot-test-b", "55435"],
  ]) {
    assert.equal(result.volumes.pilot_data.name, project + "-postgres17");
    assert.equal(result.services.database.volumes[0].source, "pilot_data");
    assert.equal(result.services.database.ports[0].host_ip, "127.0.0.1");
    assert.equal(result.services.database.ports[0].published, port);
  }
  const defaultProject = config([], "");
  assert.equal(defaultProject.volumes.pilot_data.name, "souqak-merchant-pilot-postgres17");
  assert.equal(defaultProject.services.database.ports[0].published, "55433");
});

test("pilot startup checks volume ownership before Compose up", () => {
  const project = "pilot-ownership-test";
  const volume = `${project}-postgres17`;
  const expected = { "com.docker.compose.project": project, "com.docker.compose.volume": "pilot_data" };
  for (const [labels, shouldStart] of [
    [undefined, true],
    [expected, true],
    [{ ...expected, "com.docker.compose.project": "pilot-legacy-test" }, false],
    [{ ...expected, "com.docker.compose.volume": "unrelated" }, false],
    [null, false],
  ]) {
    const calls = [];
    const fakeDocker = args => {
      calls.push(args);
      if (args.includes("config")) {
        return JSON.stringify({ name: project, volumes: { pilot_data: { name: volume } } });
      }
      if (args[1] === "inspect") {
        const createdLabels = Object.fromEntries([calls[1][3], calls[1][5]].map(label => label.split("=")));
        return JSON.stringify([{ Labels: labels === undefined ? createdLabels : labels }]);
      }
    };
    const start = () => startPilot(["-p", project], fakeDocker);
    if (shouldStart) start();
    else assert.throws(start, /does not belong to Compose project/);
    assert.deepEqual(calls[0].slice(3), ["-p", project, "config", "--format", "json"]);
    assert.deepEqual(calls[1], ["volume", "create", "--label", `com.docker.compose.project=${project}`,
      "--label", "com.docker.compose.volume=pilot_data", volume]);
    assert.deepEqual(calls[2], ["volume", "inspect", volume]);
    if (shouldStart) {
      assert.deepEqual(calls[3].slice(3), ["-p", project, "up", "-d", "--wait", "database"]);
    }
    assert.equal(calls.length, shouldStart ? 4 : 3);
  }
});

const checkout = "2026-12-21-synthetic-checkout.sql";
const aftercare = "2026-12-21-synthetic-order-aftercare.sql";
const returns = "2026-12-21-synthetic-order-returns.sql";
const manifest = root => join(root, "db", "pilot", "migrations.json");

async function testNativePilot(t, prefix) {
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
  const stopServer = async () => {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, "exit");
      execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
      await closed;
    }
  };
  t.after(async () => {
    try {
      await stopServer();
    } finally {
      await log?.close();
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await writeFile(passwordFile, secret + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", admin, "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 120_000 });
  await rm(passwordFile);

  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, { PGPASSWORD: secret, PGCONNECT_TIMEOUT: "2", PGCLIENTENCODING: "UTF8",
    SOUQAK_PILOT_PORT: port, SOUQAK_PILOT_ADMIN_PASSWORD: secret });
  const sql = (text, database = db) => execFileSync(exe("psql"), [
    "-qXAtw", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-U", admin, "-d", database, "-c", text,
  ], { env, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }).replaceAll("\r\n", "\n").trim();
  const startServer = async () => {
    server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", port,
      "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
    await once(server, "spawn");
    for (let attempt = 0; ; attempt++) {
      try {
        return sql("SHOW server_version", "postgres");
      } catch (error) {
        if (server.exitCode !== null || attempt === 29) throw error;
        await delay(150);
      }
    }
  };
  t.diagnostic("Native PostgreSQL " + await startServer());
  sql("CREATE DATABASE " + db, "postgres");
  assert.equal(sql("SELECT to_regnamespace('team_private') IS NULL"), "t");
  const bootstrap = (script = runner, ...args) => runAsync(process.execPath, [script, ...args],
    { env, timeout: 30_000 });
  const privileges = () => sql(`SELECT datacl FROM pg_database WHERE datname = current_database();
    SELECT nspacl FROM pg_namespace WHERE nspname = 'public';`);
  const originalPrivileges = privileges();
  await assert.rejects(bootstrap(), /Pilot history is missing/);
  assert.equal(privileges(), originalPrivileges);
  sql("CREATE TABLE public.unrelated (id integer)");
  await assert.rejects(bootstrap(runner, "--initialize"), /requires an empty database/);
  assert.equal(privileges(), originalPrivileges);
  assert.equal(sql(`SELECT to_regclass('public.unrelated') IS NOT NULL,
    to_regclass('pilot_bootstrap.history') IS NULL, to_regrole('sq_pilot_owner') IS NULL`), "t|t|t");
  sql("DROP TABLE public.unrelated");
  const largeObject = sql("SELECT lo_create(0)");
  await assert.rejects(bootstrap(runner, "--initialize"), /requires an empty database/);
  assert.equal(privileges(), originalPrivileges);
  assert.equal(sql(`SELECT EXISTS (SELECT FROM pg_largeobject_metadata WHERE oid = ${largeObject}),
    to_regclass('pilot_bootstrap.history') IS NULL, to_regrole('sq_pilot_owner') IS NULL`), "t|t|t");
  sql(`SELECT lo_unlink(${largeObject})`);
  const history = () => sql("SELECT * FROM pilot_bootstrap.history ORDER BY position");
  const expanded = JSON.parse(await readFile(new URL("../db/pilot/migrations.json", import.meta.url), "utf8"));
  assert.equal(expanded.length, 21);
  assert.deepEqual(expanded.slice(14).map(([file, , kind]) => [file, kind]), [
    ["2026-12-20-fictional-stores.sql", "fixture"],
    ["2026-12-21-appearance-drafts.sql", undefined],
    ["2026-12-21-appearance-publish.sql", undefined],
    ["2026-12-21-supplier-order-activity.sql", undefined],
    [checkout, undefined],
    [aftercare, undefined],
    [returns, undefined],
  ]);
  const expectedHistory = count => expanded.slice(0, count)
    .map(([file, digest], index) => [index + 1, file, digest].join("|")).join("\n");
  const checkRejectedHistory = async (script, snapshot) => {
    const before = snapshot();
    sql("UPDATE pilot_bootstrap.history SET sha256 = 'changed' WHERE position = 1");
    const changed = history();
    await assert.rejects(bootstrap(script), /Pilot migration history is not a valid prefix/);
    assert.deepEqual(snapshot(), before);
    assert.equal(history(), changed);
  };
  const state = () => sql(`SELECT id, active FROM souqak.stores ORDER BY id;
    SELECT merchant_id, revision, payload FROM team_private.state ORDER BY merchant_id;
    SELECT product_id, revision, on_hand, held, hold_count FROM inventory.stock ORDER BY product_id;
    SELECT * FROM inventory.basket_stock_holds ORDER BY merchant_id, account_id, product_id;
    SELECT * FROM appearance_private.drafts ORDER BY merchant_id`);
  if (prefix === 0) {
    await bootstrap(runner, "--initialize");
    assert.equal(history(), expectedHistory(expanded.length));
    const snapshot = state();
    for (const table of ["appearance_private.published_versions", "inventory.checkout_orders", "dashboard.activity",
      "aftercare_private.orders", "aftercare_private.return_lines", "aftercare_private.return_requests"])
      assert.equal(sql("SELECT count(*) FROM " + table), "0");
    assert.equal(sql(`SELECT polname FROM pg_policy WHERE polrelid = 'dashboard.activity'::regclass
      AND NOT polpermissive`), "supplier_order_permission");
    await bootstrap();
    await stopServer();
    await startServer();
    assert.equal(history(), expectedHistory(expanded.length));
    assert.equal(state(), snapshot);
    return;
  }

  const stagePrefix = async count => {
    const target = join(root, "prefix-" + count);
    const pins = expanded.slice(0, count);
    // The runner checks the pinned history and requires a matching SQL inventory.
    for (const [file, , kind] of pins) {
      const path = "db/" + (kind === "fixture" ? "pilot/" : "migrations/") + file;
      await cp(new URL("../" + path, import.meta.url), join(target, path));
    }
    await cp(new URL("../db/pilot/roles.sql", import.meta.url), join(target, "db", "pilot", "roles.sql"));
    const script = join(target, "tools", "merchant-pilot-db.mjs");
    await cp(runner, script);
    await writeFile(manifest(target), JSON.stringify(pins));
    return script;
  };


  if (prefix === 19) {
    await bootstrap(await stagePrefix(19), "--initialize");
    sql(`CREATE ROLE sq_pilot_aftercare_buyer IN ROLE sq_shopper;
      INSERT INTO souqak.identities VALUES ('aftercare-buyer', 'sq_pilot_aftercare_buyer');
      INSERT INTO inventory.checkout_orders VALUES
        ('aftercare-buyer', 'pilot-cedar', '00000000-0000-4000-8000-000000000001', 4,
         '[{"slug":"pilot-cedar-cup","quantity":1}]')`);
    const checkoutState = () => sql("TABLE inventory.checkout_orders");
    const beforeCheckout = checkoutState();
    await bootstrap();
    assert.equal(history(), expectedHistory(expanded.length));
    assert.equal(sql("SELECT count(*) FROM aftercare_private.orders"), "0");
    assert.equal(checkoutState(), beforeCheckout);
    for (const role of ["sq_pilot_aftercare_buyer", "sq_guest", "sq_member", "sq_publish"]) {
      const asRole = "SET ROLE " + role + ";";
      assert.throws(() => sql(asRole + " TABLE aftercare_private.orders"), /permission denied/);
      assert.throws(() => sql(asRole +
        " SELECT aftercare_private.cancel_order('aftercare-tenant', 'aftercare-buyer', 'ord_8y4m2qpx', 4, 'try')"),
        /permission denied/);
    }

    sql(`INSERT INTO aftercare_private.orders (tenant_id, buyer_id, order_ref, revision, status) VALUES
      ('aftercare-tenant', 'aftercare-buyer', 'ord_8y4m2qpx', 4, 'pending'),
      ('aftercare-tenant', 'aftercare-buyer', 'ord_6kt9w3ze', 2, 'received'),
      ('aftercare-tenant', 'aftercare-buyer', 'ord_3bv7g5jn', 1, 'received')`);
    const aftercareState = () => sql("SELECT * FROM aftercare_private.orders ORDER BY order_ref");
    const fixtureState = aftercareState();
    assert.equal(sql(`BEGIN; SET LOCAL ROLE sq_pilot_owner;
      SELECT aftercare_private.cancel_order('aftercare-tenant', 'aftercare-buyer', 'ord_8y4m2qpx', 4, 'try');
      ROLLBACK`), "cancelled");
    assert.equal(aftercareState(), fixtureState);

    const depsPath = process.env.SOUQAK_AFTERCARE_PG_DEPS;
    await t.test("authorized repository commits, rolls back revocation and replays after restart",
      { skip: !depsPath && "Set SOUQAK_AFTERCARE_PG_DEPS to a directory with pg installed" }, async () => {
        const { Pool } = createRequire(join(depsPath, "package.json"))("pg");
        const openPool = () => new Pool({ host, port: Number(port), database: db, user: admin, password: secret,
          options: "-c role=sq_pilot_owner", connectionTimeoutMillis: 2_000, statement_timeout: 5_000 });
        const { createLocalShopperCancellationRepository } =
          await import("../lib/server/local-shopper-cancellation-repository.ts");
        const { startLocalShopperCancellationHttp } = await import("../lib/server/local-shopper-cancellation-http.ts");
        const origin = "http://127.0.0.1:4372";
        const request = new Request(origin + "/api/local-shopper/aftercare/cancel", {
          method: "POST", headers: { host: "127.0.0.1:4372", origin, referer: origin + "/local-shopper/aftercare/cancel" },
        });
        const input = { orderRef: "ord_8y4m2qpx", expectedRevision: 4, attemptRef: "attempt-cancel" };
        const result = { status: "cancelled", orderRef: input.orderRef, revision: 5 };
        let accountId = "aftercare-buyer";
        let tenantId = "aftercare-tenant";
        let action = "shopper.aftercare.cancel.submit";
        let checksBeforeRevocation = Infinity;
        const deps = {
          env: { NODE_ENV: "test", SOUQAK_LOCAL_SHOPPER: "1" },
          now: () => 1,
          resolveIdentity: () => ({ accountId, sessionGeneration: "session", expiresAt: 10 }),
          resolveMembership: () => ({ accountId, tenantId, membershipId: "member", generation: "current",
            role: "shopper", expiresAt: 10 }),
          resolveGrant: (_membership, scope) => scope.action === action && --checksBeforeRevocation > 0
            ? { ...scope, accountId, tenantId, membershipId: "member", sessionGeneration: "session",
              generation: "current", revision: "grant", source: "fixture", expiresAt: 10 }
            : null,
        };
        const pool = openPool();
        const fixtureCookie = "fixture-session=" + randomBytes(32).toString("hex");
        const httpDeps = {
          ...deps,
          resolveIdentity: request => request.headers.get("cookie") === fixtureCookie ? deps.resolveIdentity() : null,
          resolveGrant: (membership, scope) => (scope.action === "shopper.aftercare.cancel.read"
            ? scope.parent.kind === "account" && scope.parent.id === accountId
            : scope.parent.kind === "order" && scope.parent.id === input.orderRef)
            ? deps.resolveGrant(membership, scope) : null,
        };
        let http;
        const callHttp = (method, payload, headers = {}, suffix = "") => new Promise((resolve, reject) => {
          const req = httpRequest({
            hostname: host, port: http.port, method, path: new URL(request.url).pathname + suffix,
            headers: { ...Object.fromEntries(request.headers), "content-type": "application/json",
              cookie: fixtureCookie, ...headers },
          }, async response => {
            try {
              assert.equal(response.headers["cache-control"], "private, no-store");
              const chunks = [];
              for await (const chunk of response) chunks.push(chunk);
              resolve([response.statusCode, JSON.parse(Buffer.concat(chunks).toString("utf8"))]);
            } catch (error) {
              reject(error);
            }
          });
          req.on("error", reject);
          req.end(payload === undefined ? undefined : JSON.stringify(payload));
        });
        const originalSwitch = process.env.SOUQAK_LOCAL_SHOPPER;
        delete process.env.SOUQAK_LOCAL_SHOPPER;
        t.after(() => {
          if (originalSwitch === undefined) delete process.env.SOUQAK_LOCAL_SHOPPER;
          else process.env.SOUQAK_LOCAL_SHOPPER = originalSwitch;
        });
        let committed;
        try {
          await assert.rejects(startLocalShopperCancellationHttp(pool, httpDeps), /disabled/);
          const cancel = createLocalShopperCancellationRepository(pool, deps);
          const queryTarget = new Request(request.url + "?next=/api/local-shopper/aftercare/cancel", request);
          assert.deepEqual(await cancel(queryTarget, input), { status: "denied" });
          const production = createLocalShopperCancellationRepository(pool, {
            ...deps, env: { ...deps.env, NODE_ENV: "production" },
          });
          assert.deepEqual(await production(request, input), { status: "denied" });
          assert.equal(aftercareState(), fixtureState);
          for (const change of [{ expectedRevision: 3 }, { orderRef: "ord_6kt9w3ze", expectedRevision: 2 }]) {
            assert.deepEqual(await cancel(request, { ...input, ...change }), { status: "conflict" });
            assert.equal(aftercareState(), fixtureState);
          }
          accountId = "foreign-buyer";
          assert.deepEqual(await cancel(request, input), { status: "denied" });
          accountId = "aftercare-buyer";
          tenantId = "foreign-tenant";
          assert.deepEqual(await cancel(request, input), { status: "denied" });
          tenantId = "aftercare-tenant";
          action = "shopper.aftercare.cancel.read";
          assert.deepEqual(await cancel(request, input), { status: "denied" });
          action = "shopper.aftercare.cancel.submit";
          process.env.SOUQAK_LOCAL_SHOPPER = "1";
          await assert.rejects(startLocalShopperCancellationHttp(pool, {
            ...httpDeps, env: { ...httpDeps.env, NODE_ENV: "production" },
          }), /disabled/);
          http = await startLocalShopperCancellationHttp(pool, httpDeps, { isolatedTestPort: true });
          try {
            const denied = [404, { error: "denied" }];
            assert.deepEqual(await callHttp("POST", input, { cookie: "" }), denied);
            assert.deepEqual(await callHttp("POST", input, { origin: "http://localhost:4372" }), denied);
            assert.deepEqual(await callHttp("POST", input, { referer: "" }), denied);
            assert.deepEqual(await callHttp("POST", input, { "x-forwarded-for": "127.0.0.1" }), denied);
            assert.deepEqual(await callHttp("POST", input, {}, "?scope=other"), denied);
            assert.deepEqual(await callHttp("POST", { ...input, orderRef: "ord_6kt9w3ze" }), denied);
            assert.deepEqual(await callHttp("POST", { ...input, attemptRef: "a".repeat(3_000) }), denied);
            assert.deepEqual(await callHttp("POST", { ...input, accountId: "foreign-buyer" }), [400, { error: "invalid" }]);
            assert.deepEqual(await callHttp("POST", { ...input, expectedRevision: 3 }), [409, { error: "conflict" }]);
            action = "shopper.aftercare.cancel.read";
            assert.deepEqual(await callHttp("GET"), [200, { items: [{ orderRef: input.orderRef, revision: 4 }] }]);
            accountId = "foreign-buyer";
            assert.deepEqual(await callHttp("GET"), [200, { items: [] }]);
            accountId = "aftercare-buyer";
            action = "shopper.aftercare.cancel.submit";
            checksBeforeRevocation = 3;
            assert.deepEqual(await callHttp("POST", input), denied);
            checksBeforeRevocation = Infinity;
            assert.equal(aftercareState(), fixtureState);
            assert.deepEqual(await Promise.all([callHttp("POST", input), callHttp("POST", input)]),
              [[200, result], [200, result]]);
            action = "shopper.aftercare.cancel.read";
            assert.deepEqual(await callHttp("GET"), [200, { items: [] }]);
            action = "shopper.aftercare.cancel.submit";
          } finally {
            await http.close();
          }
          committed = aftercareState();
          assert.equal(committed, fixtureState.replace("|4|pending|", "|5|cancelled|attempt-cancel"));
          for (const change of [{ expectedRevision: 5 }, { attemptRef: "new-attempt", expectedRevision: 5 },
            { orderRef: "ord_6kt9w3ze", expectedRevision: 2 }]) {
            assert.deepEqual(await cancel(request, { ...input, ...change }), { status: "conflict" });
            assert.equal(aftercareState(), committed);
          }
        } finally {
          await pool.end();
        }

        await stopServer();
        await startServer();
        const reopened = openPool();
        try {
          const cancel = createLocalShopperCancellationRepository(reopened, deps);
          http = await startLocalShopperCancellationHttp(reopened, httpDeps, { isolatedTestPort: true });
          try {
            assert.deepEqual(await callHttp("POST", input), [200, result]);
          } finally {
            await http.close();
          }
          assert.equal(aftercareState(), committed);
          assert.equal(checkoutState(), beforeCheckout);

          // Race these additional synthetic rows with the same attempt and buyer.
          sql(`INSERT INTO aftercare_private.orders (tenant_id, buyer_id, order_ref, revision, status) VALUES
            ('aftercare-tenant', 'aftercare-buyer', 'race-a', 1, 'pending'),
            ('aftercare-tenant', 'aftercare-buyer', 'race-b', 1, 'pending')`);
          const race = await Promise.all(["race-a", "race-b"].map(orderRef =>
            cancel(request, { orderRef, expectedRevision: 1, attemptRef: "race-attempt" })));
          assert.deepEqual(race.map(outcome => outcome.status).sort(), ["cancelled", "conflict"]);
          assert.equal(sql("SELECT count(*) FROM aftercare_private.orders WHERE cancel_attempt = 'race-attempt'"), "1");
        } finally {
          await reopened.end();
        }
      });
    return;
  }

  const initialCount = prefix === 15 ? 15 : 16;
  const initialRunner = await stagePrefix(initialCount);
  if (prefix === 15) {
    await Promise.all([bootstrap(initialRunner, "--initialize"), bootstrap(initialRunner, "--initialize")]);
    assert.equal(sql("SELECT to_regnamespace('appearance_private') IS NULL"), "t");
  } else {
    await bootstrap(initialRunner, "--initialize");
  }
  assert.equal(history(), expectedHistory(initialCount));
  if (prefix === 17) {
    await bootstrap(await stagePrefix(17));
    assert.equal(history(), expectedHistory(17));
  }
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
  if (prefix === 15) {
    const audits = [["a", "pilot-cedar"], ["b", "pilot-dune"]].map(([suffix, merchantId], at) => {
      const owner = `${merchantId}-owner`;
      return [suffix, [{ action: "change", merchantId, actor: owner, target: owner, at }]];
    });
    const [, [, duneEvents]] = audits;
    sql(`SET SESSION AUTHORIZATION sq_pilot_team_b;
      UPDATE team_private.state SET revision = 1, payload = jsonb_set(payload, '{events}',
        '${JSON.stringify(duneEvents)}') WHERE merchant_id = 'pilot-dune'`);
    const merchantState = () => sql(`SELECT merchant_id, revision, payload FROM team_private.state ORDER BY merchant_id;
      SELECT product_id, revision, on_hand FROM inventory.stock ORDER BY product_id`);
    const before = merchantState();
    await bootstrap(initialRunner);
    assert.equal(merchantState(), before);
    assert.equal(history(), expectedHistory(15));
    await stopServer();
    await startServer();
    assert.equal(merchantState(), before);
    assert.equal(history(), expectedHistory(15));
    const readAudit = "SELECT payload->'events' FROM team_private.state";
    for (const [suffix, events] of audits) {
      assert.deepEqual(JSON.parse(sql(`SET SESSION AUTHORIZATION sq_pilot_team_${suffix}; ${readAudit}`)), events);
    }
    for (const role of ["sq_guest", "sq_member", "sq_publish", "sq_shopper", "sq_pilot_inventory_a", "sq_pilot_inventory_b"]) {
      assert.throws(() => sql(`SET SESSION AUTHORIZATION ${role}; ${readAudit}`), /permission denied/);
    }

    const draftsRunner = await stagePrefix(16);
    await bootstrap(draftsRunner);
    assert.equal(history(), expectedHistory(16));
    assert.equal(sql("SELECT count(*) FROM appearance_private.drafts"), "0");
    assert.equal(merchantState(), before);
    sql(`INSERT INTO appearance_private.drafts VALUES ('pilot-cedar', 3, '{"theme":"linen"}')`);
    const drafts = () => sql("SELECT merchant_id, revision, layout FROM appearance_private.drafts");
    const savedDrafts = drafts();

    const publicationRunner = await stagePrefix(17);
    await bootstrap(publicationRunner);
    assert.equal(history(), expectedHistory(17));
    assert.equal(drafts(), savedDrafts);
    for (const table of ["published_versions", "reviewed_drafts", "publish_entitlements"])
      assert.equal(sql("SELECT count(*) FROM appearance_private." + table), "0");

    await bootstrap(publicationRunner);
    assert.equal(history(), expectedHistory(17));
    assert.equal(drafts(), savedDrafts);
    assert.equal(merchantState(), before);
    await checkRejectedHistory(publicationRunner, () => [merchantState(), drafts()]);
    return;
  }

  await t.test("shopper order write is denied and rolls back the reservation", () => {
    const shopper = "SET SESSION AUTHORIZATION sq_pilot_checkout_buyer;";
    sql(`CREATE ROLE sq_pilot_checkout_buyer IN ROLE sq_shopper;
      INSERT INTO souqak.identities VALUES ('pilot-checkout-buyer', 'sq_pilot_checkout_buyer');
      INSERT INTO inventory.basket_stock_entitlements
        VALUES ('pilot-checkout-buyer', 'pilot-cedar', 'shopper.stock.reserve')`);
    sql(`${shopper}
      INSERT INTO souqak.shopper_baskets (account_id) VALUES ('pilot-checkout-buyer');
      UPDATE souqak.shopper_baskets SET revision = 1 WHERE account_id = 'pilot-checkout-buyer';
      INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ('pilot-checkout-buyer', 'pilot-cedar-cup', 2, false, 'pilot-cedar-cup', 'pilot-cedar', false),
             ('pilot-checkout-buyer', 'pilot-dune-cup', 2, false, 'pilot-dune-cup', 'pilot-dune', false)`);

    const reserve = store => `SELECT souqak.reserve_basket_stock('pilot-checkout-buyer',
      '${store}', '${store}-cup', '${store}-cup', 1, 2, '00000000-0000-4000-8000-000000000001')`;
    const stock = () => sql(`SELECT merchant_id, on_hand, on_hand - held, hold_count, revision
      FROM inventory.stock ORDER BY merchant_id`);
    const orderCount = () => sql("SELECT count(*) FROM souqak.orders");
    const holdCount = () => sql("SELECT count(*) FROM inventory.basket_stock_holds");
    const before = stock();
    assert.equal(before, "pilot-cedar|9|9|0|2\npilot-dune|13|13|0|1");

    assert.throws(() => sql(`${shopper} BEGIN;
      ${reserve("pilot-cedar")};
      INSERT INTO souqak.orders (id, merchant_id, status)
        VALUES ('pilot-checkout-order', 'pilot-cedar', 'submitted');
      COMMIT`), error => {
      assert.match(error.stderr, /permission denied for table orders/);
      assert.equal(error.stdout.trim(), "reserved");
      return true;
    });
    assert.equal(stock(), before);
    assert.equal(orderCount(), "0");
    assert.equal(holdCount(), "0");

    assert.equal(sql(`${shopper} ${reserve("pilot-dune")}`), "denied");
    assert.equal(sql(`${shopper} ${reserve("pilot-cedar")}`), "reserved");
    assert.equal(sql(`${shopper} ${reserve("pilot-cedar")}`), "reserved");
    assert.equal(stock(), "pilot-cedar|9|7|1|3\npilot-dune|13|13|0|1");
    assert.equal(orderCount(), "0");
    assert.equal(holdCount(), "1");
  });

  sql(`INSERT INTO appearance_private.drafts VALUES
      ('pilot-cedar', 3, '{"theme":"linen"}'), ('pilot-dune', 2, '{"theme":"sand"}');
    CREATE ROLE sq_pilot_dashboard_supplier;
    CREATE ROLE sq_pilot_dashboard_vendor;
    GRANT USAGE ON SCHEMA dashboard TO sq_pilot_dashboard_supplier, sq_pilot_dashboard_vendor;
    GRANT EXECUTE ON FUNCTION dashboard.reader(text, text, text) TO sq_pilot_dashboard_supplier, sq_pilot_dashboard_vendor;
    GRANT SELECT ON dashboard.activity TO sq_pilot_dashboard_supplier, sq_pilot_dashboard_vendor;
    INSERT INTO souqak.identities VALUES ('pilot-supplier', 'sq_pilot_dashboard_supplier'),
      ('pilot-vendor', 'sq_pilot_dashboard_vendor');
    INSERT INTO souqak.memberships VALUES ('pilot-supplier', 'pilot-cedar', true, ARRAY['supplier.order.read']),
      ('pilot-vendor', 'pilot-cedar', true, '{}');
    INSERT INTO dashboard.entitlements VALUES ('pilot-supplier', 'pilot-cedar', 'supplier', 'home'),
      ('pilot-supplier', 'pilot-cedar', 'supplier', 'orders'), ('pilot-vendor', 'pilot-cedar', 'vendor', 'home'),
      ('pilot-vendor', 'pilot-cedar', 'vendor', 'orders');
    INSERT INTO dashboard.activity
    SELECT merchant, area, 'orders', merchant || '-' || area, 'pending', DATE '2026-12-20', 'Synthetic',
      'Synthetic', 'Synthetic', 'Synthetic', 1, 100, true
    FROM (VALUES ('pilot-cedar'), ('pilot-dune')) stores(merchant)
    CROSS JOIN (VALUES ('supplier'), ('vendor')) roles(area)`);
  const dashboardRows = (area, store = "pilot-cedar") => sql(
    "SET SESSION AUTHORIZATION sq_pilot_dashboard_" + area + "; SET souqak.merchant_id = '" + store +
    "'; SELECT id FROM dashboard.activity ORDER BY id");
  const checkDashboards = () => {
    assert.equal(dashboardRows("supplier"), "pilot-cedar-supplier");
    assert.equal(dashboardRows("vendor"), "pilot-cedar-vendor");
    assert.equal(dashboardRows("supplier", "pilot-dune"), "");
    assert.equal(dashboardRows("vendor", "pilot-dune"), "");
  };
  checkDashboards();
  const publish = `SET SESSION AUTHORIZATION sq_pilot_inventory_a;
    SELECT * FROM appearance_private.publish_draft('pilot-cedar-owner', 'pilot-cedar', 'pilot-cedar-v1', 3)`;
  const publicationState = () => sql(`SELECT * FROM appearance_private.publish_entitlements ORDER BY merchant_id, user_id;
    SELECT * FROM appearance_private.reviewed_drafts ORDER BY merchant_id, revision;
    SELECT * FROM appearance_private.published_versions ORDER BY merchant_id, revision`);
  let savedPublication = "";
  if (prefix === 17) {
    sql(`INSERT INTO appearance_private.publish_entitlements VALUES ('pilot-cedar-owner', 'pilot-cedar', 'pilot-cedar-v1');
      INSERT INTO appearance_private.reviewed_drafts SELECT * FROM appearance_private.drafts WHERE merchant_id = 'pilot-cedar'`);
    assert.equal(sql(publish), "ok|3");
    savedPublication = publicationState();
    assert.equal(sql("SELECT count(*) FROM appearance_private.published_versions"), "1");
  }

  const before = state();
  const failed = join(root, "rollback");
  const failedRunner = join(failed, "tools", "merchant-pilot-db.mjs");
  await cp(new URL("../db", import.meta.url), join(failed, "db"), { recursive: true });
  await cp(runner, failedRunner);
  const tail = join(failed, "db", "migrations", checkout);
  const tailBody = (await readFile(tail, "utf8")).replaceAll("\r\n", "\n");
  const failedBody = tailBody.replace(/\nCOMMIT;(?=\s*$)/, "\nSELECT 1 / 0;\nCOMMIT;");
  assert.notEqual(failedBody, tailBody);
  await writeFile(tail, failedBody);
  const failedDigest = createHash("sha256").update(failedBody).digest("hex");
  await writeFile(manifest(failed), JSON.stringify(expanded.map(step =>
    step[0] === checkout ? [checkout, failedDigest] : step)));
  await assert.rejects(bootstrap(failedRunner), /division by zero/);
  assert.equal(history(), expectedHistory(prefix));
  assert.equal(state(), before);
  assert.equal(sql(`SELECT to_regnamespace('dashboard_policy') IS NULL,
    to_regclass('inventory.checkout_orders') IS NULL,
    to_regclass('appearance_private.published_versions') IS NOT NULL`), prefix === 17 ? "t|t|t" : "t|t|f");
  if (prefix === 17) assert.equal(publicationState(), savedPublication);

  await bootstrap();
  await bootstrap();
  await stopServer();
  await startServer();
  assert.equal(history(), expectedHistory(expanded.length));
  assert.equal(state(), before);
  assert.equal(publicationState(), savedPublication);
  if (prefix === 17) {
    assert.equal(sql(publish), "ok|3");
    assert.equal(publicationState(), savedPublication);
  }
  checkDashboards();
  sql("UPDATE souqak.memberships SET permissions = '{}' WHERE user_id = 'pilot-supplier'");
  assert.equal(dashboardRows("supplier"), "");
  assert.equal(dashboardRows("vendor"), "pilot-cedar-vendor");
  sql("UPDATE souqak.memberships SET permissions = ARRAY['supplier.order.read'] WHERE user_id = 'pilot-supplier'");
  checkDashboards();
  for (const table of ["team_private.state", "inventory.checkout_orders"]) {
    assert.throws(() => sql("SET SESSION AUTHORIZATION sq_pilot_dashboard_supplier; SELECT * FROM " + table),
      /permission denied/);
  }

  await t.test("checkout and stock reservation serialize on the selected basket revision", async () => {
    const shopper = "SET SESSION AUTHORIZATION sq_pilot_checkout_buyer;";
    const buyer = "pilot-checkout-buyer";
    const key = "00000000-0000-4000-8000-000000000002";
    const submit = (store = "pilot-cedar", revision = 1, attempt = key, account = buyer) =>
      `SELECT souqak.submit_basket_checkout('${account}', '${store}', ${revision}, '${attempt}')`;
    const originalHold = "00000000-0000-4000-8000-000000000001";
    const freshHold = "00000000-0000-4000-8000-000000000003";
    const reserve = (store = "pilot-cedar", revision = 1, attempt = freshHold) =>
      `SELECT souqak.reserve_basket_stock('${buyer}', '${store}', '${store}-cup',
        '${store}-cup', ${revision}, 2, '${attempt}')`;
    const stock = () => sql(`SELECT merchant_id, on_hand, held, hold_count, revision
      FROM inventory.stock ORDER BY merchant_id`);
    const orders = () => sql(`SELECT account_id, merchant_id, request_key, basket_revision, lines
      FROM inventory.checkout_orders ORDER BY merchant_id`);
    const holds = () => sql("SELECT merchant_id, released FROM inventory.basket_stock_holds ORDER BY merchant_id");
    const held = stock();
    assert.equal(sql(`${shopper} ${submit()}`), "denied");
    assert.deepEqual([stock(), orders(), holds()], [held, "", "pilot-cedar|f"]);
    sql(`INSERT INTO inventory.basket_stock_entitlements
      VALUES ('${buyer}', 'pilot-cedar', 'shopper.checkout.submit'),
             ('${buyer}', 'pilot-cedar', 'shopper.stock.release')`);
    assert.equal(sql(`${shopper} ${submit("pilot-dune")}`), "denied");
    assert.equal(sql(`${shopper} ${submit("pilot-cedar", 0)}`), "stale");
    assert.equal(sql(`${shopper} ${submit("pilot-cedar", 1, key, "pilot-cedar-owner")}`), "denied");
    assert.throws(() => sql(`${shopper} SELECT * FROM inventory.checkout_orders`), /permission denied/);

    sql("ALTER TABLE inventory.checkout_orders ADD CONSTRAINT synthetic_write_failure CHECK (false)");
    assert.throws(() => sql(`${shopper} ${submit()}`), /synthetic_write_failure/);
    assert.deepEqual([stock(), orders(), holds()], [held, "", "pilot-cedar|f"]);
    sql("ALTER TABLE inventory.checkout_orders DROP CONSTRAINT synthetic_write_failure");
    assert.equal(sql(`${shopper} ${reserve("pilot-cedar", 1, originalHold)}`), "reserved");

    // Hold the first transaction open until PostgreSQL reports that the second
    // is blocked by it, then check which result the waiter gets after commit.
    async function ordered(first, second, firstResult, secondResult) {
      const args = ["-qXAtw", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-U", admin, "-d", db];
      const holder = spawn(exe("psql"), args, { env, timeout: 15_000, stdio: ["pipe", "pipe", "inherit"] });
      const closed = once(holder, "close");
      const lines = createInterface({ input: holder.stdout })[Symbol.asyncIterator]();
      try {
        holder.stdin.write(`${shopper} SELECT pg_backend_pid(); BEGIN ISOLATION LEVEL READ COMMITTED; ${first};\n`);
        const blockerPid = (await lines.next()).value;
        assert.match(blockerPid, /^\d+$/);
        assert.equal((await lines.next()).value, firstResult);
        const waiter = runAsync(exe("psql"), [...args, "-c", `${shopper}
          SET application_name = 'checkout-test-waiter';
          BEGIN ISOLATION LEVEL READ COMMITTED; ${second}; COMMIT`], { env, timeout: 10_000 });
        const commit = async () => {
          for (let attempt = 0; attempt < 30; attempt++) {
            if (sql(`SELECT EXISTS (SELECT FROM pg_stat_activity
              WHERE application_name = 'checkout-test-waiter' AND ${blockerPid} = ANY(pg_blocking_pids(pid)))`) === "t") {
              holder.stdin.end("COMMIT;\n");
              return;
            }
            await delay(100);
          }
          assert.fail("The second checkout operation did not wait on the first");
        };
        const [reply] = await Promise.all([waiter, commit()]);
        assert.equal(reply.stdout.trim(), secondResult);
        assert.deepEqual(await closed, [0, null]);
      } finally {
        holder.stdin.destroy();
        if (holder.exitCode === null && holder.signalCode === null) holder.kill();
        await closed;
      }
    }

    await ordered(submit(), reserve(), "submitted", "conflict");
    await ordered(submit(), submit(), "submitted", "submitted");
    assert.equal(sql(`${shopper} ${reserve()}`), "conflict");
    assert.equal(sql(`${shopper} ${reserve("pilot-cedar", 1, originalHold)}`), "released");
    assert.equal(sql(`${shopper} ${reserve("pilot-cedar", 0)}`), "stale");
    assert.equal(orders(), `${buyer}|pilot-cedar|${key}|1|[{"slug": "pilot-cedar-cup", "quantity": 2, "productId": "pilot-cedar-cup"}]`);
    assert.equal(stock(), "pilot-cedar|7|0|0|4\npilot-dune|13|0|0|1");
    assert.equal(holds(), "pilot-cedar|t");
    assert.equal(sql("SELECT count(*) FROM souqak.orders"), "0");
    assert.equal(sql(`${shopper} ${submit("pilot-cedar", 2)}`), "conflict");
    assert.equal(sql(`${shopper} ${submit("pilot-cedar", 1, "00000000-0000-4000-8000-000000000003")}`), "conflict");
    assert.equal(sql(`${shopper} SELECT souqak.release_basket_stock(
      '${buyer}', 'pilot-cedar', '00000000-0000-4000-8000-000000000001')`), "released");
    assert.equal(stock(), "pilot-cedar|7|0|0|4\npilot-dune|13|0|0|1");

    const snapshot = [stock(), orders(), holds()];
    await stopServer();
    await startServer();
    assert.equal(sql(`${shopper} ${submit()}`), "submitted");
    assert.deepEqual([stock(), orders(), holds()], snapshot);

    sql(`INSERT INTO inventory.basket_stock_entitlements
      VALUES ('${buyer}', 'pilot-dune', 'shopper.checkout.submit'),
             ('${buyer}', 'pilot-dune', 'shopper.stock.reserve')`);
    assert.equal(sql(`${shopper} ${submit("pilot-dune")}`), "unavailable");
    await ordered(reserve("pilot-dune", 1, key), submit("pilot-dune"), "reserved", "submitted");
    assert.equal(sql(`${shopper} ${reserve("pilot-dune")}`), "conflict");
    assert.equal(stock(), "pilot-cedar|7|0|0|4\npilot-dune|11|0|0|3");
    assert.equal(orders().split("\n").length, 2);
    assert.equal(orders().split("\n")[0], snapshot[1]);
  });

  await checkRejectedHistory(runner, state);
}

for (const [name, prefix] of [
  ["isolated PostgreSQL 17 bootstrap and merchant boundaries (15 to 16 to 17)", 15],
  ["publication composition: fresh schema", 0],
  ["publication composition: from 16", 16],
  ["publication composition: publication-first from 17", 17],
  ["synthetic aftercare: upgrade from checkout schema", 19],
]) {
  test(name, { timeout: 240_000 }, t => testNativePilot(t, prefix));
}
