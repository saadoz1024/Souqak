import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createAuth } from "../lib/server/auth.ts";
import { createLocalSavedItemsMount } from "../lib/server/local-saved-items-mount.ts";
import { createShopperBasketReader } from "../lib/server/shopper-basket-reader.ts";
import { createShopperBasketSelection } from "../lib/server/shopper-basket-selection.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

test("WEB-062 shopper service on disposable PostgreSQL 17", { timeout: 90_000 }, async t => {
  const bin = process.env.SOUQAK_WEB062_PG_BIN;
  assert.ok(bin, "Set SOUQAK_WEB062_PG_BIN to the PostgreSQL 17 bin directory");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-web062-"));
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
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 30_000 });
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

  let code;
  let now = Date.now();
  const auth = createAuth(() => now, (_, __, proof) => { code = proof; });
  function customer() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(code).ok);
    return () => {
      const result = auth.signIn(email, password);
      assert.ok(result.ok);
      return result.session;
    };
  }
  const loginA = customer();
  const loginB = customer();
  const a = loginA();
  const b = loginB();
  const aid = auth.resolve(a).accountId;
  const bid = auth.resolve(b).accountId;
  await admin.query("CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper; CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts NOLOGIN");
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await admin.query(await readFile(new URL(file, migrations), "utf8"));
  for (const [id, user] of [[aid, "shopper_a"], [bid, "shopper_b"]]) {
    const password = randomBytes(32).toString("hex");
    await admin.query(`CREATE ROLE ${user} LOGIN IN ROLE sq_shopper PASSWORD '${password}'`);
    await admin.query("INSERT INTO souqak.identities VALUES ($1,$2)", [id, user]);
    pools.set(id, new pg.Pool({ ...connection, user, password, max: 1 }));
  }
  await admin.query("INSERT INTO souqak.stores VALUES ('original-shop',true),('replacement-shop',true)");
  const seed = (product, merchant, slug) => admin.query(`
    INSERT INTO souqak.products VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',101,110,4,'store',7)`,
  [product, merchant, slug]);
  await seed("stable-product", "original-shop", "valid");
  await seed("original-product", "original-shop", "changed");
  await seed("second-product", "replacement-shop", "second");

  // Test-only adapter. Each shopper connects directly as its own login role.
  const grants = new Set([aid, bid]);
  let missingPool = false;
  let poolLookups = 0;
  const permits = (id, permission) => grants.has(id) && permission === "shopper.basket.own";
  const read = createShopperBasketReader(auth, permits, id => {
    poolLookups++;
    return missingPool ? undefined : pools.get(id);
  });
  let wroteValidLine = false;
  let afterMergeClaim;
  const basket = createShopperBasket(auth,
    (id, permission) => pools.has(id) && permission === "shopper.basket.own",
    async (id, work) => {
      const client = await pools.get(id).connect();
      let rollbackFailure;
      try {
        await client.query("BEGIN");
        const result = await work(async (sql, params) => {
          const { rows } = await client.query(sql, params);
          if (sql.includes("WITH claim AS (INSERT INTO souqak.shopper_merges") && rows.length)
            await afterMergeClaim?.(client.processID);
          if (sql.includes("INSERT INTO souqak.shopper_items") && params[1] === "valid")
            wroteValidLine = true;
          return rows;
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          rollbackFailure = rollbackError;
          throw rollbackError;
        }
        throw error;
      } finally {
        client.release(rollbackFailure);
      }
    });
  const counts = async () => (await admin.query(`
    SELECT (SELECT count(*)::int FROM souqak.shopper_baskets) AS baskets,
      (SELECT count(*)::int FROM souqak.shopper_items) AS items,
      (SELECT count(*)::int FROM souqak.shopper_merges) AS merges`)).rows[0];
  const snapshot = async () => (await admin.query(`
    SELECT
      ARRAY(SELECT to_jsonb(b) FROM souqak.shopper_baskets b ORDER BY account_id) AS baskets,
      ARRAY(SELECT to_jsonb(i) FROM souqak.shopper_items i ORDER BY account_id, slug) AS items,
      ARRAY(SELECT to_jsonb(m) FROM souqak.shopper_merges m ORDER BY merge_id) AS merges`)).rows[0];
  const denied = { name: "Error", message: "Denied" };
  const empty = { revision: "0", items: [] };
  const original = await basket.select(a, "changed");
  const stable = await basket.select(a, "valid");
  assert.deepEqual(await read(a), empty);
  assert.deepEqual(await read(b), empty);
  assert.deepEqual(await counts(), { baskets: 0, items: 0, merges: 0 });

  const saved = { slug: "changed", quantity: null, saved: true, selection: original };
  const importAction = { type: "merge", id: randomUUID(), items: [saved] };
  assert.equal(await basket.write(a, "0", importAction), "1");
  const second = await basket.select(b, "second");
  assert.equal(await basket.write(b, "0", { type: "save", slug: "second", saved: true, selection: second }), "1");
  assert.equal(await basket.write(b, "1", { type: "quantity", slug: "second", quantity: 2, selection: second }), "2");
  const beforeReads = await snapshot();
  const expiresAt = auth.resolve(b).expiresAt;
  now += 1;
  auth.signOut(a);
  const freshA = loginA();
  const freshB = loginB();
  const origin = "http://127.0.0.1:" + port;
  const headers = new Headers({ host: new URL(origin).host, origin });
  const binding = {
    origin,
    auth,
    permits,
    poolForAccount(id) {
      poolLookups++;
      return pools.get(id);
    },
  };
  const loadSaved = createLocalSavedItemsMount({ ...binding, enabled: true });
  const firstSaved = { slug: saved.slug, selection: saved.selection, priceHalalas: 101 };
  const expectedA = { revision: "1", items: [{
    ...saved, selection: { productId: "original-product", merchantId: "original-shop" }, priceHalalas: 101,
  }] };
  const expectedB = { revision: "2", items: [{
    slug: "second", quantity: 2, saved: true, priceHalalas: 101,
    selection: { productId: "second-product", merchantId: "replacement-shop" },
  }] };
  assert.deepEqual(await read(freshA), expectedA);
  assert.deepEqual(await read(freshB), expectedB);
  assert.deepEqual((await pools.get(bid).query("SELECT DISTINCT account_id FROM souqak.shopper_items")).rows,
    [{ account_id: bid }]);

  await t.test("WEB-049 runs selection through dedicated PostgreSQL logins", async () => {
    const gate = "SOUQAK_LOCAL_BASKET_SELECTION";
    const originalGate = process.env[gate];
    process.env[gate] = "1";
    try {
      const open = createShopperBasketSelection(auth, permits, id => pools.get(id));
      const owner = open(freshB);
      const shopperA = open(freshA);
      assert.deepEqual(await shopperA.read(), { revision: "1", sellers: [] });
      assert.deepEqual(await owner.toggle("2", { seller: second.merchantId }), {
        revision: "2",
        sellers: [{
          merchantId: second.merchantId, selection: "all",
          lines: [{ ...expectedB.items[0], selected: true }],
        }],
      });
      assert.equal((await open(freshB).read()).sellers[0].selection, "none");
      const openWrongLogin = createShopperBasketSelection(auth, permits, () => pools.get(aid));
      await assert.rejects(openWrongLogin(freshB).toggle("2", { seller: second.merchantId }), denied);
      assert.deepEqual(await snapshot(), beforeReads);
    } finally {
      if (originalGate === undefined) delete process.env[gate];
      else process.env[gate] = originalGate;
    }
  });

  await t.test("loads persisted Saved Items through the supervised app reader", async () => {
    const lookupsBefore = poolLookups;
    assert.deepEqual(await createLocalSavedItemsMount(binding)(headers, freshA), { status: "hidden" });
    const foreign = new Headers(headers);
    foreign.set("origin", "http://example.invalid");
    assert.deepEqual(await loadSaved(foreign, freshA), { status: "hidden" });
    assert.deepEqual(await loadSaved(headers, null), { status: "denied" });
    assert.deepEqual(await loadSaved(headers, a), { status: "denied" });
    grants.delete(aid);
    try {
      assert.deepEqual(await loadSaved(headers, freshA), { status: "denied" });
    } finally {
      grants.add(aid);
    }
    assert.equal(poolLookups, lookupsBefore);

    const wrongPool = createLocalSavedItemsMount({
      ...binding, enabled: true, poolForAccount: () => pools.get(bid),
    });
    assert.deepEqual(await wrongPool(headers, freshA), { status: "denied" });
    assert.deepEqual(await loadSaved(headers, freshA), { status: "ready", items: [firstSaved] });
    assert.deepEqual(await loadSaved(headers, freshB), {
      status: "ready",
      items: [{ slug: "second", selection: second, priceHalalas: 101 }],
    });
    assert.deepEqual(await snapshot(), beforeReads);
  });

  await t.test("rejects invalid, signed-out, and ungranted sessions before pool lookup", async () => {
    const lookupsBefore = poolLookups;
    await assert.rejects(read("invalid"), denied);
    await assert.rejects(read(a), denied);
    grants.delete(aid);
    try {
      await assert.rejects(read(freshA), denied);
    } finally {
      grants.add(aid);
    }
    assert.equal(poolLookups, lookupsBefore);
  });

  await t.test("rejects missing or mismatched login pools before reading basket rows", async () => {
    missingPool = true;
    try {
      await assert.rejects(read(freshA), denied);
    } finally {
      missingPool = false;
    }
    const statements = [];
    const wrongPoolRead = createShopperBasketReader(auth, permits, id => {
      assert.equal(id, aid);
      return {
        async connect() {
          const client = await pools.get(bid).connect();
          return {
            query(sql, params) {
              statements.push(sql);
              return client.query(sql, params);
            },
            release: destroy => client.release(destroy),
          };
        },
      };
    });
    await assert.rejects(wrongPoolRead(freshA), denied);
    assert.deepEqual(statements, ["BEGIN READ ONLY", "SELECT souqak.shopper_id() AS id", "ROLLBACK"]);
  });

  await t.test("enforces read-only and discards a client after failed cleanup", async () => {
    const pool = pools.get(aid);
    const { rows: [privileges] } = await pool.query(`
      SELECT has_function_privilege(
        'souqak.submit_basket_checkout(text,text,bigint,uuid)', 'EXECUTE') AS can_checkout`);
    assert.equal(privileges.can_checkout, true);
    let backend;
    const failingRead = createShopperBasketReader(auth, permits, () => ({
      async connect() {
        const client = await pool.connect();
        backend = client.processID;
        return {
          async query(sql, params) {
            if (sql === "ROLLBACK") throw Error("Synthetic rollback failure");
            if (sql.includes("FROM souqak.shopper_baskets")) {
              await client.query("UPDATE souqak.shopper_baskets SET revision = revision + 1");
              assert.fail("PostgreSQL should reject the update in the reader transaction");
            }
            return client.query(sql, params);
          },
          release: destroy => client.release(destroy),
        };
      },
    }));
    await assert.rejects(failingRead(freshA), { code: "25006" });
    const { rows: [replacement] } = await pool.query("SELECT pg_backend_pid() AS pid");
    assert.notEqual(replacement.pid, backend);
    assert.deepEqual(await read(freshA), expectedA);
  });

  await t.test("rolls back and releases a read when its session ends mid-query", async () => {
    const expiring = loginA();
    const pool = pools.get(aid);
    const { rows: [original] } = await pool.query("SELECT pg_backend_pid() AS pid");
    const rollbacks = [];
    const interruptedRead = createShopperBasketReader(auth, permits, () => ({
      async connect() {
        const client = await pool.connect();
        return {
          async query(sql, params) {
            if (sql === "ROLLBACK") {
              const statusBefore = client.getTransactionStatus();
              const result = await client.query(sql, params);
              rollbacks.push({
                statusBefore,
                command: result.command,
                statusAfter: client.getTransactionStatus(),
                backendPid: client.processID,
              });
              return result;
            }
            const result = await client.query(sql, params);
            if (sql.includes("FROM souqak.shopper_baskets")) auth.signOut(expiring);
            return result;
          },
          release: destroy => client.release(destroy),
        };
      },
    }));
    await assert.rejects(interruptedRead(expiring), denied);
    assert.deepEqual(rollbacks, [{
      statusBefore: "T",
      command: "ROLLBACK",
      statusAfter: "I",
      backendPid: original.pid,
    }]);
    await assert.rejects(read(expiring), denied);
    const { rows: [reused] } = await pool.query("SELECT pg_backend_pid() AS pid");
    assert.equal(reused.pid, original.pid);
    assert.deepEqual(await read(freshA), expectedA);
  });
  assert.deepEqual(await snapshot(), beforeReads);

  const before = { revision: "1", items: [{ ...saved, priceHalalas: null }] };
  await admin.query("UPDATE souqak.products SET slug = 'retired' WHERE id = 'original-product'");
  for (const [merchant, product] of [
    ["original-shop", "same-shop-replacement"],
    ["replacement-shop", "other-shop-replacement"],
  ]) {
    await t.test("rolls back a replacement from " + merchant, async () => {
      await seed(product, merchant, "changed");
      assert.deepEqual(await read(freshA), before);
      assert.deepEqual(await loadSaved(headers, freshA), {
        status: "ready",
        items: [{ ...firstSaved, priceHalalas: null }],
      });
      const failed = { type: "merge", id: randomUUID(), items: [
        { slug: "valid", quantity: null, saved: true, selection: stable }, saved,
      ] };
      wroteValidLine = false;
      await assert.rejects(basket.write(freshA, "1", failed), /Unavailable/);
      assert.ok(wroteValidLine, "the first item must be written before the mismatch");
      assert.deepEqual(await counts(), { baskets: 2, items: 2, merges: 1 });
      assert.deepEqual(await read(freshA), before);
      assert.deepEqual(await read(freshB), expectedB);
      assert.deepEqual((await admin.query("SELECT merge_id FROM souqak.shopper_merges")).rows,
        [{ merge_id: importAction.id }]);
      await admin.query("UPDATE souqak.products SET slug = id WHERE id = $1", [product]);
    });
  }

  await t.test("WEB-072 rolls back an import when a replacement commits during the write", async () => {
    const slug = "refresh-item";
    await seed("refresh-original", "original-shop", slug);
    const originalSelection = await basket.select(freshA, slug);
    const before = await snapshot();
    const priorBasket = await read(freshA);
    const importId = randomUUID();
    const action = selection => ({ type: "merge", id: importId, items: [
      { slug: "valid", quantity: 1, saved: false, selection: stable },
      { slug, quantity: 3, saved: true, ...(selection && { selection }) },
    ] });
    async function rejectAfterCatalogChange(selection, changeCatalog) {
      let changed = false;
      afterMergeClaim = async shopperPid => {
        assert.notEqual(shopperPid, admin.processID);
        await admin.query("BEGIN");
        try {
          await changeCatalog();
          await admin.query("COMMIT");
        } catch (error) {
          await admin.query("ROLLBACK");
          throw error;
        }
        changed = true;
      };
      try {
        await assert.rejects(basket.write(freshA, priorBasket.revision, action(selection)), /Unavailable/);
        assert.ok(changed);
      } finally {
        afterMergeClaim = undefined;
      }
      assert.deepEqual(await snapshot(), before);
      assert.deepEqual(await read(freshA), priorBasket);
      assert.deepEqual(await read(freshB), expectedB);
    }

    await rejectAfterCatalogChange(originalSelection, async () => {
      await admin.query("UPDATE souqak.products SET slug = 'refresh-retired' WHERE id = 'refresh-original'");
      await seed("refresh-replacement", "replacement-shop", slug);
    });
    await assert.rejects(basket.write(freshA, priorBasket.revision, action()), /Reselect/);
    assert.deepEqual(await snapshot(), before);
    const replacement = await basket.select(freshA, slug);
    assert.deepEqual(replacement, { productId: "refresh-replacement", merchantId: "replacement-shop" });

    await rejectAfterCatalogChange(replacement, () =>
      admin.query("UPDATE souqak.products SET published = false WHERE id = 'refresh-replacement'"));
    await assert.rejects(basket.select(freshA, slug), /Unavailable/);

    await admin.query("UPDATE souqak.products SET published = true WHERE id = 'refresh-replacement'");
    const reselected = await basket.select(freshA, slug);
    assert.deepEqual(reselected, replacement);
    const revision = await basket.write(freshA, priorBasket.revision, action(reselected));
    assert.equal(revision, String(Number(priorBasket.revision) + 1));
    const imported = await read(freshA);
    assert.deepEqual(imported, { revision, items: [
      ...priorBasket.items,
      { slug, quantity: 3, saved: true, selection: replacement, priceHalalas: 101 },
      { slug: "valid", quantity: 1, saved: false, selection: stable, priceHalalas: 101 },
    ] });
    await assert.rejects(basket.write(freshA, revision, action(reselected)), /Consumed/);
    assert.deepEqual(await read(freshA), imported);
    assert.deepEqual(await read(freshB), expectedB);
    const after = await snapshot();
    assert.deepEqual(after.items.filter(item => item.account_id === bid),
      before.items.filter(item => item.account_id === bid));
    assert.deepEqual(after.baskets.filter(row => row.account_id === bid),
      before.baskets.filter(row => row.account_id === bid));
    assert.deepEqual(after.merges.find(row => row.merge_id === importId),
      { merge_id: importId, account_id: aid });
  });

  await t.test("rejects an expired session at its deadline before pool lookup", async () => {
    const beforeExpiry = await snapshot();
    now = expiresAt;
    const lookupsBefore = poolLookups;
    await assert.rejects(read(b), denied);
    assert.equal(poolLookups, lookupsBefore);
    assert.deepEqual(await read(freshB), expectedB);
    assert.deepEqual(await snapshot(), beforeExpiry);
  });
});
