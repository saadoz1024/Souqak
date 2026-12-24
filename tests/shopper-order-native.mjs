import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { resolveLocalShopperCustomer } from "../lib/customer-test/http.ts";
import { startLocalShopperOrdersHttp } from "../lib/server/local-shopper-orders-http.ts";
import { bindPostgresShopperOrderHandlers } from "../lib/server/shopper-order-handlers.ts";
import { createShopperOrderReader } from "../lib/server/shopper-order-reader.ts";

const j1Host = "127.0.0.1:4372";
const j1Origin = "http://" + j1Host;
const ordersPath = "/api/local-shopper/orders";

function fixtureBrowser(port) {
  const cookies = new Map();
  let csrf;
  const password = randomBytes(24).toString("hex");
  const cookie = () => Array.from(cookies, ([name, value]) => name + "=" + value).join("; ");
  async function request(path, form, headers = {}) {
    const body = form && new URLSearchParams({ csrf, ...form }).toString();
    const response = await new Promise((resolve, reject) => {
      const req = httpRequest({
        host: "127.0.0.1", port, path, method: body ? "POST" : "GET",
        headers: {
          host: j1Host, cookie: cookie(),
          ...(body ? {
            origin: j1Origin, "sec-fetch-site": "same-origin",
            "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body),
          } : {}),
          ...headers,
        },
      }, res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
        res.on("error", reject);
      });
      req.on("error", reject);
      req.setTimeout(5_000, () => req.destroy(new Error("Fixture HTTP request timed out")));
      req.end(body);
    });
    for (const header of response.headers["set-cookie"] ?? []) {
      assert.match(header, /; Path=\/; HttpOnly; SameSite=Strict/);
      const [name, value] = header.split(";")[0].split("=");
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }
  async function open() {
    const page = await request("/customer/test");
    assert.equal(page.status, 200);
    csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(page.body)?.[1];
    assert.ok(csrf);
    return page.body;
  }
  async function act(action, form = {}) {
    const response = await request("/api/customer-test/" + action, form);
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, "/customer/test");
    return open();
  }
  function orderIdentity() {
    const identity = resolveLocalShopperCustomer(new Request(j1Origin + ordersPath, {
      headers: { host: j1Host, cookie: cookie(), referer: j1Origin + "/local-shopper/orders" },
    }));
    assert.ok(identity);
    return identity;
  }
  async function signIn() {
    assert.match(await open(), /data-testid="customer-test-welcome"/);
    const email = /value="([^"]+@customer-test\.invalid)"/.exec(await act("choose-customer"))?.[1];
    assert.ok(email);
    await act("register", { email, password });
    const proof = /data-testid="customer-test-inbox-code">([a-f0-9]{64})</.exec(await act("open-inbox"))?.[1];
    assert.ok(proof);
    await act("confirm", { code: proof });
    await act("open-sign-in");
    await act("sign-in", { email, password });
    return orderIdentity();
  }
  return {
    act, request, signIn,
    async signInAgain() {
      await act("sign-in", { password });
      return orderIdentity();
    },
    read: (suffix = "", headers = {}) => request(ordersPath + suffix, undefined, {
      referer: j1Origin + "/local-shopper/orders" + suffix, ...headers,
    }),
  };
}

test("WEB-060/061 shopper order reader on disposable PostgreSQL 17", { timeout: 120_000 }, async t => {
  const bin = process.env.SOUQAK_ORDER_READ_PG_BIN;
  assert.ok(bin, "Set SOUQAK_ORDER_READ_PG_BIN to the PostgreSQL 17 bin directory");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-order-read-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const host = "127.0.0.1";
  let server, log, admin, port;
  const pools = new Map();
  t.after(async () => {
    try {
      await Promise.all([...pools.values()].map(pool => pool.end()).concat(admin?.end() ?? []));
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
          await exited;
        }
      } finally {
        await log?.close();
      }
      await rm(root, { recursive: true, maxRetries: 3 });
      if (port) {
        const released = createServer().listen(port, host);
        await once(released, "listening");
        await new Promise((resolve, reject) => {
          released.close(error => error ? reject(error) : resolve());
        });
        t.diagnostic("PostgreSQL exited, fixture removed, and loopback port rebound: " + port);
      }
    }
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "--no-sync", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  ({ port } = socket.address());
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");

  const connection = { host, port, database: "postgres", ssl: false,
    connectionTimeoutMillis: 1_000, query_timeout: 5_000 };
  for (let attempt = 0; ; attempt++) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
      break;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || attempt === 29) throw error;
      await delay(150);
    }
  }
  const { rows: [instance] } = await admin.query(`
    SELECT current_setting('server_version') AS version,
      current_setting('server_version_num')::int / 10000 AS major,
      inet_server_addr()::text AS host, current_setting('data_directory') AS data`);
  assert.equal(instance.major, 17);
  assert.equal(instance.host, host + "/32");
  assert.equal(instance.data.replaceAll("\\", "/"), data.replaceAll("\\", "/"));
  t.diagnostic("Native PostgreSQL " + instance.version);

  await admin.query("CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE sq_worker; CREATE ROLE sq_payments");
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await admin.query(await readFile(new URL(file, migrations), "utf8"));
  }
  for (const [account, user] of [["account-a", "shopper_a"], ["account-b", "shopper_b"]]) {
    const password = randomBytes(32).toString("hex");
    await admin.query(`CREATE ROLE ${user} LOGIN IN ROLE sq_shopper PASSWORD '${password}'`);
    await admin.query("INSERT INTO souqak.identities VALUES ($1, $2)", [account, user]);
    pools.set(account, new pg.Pool({ ...connection, user, password, max: 1 }));
  }
  await admin.query(`
    INSERT INTO souqak.stores VALUES ('order-merchant', true);
    INSERT INTO inventory.checkout_orders VALUES
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000001',1,'[{}]'),
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000002',2,'[{}]'),
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000003',3,'[{}]'),
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000004',4,'[{}]'),
      ('account-b','order-merchant','00000000-0000-0000-0000-000000000005',1,'[{}]');
  `);
  await admin.query(await readFile(new URL("../db/pilot/2026-12-21-synthetic-order-reads.sql", import.meta.url), "utf8"));
  const callable = "souqak.read_synthetic_shopper_orders(text,text,text)";
  for (const role of ["sq_shopper", "sq_guest", "sq_member", "sq_publish"]) {
    const { rows: [row] } = await admin.query("SELECT has_function_privilege($1, $2, 'EXECUTE') AS allowed",
      [role, callable]);
    assert.equal(row.allowed, false);
  }
  await admin.query(`GRANT EXECUTE ON FUNCTION ${callable} TO shopper_a, shopper_b`);

  const authority = (id, tenantId = "tenant-a") => ({
    identity: { accountId: "account-a" },
    membership: { accountId: "account-a", tenantId },
    grant: {
      source: "fixture", accountId: "account-a", tenantId,
      action: id ? "orders.detail" : "orders.list",
      parent: id ? { kind: "order", id } : { kind: "account", id: "account-a" },
    },
  });
  let lookups = 0;
  const read = createShopperOrderReader((account, tenant) => {
    lookups++;
    assert.ok(tenant.startsWith("tenant-"));
    return pools.get(account);
  });

  await t.test("existing checkout rows acquire no inferred IDs or fulfillment status", async () => {
    assert.deepEqual(await read(authority()), []);
    assert.equal(await read(authority("order-a")), null);
  });

  await admin.query(`
    INSERT INTO inventory.synthetic_order_reads VALUES
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000001','tenant-a','order-z',NULL),
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000002','tenant-a','order-a','shipped'),
      ('account-a','order-merchant','00000000-0000-0000-0000-000000000003','tenant-b','other-tenant','delivered'),
      ('account-b','order-merchant','00000000-0000-0000-0000-000000000005','tenant-a','other-shopper','processing');
  `);
  const own = { accountId: "account-a", tenantId: "tenant-a", source: "fixture" };
  await t.test("list has stable opaque IDs and suppresses foreign rows and statuses", async () => {
    const expected = [{ ...own, id: "order-a", status: null }, { ...own, id: "order-z", status: null }];
    assert.deepEqual(await read(authority()), expected);
    assert.deepEqual(await read(authority()), expected);
  });

  await t.test("detail projects explicit status, preserves unknown status and hides missing or foreign orders", async () => {
    assert.deepEqual(await read(authority("order-a")), { ...own, id: "order-a", status: "shipped" });
    assert.deepEqual(await read(authority("order-z")), { ...own, id: "order-z", status: null });
    for (const id of ["missing", "other-shopper", "other-tenant"]) {
      assert.equal(await read(authority(id)), null);
    }
  });

  await t.test("database binds reads to the authenticated login and keeps raw tables private", async () => {
    const wrongLease = createShopperOrderReader(() => pools.get("account-b"));
    assert.deepEqual(await wrongLease(authority()), []);
    assert.equal(await wrongLease(authority("order-a")), null);
    const pool = pools.get("account-a");
    for (const table of ["checkout_orders", "synthetic_order_reads"]) {
      await assert.rejects(pool.query(`SELECT * FROM inventory.${table}`), { code: "42501" });
    }
  });

  await t.test("reader rejects an unrelated grant before it opens a database connection", async () => {
    const access = authority("order-a");
    access.grant.action = "orders.list";
    const before = lookups;
    await assert.rejects(read(access), /Denied/);
    assert.equal(lookups, before);
  });

  await t.test("database privilege revocation fails the read and the pool recovers after a regrant", async () => {
    await admin.query(`REVOKE EXECUTE ON FUNCTION ${callable} FROM shopper_a`);
    await assert.rejects(read(authority()), { code: "42501" });
    await admin.query(`GRANT EXECUTE ON FUNCTION ${callable} TO shopper_a`);
    assert.equal((await read(authority("order-a"))).status, "shipped");
  });

  await t.test("protected handlers use native rows and withhold a result when the grant changes", async () => {
    const activeRequests = new WeakSet();
    const origin = "http://127.0.0.1:4372";
    const makeRequest = (id, authenticated = true) => {
      const request = new Request(origin + "/api/local-shopper/orders" + (id ? "/" + id : ""), {
        headers: { host: "127.0.0.1:4372", referer: origin + "/local-shopper/orders" },
      });
      if (authenticated) activeRequests.add(request);
      return request;
    };
    const identity = { accountId: "account-a", sessionGeneration: "session", expiresAt: 10 };
    const membership = { accountId: identity.accountId, tenantId: "tenant-a", role: "shopper",
      membershipId: "member", generation: "current", expiresAt: 10 };
    let grantActive = true;
    let revokeDuringRead = false;
    const deps = {
      env: { NODE_ENV: "test", SOUQAK_LOCAL_SHOPPER: "1" },
      now: () => 1,
      resolveIdentity: request => activeRequests.has(request) ? identity : null,
      resolveMembership: () => membership,
      resolveGrant: (_member, scope) => grantActive
        && (scope.action === "orders.list" && scope.parent.kind === "account" && scope.parent.id === identity.accountId
          || scope.action === "orders.detail" && scope.parent.kind === "order"
            && ["order-a", "order-z"].includes(scope.parent.id))
        ? { ...membership, ...scope, sessionGeneration: identity.sessionGeneration, revision: "grant", source: "fixture" }
        : null,
    };
    const poolFor = (account, tenant) => {
      assert.equal(tenant, membership.tenantId);
      return {
        async connect() {
          const client = await pools.get(account).connect();
          return {
            async query(sql, values) {
              const result = await client.query(sql, values);
              if (revokeDuringRead) grantActive = false;
              return result;
            },
            release: discard => client.release(discard),
          };
        },
      };
    };
    const disabled = bindPostgresShopperOrderHandlers({ ...deps, env: {} }, () => assert.fail("disabled pool lookup"));
    assert.equal((await disabled.list(makeRequest())).status, 404);
    const handlers = bindPostgresShopperOrderHandlers(deps, poolFor);
    assert.equal((await handlers.list(makeRequest(undefined, false))).status, 404);
    const list = await handlers.list(makeRequest());
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await list.json(), { orders: [{ id: "order-a" }, { id: "order-z" }] });
    const detail = await handlers.detail(makeRequest("order-a"), "order-a");
    assert.equal(detail.status, 200);
    assert.deepEqual(await detail.json(), { order: { id: "order-a", status: "shipped" } });
    assert.equal((await handlers.detail(makeRequest("order-z"), "order-z")).status, 503);
    assert.equal((await handlers.detail(makeRequest("other-shopper"), "other-shopper")).status, 404);
    revokeDuringRead = true;
    assert.equal((await handlers.detail(makeRequest("order-a"), "order-a")).status, 404);
  });

  await t.test("mounted J1 HTTP reads persisted history and status with dedicated shopper leases", async t => {
    const environment = ["NODE_ENV", "CI", "CF_PAGES", "SOUQAK_LOCAL_CUSTOMER_TEST", "SOUQAK_LOCAL_SHOPPER"];
    const before = environment.map(key => [key, process.env[key]]);
    let server;
    t.after(async () => {
      try {
        await server?.close();
      } finally {
        for (const [key, value] of before) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
    process.env.NODE_ENV = "test";
    delete process.env.CI;
    delete process.env.CF_PAGES;
    process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "1";
    delete process.env.SOUQAK_LOCAL_SHOPPER;

    const memberships = new Map();
    const grants = new Map();
    const deps = {
      resolveMembership: identity => memberships.get(identity.accountId) ?? null,
      resolveGrant: (member, scope) => grants.get(member.accountId)?.find(grant =>
        grant.action === scope.action && grant.parent.kind === scope.parent.kind && grant.parent.id === scope.parent.id) ?? null,
    };
    let leases = 0;
    const poolForShopper = (account, tenant) => {
      leases++;
      assert.equal(tenant, memberships.get(account)?.tenantId);
      return pools.get(account);
    };
    const start = () => startLocalShopperOrdersHttp(deps, poolForShopper, { isolatedTestPort: true });
    await assert.rejects(start(), /disabled/);
    process.env.SOUQAK_LOCAL_SHOPPER = "1";
    delete process.env.SOUQAK_LOCAL_CUSTOMER_TEST;
    await assert.rejects(start(), /disabled/);
    process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "1";
    process.env.CI = "true";
    await assert.rejects(start(), /disabled/);
    delete process.env.CI;
    process.env.CF_PAGES = "1";
    await assert.rejects(start(), /disabled/);
    delete process.env.CF_PAGES;
    process.env.NODE_ENV = "production";
    await assert.rejects(start(), /disabled/);
    process.env.NODE_ENV = "test";
    server = await start();

    const a = fixtureBrowser(server.port);
    const b = fixtureBrowser(server.port);
    const denied = { error: "denied" };
    const expectJson = async (response, status, body) => {
      const result = await response;
      assert.equal(result.status, status);
      assert.equal(result.headers["cache-control"], "private, no-store");
      assert.deepEqual(JSON.parse(result.body), body);
    };
    await expectJson(a.read(), 404, denied);
    const aIdentity = await a.signIn();
    const bIdentity = await b.signIn();
    assert.notEqual(aIdentity.accountId, bIdentity.accountId);
    const profile = await a.request("/api/customer-test/profile");
    assert.equal(profile.status, 200);
    assert.deepEqual(Object.keys(JSON.parse(profile.body)), ["email"]);
    await expectJson(a.read(), 404, denied);

    async function provision(identity, role, orders) {
      const { accountId, sessionGeneration, expiresAt } = identity;
      const member = {
        accountId, tenantId: "j1-tenant", membershipId: role, role: "shopper",
        generation: "fixture-membership-1", expiresAt,
      };
      memberships.set(accountId, member);
      const grant = (action, kind, id) => ({
        ...member, sessionGeneration, action, parent: { kind, id }, revision: "fixture-grant-1", source: "fixture",
      });
      const scopedGrants = [grant("orders.list", "account", accountId)];
      grants.set(accountId, scopedGrants);
      const password = randomBytes(32).toString("hex");
      await admin.query(`CREATE ROLE ${role} LOGIN IN ROLE sq_shopper PASSWORD '${password}'`);
      await admin.query("INSERT INTO souqak.identities VALUES ($1, $2)", [accountId, role]);
      await admin.query(`GRANT EXECUTE ON FUNCTION ${callable} TO ${role}`);
      pools.set(accountId, new pg.Pool({ ...connection, user: role, password, max: 1 }));
      for (const [index, [id, status]] of orders.entries()) {
        const key = randomUUID();
        await admin.query("INSERT INTO inventory.checkout_orders VALUES ($1,'order-merchant',$2,$3,'[{}]')",
          [accountId, key, index + 1]);
        await admin.query("INSERT INTO inventory.synthetic_order_reads VALUES ($1,'order-merchant',$2,$3,$4,$5)",
          [accountId, key, member.tenantId, id, status]);
      }
      return () => scopedGrants.push(...orders.map(([id]) => grant("orders.detail", "order", id)));
    }
    const grantOwnDetail = await provision(aIdentity, "j1_shopper_a", [["j1-own", "shipped"], ["j1-no-status", null]]);
    await provision(bIdentity, "j1_shopper_b", [["j1-foreign", "processing"]]);
    assert.equal(leases, 0);

    await expectJson(a.read("/j1-own"), 404, denied);
    assert.equal(leases, 0);
    await expectJson(a.read(), 200, { orders: [{ id: "j1-no-status" }, { id: "j1-own" }] });
    await expectJson(b.read(), 200, { orders: [{ id: "j1-foreign" }] });
    grantOwnDetail();
    await expectJson(a.read("/j1-own"), 200, { order: { id: "j1-own", status: "shipped" } });
    await expectJson(a.read("/j1-no-status"), 503, { error: "unavailable" });
    await admin.query("UPDATE inventory.synthetic_order_reads SET status = 'delivered' WHERE account_id = $1 AND order_id = 'j1-own'",
      [aIdentity.accountId]);
    await expectJson(a.read("/j1-own"), 200, { order: { id: "j1-own", status: "delivered" } });
    const beforeDenials = leases;
    await expectJson(a.read("/j1-foreign"), 404, denied);
    await expectJson(b.read("/j1-own"), 404, denied);
    const detailGrant = grants.get(aIdentity.accountId).find(grant => grant.parent.id === "j1-own");
    const tenant = detailGrant.tenantId;
    detailGrant.tenantId = "other-tenant";
    await expectJson(a.read("/j1-own"), 404, denied);
    detailGrant.tenantId = tenant;
    await expectJson(a.read("/j1-own", { referer: j1Origin + "/local-shopper/orders" }), 404, denied);
    await expectJson(a.read("", { "x-forwarded-host": j1Host }), 404, denied);
    await expectJson(a.request("/api/local-shopper/checkout-outcome/j1-own"), 404, denied);
    await expectJson(a.request(ordersPath, { intent: "change-status" }), 405, { error: "method-not-allowed" });
    delete process.env.SOUQAK_LOCAL_SHOPPER;
    await expectJson(a.read(), 404, denied);
    await expectJson(a.read("/j1-own"), 404, denied);
    process.env.SOUQAK_LOCAL_SHOPPER = "1";
    await a.act("review-sign-out");
    await a.act("sign-out", { intent: "confirm" });
    assert.equal((await a.request("/api/customer-test/profile")).status, 401);
    await expectJson(a.read(), 404, denied);
    const renewed = await a.signInAgain();
    assert.equal(renewed.accountId, aIdentity.accountId);
    assert.notEqual(renewed.sessionGeneration, aIdentity.sessionGeneration);
    await expectJson(a.read(), 404, denied);
    await expectJson(a.read("/j1-own"), 404, denied);
    assert.equal(leases, beforeDenials);
  });
});
