import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 30_000 });
  await rm(passwordFile);

  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, { PGPASSWORD: secret, PGCONNECT_TIMEOUT: "8", PGCLIENTENCODING: "UTF8",
    SOUQAK_PILOT_PORT: port, SOUQAK_PILOT_ADMIN_PASSWORD: secret });
  const sql = (text, database = db) => execFileSync(exe("psql"), [
    "-qXAtw", "-v", "ON_ERROR_STOP=1", "-h", host, "-p", port, "-U", admin, "-d", database, "-c", text,
  ], { env, encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "pipe"] }).replaceAll("\r\n", "\n").trim();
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
  await Promise.all([bootstrap(runner, "--initialize"), bootstrap(runner, "--initialize")]);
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

  await t.test("VEN-054 inspects only the selected merchant's available products", () => {
    sql(`INSERT INTO souqak.products (
      id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en,
      category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas
    )
    SELECT p.merchant_id || '-' || fixture.suffix, p.merchant_id,
      p.merchant_id || '-' || fixture.suffix, fixture.published,
      p.name_ar, p.name_en, p.description_ar, p.description_en, p.category, p.brand,
      p.price_halalas, p.original_halalas, p.rating, p.store_label, p.cost_halalas
    FROM souqak.products p
    CROSS JOIN (VALUES ('empty', true), ('zero', true), ('draft', false)) AS fixture(suffix, published)
    WHERE p.id IN ('pilot-cedar-cup', 'pilot-dune-cup');
    INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES
      ('pilot-cedar-zero', 'pilot-cedar', 0, 2), ('pilot-dune-zero', 'pilot-dune', 0, 3),
      ('pilot-cedar-draft', 'pilot-cedar', 5, 1), ('pilot-dune-draft', 'pilot-dune', 6, 1);`);

    for (const [suffix, store, other, quantity, zeroRevision] of [
      ["a", "pilot-cedar", "pilot-dune", 7, 2],
      ["b", "pilot-dune", "pilot-cedar", 13, 3],
    ]) {
      const inspect = statement => sql(`SET SESSION AUTHORIZATION sq_pilot_inventory_${suffix};
        BEGIN TRANSACTION READ ONLY;
        SET LOCAL souqak.merchant_id = '${store}';
        ${statement};
        COMMIT;`);
      assert.equal(inspect(`
        SELECT current_user = session_user AND
          inventory.authorized('${store}-owner', '${store}', '${store}-v1', 'inventory.read');
        SELECT id FROM souqak.products ORDER BY id;
        SELECT p.id, coalesce(stock.on_hand, 'null'), stock.revision
          FROM souqak.products p
          CROSS JOIN LATERAL inventory.read_stock('${store}-owner', '${store}', '${store}-v1', p.id) stock
          ORDER BY p.id;
        SELECT count(*)
          FROM (VALUES ('${store}-draft'), ('${store}-missing'), ('${other}-cup'),
            ('${other}-empty'), ('${other}-zero')) AS target(id)
          CROSS JOIN LATERAL inventory.read_stock('${store}-owner', '${store}', '${store}-v1', target.id) stock;
        SELECT count(*) FROM souqak.products WHERE id = '${other}-cup';
        SET LOCAL souqak.merchant_id = '${other}';
        SELECT count(*) FROM souqak.products`), [
        "t",
        ...["cup", "draft", "empty", "zero"].map(product => `${store}-${product}`),
        `${store}-cup|${quantity}|1`,
        `${store}-empty|null|0`,
        `${store}-zero|0|${zeroRevision}`,
        "0", "0", "0",
      ].join("\n"), store);
      assert.throws(() => inspect(`SELECT on_hand FROM inventory.stock
        WHERE product_id = '${other}-cup'`), /permission denied for table stock/, other);
    }
  });

  sql(`SET SESSION AUTHORIZATION sq_pilot_team_a;
    UPDATE team_private.state SET revision = 1, payload = jsonb_set(payload, '{events}',
      '[{"action":"change","merchantId":"pilot-cedar","actor":"pilot-cedar-owner","target":"pilot-cedar-owner","at":0}]')
    WHERE merchant_id = 'pilot-cedar'`);
  assert.equal(sql(`SET SESSION AUTHORIZATION sq_pilot_inventory_a; SET souqak.merchant_id = 'pilot-cedar';
    SELECT outcome FROM inventory.adjust_stock('pilot-cedar-owner', 'pilot-cedar', 'pilot-cedar-v1',
      'pilot-cedar-cup', '1', '9')`), "ok");
  const state = () => sql(`SELECT merchant_id, revision, payload FROM team_private.state ORDER BY merchant_id;
    SELECT product_id, revision, on_hand FROM inventory.stock ORDER BY product_id`);
  const history = () => sql("SELECT * FROM pilot_bootstrap.history ORDER BY position");
  const before = state();
  const originalHistory = history();
  assert.match(originalHistory, /\n15\|2026-12-20-fictional-stores\.sql\|[a-f0-9]{64}$/);
  await bootstrap();
  assert.equal(state(), before);
  assert.equal(history(), originalHistory);
  await stopServer();
  await startServer();
  assert.equal(state(), before);
  assert.equal(history(), originalHistory);

  const upgraded = join(root, "upgrade");
  await cp(new URL("../db", import.meta.url), join(upgraded, "db"), { recursive: true });
  const upgradedRunner = join(upgraded, "tools", "merchant-pilot-db.mjs");
  await cp(runner, upgradedRunner);
  const migration = "2099-01-01-pilot-upgrade-test.sql";
  const body = "BEGIN;\nCREATE TABLE team_private.upgrade_test (id integer);\nCOMMIT;\n";
  await writeFile(join(upgraded, "db", "migrations", migration), body);
  const manifest = join(upgraded, "db", "pilot", "migrations.json");
  const steps = JSON.parse(await readFile(manifest, "utf8"));
  const digest = createHash("sha256").update(body).digest("hex");
  steps.push([migration, digest]);
  await writeFile(manifest, JSON.stringify(steps));
  await bootstrap(upgradedRunner);
  assert.equal(history(), originalHistory + `\n16|${migration}|${digest}`);
  assert.equal(sql("SELECT to_regclass('team_private.upgrade_test') IS NOT NULL"), "t");
  assert.equal(state(), before);
  await bootstrap(upgradedRunner);
  assert.equal(state(), before);

  sql("UPDATE pilot_bootstrap.history SET sha256 = 'changed' WHERE position = 1");
  const changed = history();
  await assert.rejects(bootstrap(upgradedRunner), /Pilot migration history is not a valid prefix/);
  assert.equal(state(), before);
  assert.equal(history(), changed);
});
