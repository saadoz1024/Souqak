// Uses a disposable PostgreSQL 17 to verify the HTTP response to a concurrent shipment.
// SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/fulfilment-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";

import { test } from "node:test";
import { changeSellerOrder, createFulfilmentDoor, readSellerOrder } from "../lib/server/fulfilment.ts";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-native-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const appPassword = randomBytes(32).toString("hex");
  let server, log, admin, pool;
  t.after(async () => {
    try {
      await Promise.all([admin?.end(), pool?.end()]);
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          try {
            // Immediate: the data are thrown away, and writing them to a busy disk first can take longer than the time limit.
            // pg_ctl looks for the PID file, and only a server that has answered is sure to have one.
            if (admin) execFileSync(exe("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"], { timeout: 30_000 });
          } finally {
            // Whatever went wrong: a server that is left running keeps this process alive for ever. SIGQUIT comes first, because
            // a server that is killed leaves its shared memory behind (macOS, Linux). It gives its own processes 5 s to end.
            // Not on Windows: it has no shared memory to leave behind, and Node can answer with a file of the server's whole memory.
            server.kill(process.platform === "win32" ? "SIGKILL" : "SIGQUIT");
            await Promise.race([exited, delay(10_000, null, { ref: false })]);
            server.kill("SIGKILL");
            await exited;
          }
        }
      } finally {
        await log?.close();
        await rm(root, { recursive: true, force: true, maxRetries: 10 });
      }
    }
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");
  const connection = { host, port, database: "postgres", ssl: false,
    connectionTimeoutMillis: 3_000, query_timeout: 10_000 };
  for (const end = Date.now() + 60_000; !admin;) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || server.signalCode !== null || Date.now() >= end) throw error;
      await delay(150);
    }
  }
  t.diagnostic("Native PostgreSQL " + (await admin.query("SHOW server_version")).rows[0].server_version);
  const { a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { a, b, db: createDatabase(pool),
    admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

test("simultaneous shipments on different orders use one request key per merchant", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  const rights = ["vendor.order.read", "vendor.order.accept", "vendor.order.ship"];
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [rights]);
  function merchant(personId, businessId) {
    return { accountId: personId, merchantId: businessId,
      memberships: [{ userId: personId, merchantId: businessId, active: true, permissions: rights }],
      query: (sql, values) => db.query({ personId, businessId }, sql, values) };
  }
  const shopA = merchant(a.id, "shop-a");
  const shopB = merchant(b.id, "shop-b");
  async function buyer(sql, values) {
    const { rows } = await db.query({ personId: a.id }, `SELECT souqak.${sql} AS answer`, values);
    const { answer } = rows[0];
    assert.equal(answer.outcome, "ok", JSON.stringify(answer));
    return answer;
  }
  const address = { id: randomUUID(), revision: "1" };
  await buyer("add_address($1,$2::jsonb,false,20)", [address.id, JSON.stringify({ country: "SA", firstName: "Test",
    lastName: "Person", region: "riyadh", city: "Riyadh", district: null, building: "1", buildingType: "villa",
    postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" })]);
  await admin("INSERT INTO souqak.shopper_baskets (account_id) VALUES ($1) ON CONFLICT DO NOTHING", [a.id]);
  const choice = JSON.stringify({ delivery: "standard", method: "card", address });
  async function order(cups) {
    await admin(`INSERT INTO souqak.shopper_items (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      VALUES ($1,'shop-a-cup',$2,false,'shop-a-cup','shop-a',false),($1,'shop-b-cup',1,false,'shop-b-cup','shop-b',false)`, [a.id, cups]);
    const { review } = await buyer("review_checkout($1::jsonb)", [choice]);
    const { order: { id } } = await buyer("place_order($1,$2,$3::jsonb)", [randomUUID(), review.review, choice]);
    await buyer("settle_simulated_payment($1,'succeeded')", [id]);
    return id;
  }
  async function good(result) {
    const answer = await result;
    assert.equal(answer.ok, true, JSON.stringify(answer));
    return answer.value;
  }
  const read = (shop, id) => good(readSellerOrder(shop, "vendor", id));
  const change = (shop, id, input) => changeSellerOrder(shop, "vendor", id, input);
  const step = (shop, id, action, revision, fields = {}) =>
    good(change(shop, id, { action, revision, key: randomUUID(), ...fields }));
  async function pack(shop, id, split = false) {
    let part = await step(shop, id, "accept", (await read(shop, id)).revision);
    if (split) part = await step(shop, id, "pack", part.revision, { lines: [{ line: 1, quantity: 1 }] });
    part = await step(shop, id, "pack", part.revision);
    assert.equal(part.stage, "ready_to_ship");
    assert.equal(part.parcels.length, split ? 2 : 1);
    assert.ok(part.parcels.every(parcel => parcel.shippedAt === null));
    return part;
  }

  for (const [winnerIndex, description] of ["the split order ships first", "the single-parcel order ships first"].entries()) {
    await t.test(description, async () => {
      const orders = [await order(2), await order(1)];
      const packed = [await pack(shopA, orders[0], true), await pack(shopA, orders[1])];
      const loserIndex = 1 - winnerIndex;
      const winnerId = orders[winnerIndex], winnerReady = packed[winnerIndex];
      const loserId = orders[loserIndex], loserReady = packed[loserIndex];
      const otherMerchantReady = await pack(shopB, loserId);
      const key = randomUUID();
      const ship = ({ revision }) => ({ action: "ship", key, revision });
      const notices = id => admin(`SELECT kind, person_id, merchant_id FROM souqak.notifications
        WHERE subject_id=$1 AND kind IN ('shop.order.shipped', 'vendor.order.shipped') ORDER BY kind`, [id]);
      const shippedNotices = shop => [
        { kind: "shop.order.shipped", person_id: a.id, merchant_id: null },
        { kind: "vendor.order.shipped", person_id: shop.accountId, merchant_id: shop.merchantId },
      ];

      // Pause after the winner writes the key and prove that the other PostgreSQL backend waits for its transaction.
      const winnerWrote = Promise.withResolvers();
      const loserStarted = Promise.withResolvers();
      const mayCommit = Promise.withResolvers();
      const identity = { personId: a.id, businessId: "shop-a" };
      const pid = async query => (await query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const first = change({ ...shopA, query: (sql, values) => db.transaction(identity, async query => {
        const backend = await pid(query);
        const answer = await query(sql, values);
        winnerWrote.resolve(backend);
        await mayCommit.promise;
        return answer;
      }) }, winnerId, ship(winnerReady));
      let second;
      let blocked = false;
      try {
        const winnerPid = await Promise.race([winnerWrote.promise, first]);
        assert.equal(typeof winnerPid, "number", JSON.stringify(winnerPid));
        const losingMerchant = { ...shopA, query: (sql, values) => db.transaction(identity, async query => {
          loserStarted.resolve(await pid(query));
          return query(sql, values);
        }) };
        const door = createFulfilmentDoor(async () => losingMerchant, "http://localhost");
        const post = new Request(`http://localhost/api/vendor/orders/${loserId}`, {
          method: "POST", headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" },
          body: JSON.stringify(ship(loserReady)),
        });
        second = door(post, ["POST"], (shop, input) => change(shop, loserId, input));
        const loserPid = await Promise.race([loserStarted.promise, second]);
        assert.equal(typeof loserPid, "number", JSON.stringify(loserPid));
        assert.notEqual(loserPid, winnerPid);
        for (let tries = 0; tries < 100 && !blocked; tries++) {
          const [row] = await admin("SELECT $1 = ANY(pg_blocking_pids($2)) AS blocked", [winnerPid, loserPid]);
          blocked = row.blocked;
          if (!blocked) await delay(25);
        }
      } finally {
        mayCommit.resolve();
        await Promise.all([first, second]);
      }
      assert.ok(blocked, "the second order must contend on the first transaction's merchant key");

      const winner = await good(first);
      const loser = await second;
      assert.equal(loser.status, 409);
      assert.deepEqual(await loser.json(), { error: "conflict" });
      assert.equal(winner.status, "shipped");
      assert.equal(BigInt(winner.revision), BigInt(winnerReady.revision) + 1n);
      assert.deepEqual(winner.parcels.map(({ number, lines }) => ({ number, lines })),
        winnerReady.parcels.map(({ number, lines }) => ({ number, lines })));
      assert.ok(winner.parcels.every(parcel => parcel.shippedAt));
      assert.deepEqual(await change(shopA, winnerId, ship(winnerReady)), await first);
      assert.deepEqual(await change(shopA, loserId, ship(loserReady)), { ok: false, code: "conflict" });
      assert.deepEqual(await read(shopA, winnerId), winner);
      assert.deepEqual(await read(shopA, loserId), loserReady);
      assert.deepEqual(await read(shopB, loserId), otherMerchantReady);
      assert.deepEqual(await notices(winnerId), shippedNotices(shopA));
      assert.deepEqual(await notices(loserId), []);

      const otherShipment = await good(change(shopB, loserId, ship(otherMerchantReady)));
      assert.equal(otherShipment.status, "shipped");
      assert.deepEqual(await read(shopA, loserId), loserReady);
      assert.deepEqual(await notices(loserId), shippedNotices(shopB));
      assert.deepEqual(await admin(`SELECT merchant_id, order_id, action FROM souqak.fulfilment_actions
        WHERE request_key=$1 ORDER BY merchant_id`, [key]), [
        { merchant_id: "shop-a", order_id: winnerId, action: "ship" },
        { merchant_id: "shop-b", order_id: loserId, action: "ship" },
      ]);
    });
  }
});
