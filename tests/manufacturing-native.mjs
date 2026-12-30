// Who sees a factory's copy of a manufacturing request and its files, on a real PostgreSQL 17 and through the app's own login.
// The rest is in tests/manufacturing.mjs, on the embedded database.
// SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/manufacturing-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { changeManufacturing, listManufacturing, readManufacturing, readRequestFiles } from "../lib/server/manufacturing.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-manufacturing-"));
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
  // One connection, so that every person here follows another one on it.
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 1,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { a, db: createDatabase(pool),
    admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

const supplierRights = ["supplier.manufacturing.read", "supplier.manufacturing.write", "supplier.manufacturing.send"];
const factoryRights = ["factory.request.read"];
const fileRights = [...factoryRights, "factory.attachment.read"];
const label = en => ({ ar: `${en} بالعربية`, en });

test("a factory's requests stay with its own members", { timeout: 120_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  await admin("UPDATE souqak.memberships SET permissions = $2 WHERE user_id = $1", [a.id, supplierRights]);
  // Who names a factory in a draft must also be allowed to see the factories.
  await admin("INSERT INTO dashboard.entitlements VALUES ($1,'shop-a','supplier','home') ON CONFLICT DO NOTHING", [a.id]);
  await admin("INSERT INTO directory.entitlements VALUES ($1,'shop-a','supplier.factories.read') ON CONFLICT DO NOTHING", [a.id]);
  await admin("INSERT INTO souqak.stores (id, active) VALUES ('fab-a', true), ('fab-b', true)");
  await admin("INSERT INTO souqak.identities (user_id) VALUES ('person-anna'), ('person-bob'), ('person-dual'), ('person-files-a'), ('person-files-b')");
  await admin(`INSERT INTO souqak.memberships VALUES ('person-anna', 'fab-a', true, $1), ('person-bob', 'fab-b', true, $1),
    ('person-dual', 'fab-a', true, $1), ('person-dual', 'fab-b', true, $1),
    ('person-files-a', 'fab-a', true, $2), ('person-files-b', 'fab-b', true, $2)`, [factoryRights, fileRights]);
  for (const letter of ["a", "b"])
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1, 'factory', $2, true)",
      [`fab-${letter}`, JSON.stringify({ id: `maker-${letter}`, name: label(`Factory ${letter}`), city: label("Jeddah"),
        products: [], capabilities: [], leadDays: 20, minimumUnits: 200 })]);
  await admin("UPDATE directory.profiles SET listed = true, approved_revision = revision WHERE merchant_id IN ('fab-a', 'fab-b')");

  // The rights are what the server read earlier, and they never change here. So the database has to refuse by itself.
  // `connected` is the business the connection is opened for.
  const member = (accountId, merchantId, permissions = factoryRights, connected = merchantId) => ({
    accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: connected }, sql, values),
  });
  const anna = member("person-anna", "fab-a");
  const list = who => listManufacturing("factory", who, new URLSearchParams());
  const read = (who, id) => readManufacturing("factory", who, id);
  async function good(result) {
    const answer = await result;
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value;
  }
  /** A scanned draft of the supplier, as an upload leaves it. Answers what a person who may open it sees. */
  async function upload(name, bytes) {
    const id = `f-${randomUUID()}`;
    await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, name, media_type, bytes, sha256, storage_key, scan,
      uploaded_by, upload_key) VALUES ($1, 'shop-a', 'manufacturing-attachment', $2, 'application/pdf', $3, $4, $5, 'clean', $6, $7)`,
    [id, name, bytes, "a".repeat(64), randomUUID(), a.id, randomUUID()]);
    return { id, name, bytes };
  }
  /** Sends a request to one factory, with files. Answers the id of the factory's copy, and the number. */
  async function sent(factory, picture, file) {
    const supplier = member(a.id, "shop-a", supplierRights);
    const change = (id, input) => good(changeManufacturing("supplier", supplier, id, { key: randomUUID(), ...input }));
    const draft = await change(null, { factories: [factory], category: label("Clothing"), productType: label("Hoodie"),
      sku: `sku-${factory}`, quantity: 500, color: label("Navy"), sizes: "S/M/L/XL", print: label("Embroidery"),
      fabric: label("Heavy cotton"), notes: "Synthetic", speed: "normal", packaging: "custom", requirements: "Synthetic",
      picture: picture.id, files: [file.id] });
    const { offers, number } = await change(draft.id, { action: "send", revision: draft.revision });
    assert.equal(offers.length, 1);
    return { id: offers[0].id, number };
  }
  const filesOfA = [await upload("picture-a.pdf", 1000), await upload("pattern-a.pdf", 2000)];
  const filesOfB = [await upload("picture-b.pdf", 3000), await upload("pattern-b.pdf", 4000)];
  const ofA = await sent("maker-a", ...filesOfA);
  const ofB = await sent("maker-b", ...filesOfB);
  /** The list holds this one request and counts no other. */
  async function onlyHas(who, own, other) {
    const answer = await good(list(who));
    assert.deepEqual(answer.items.map(item => [item.id, item.number]), [[own.id, own.number]]);
    assert.equal(answer.total, 1);
    assert.deepEqual(answer.counts, { new: 1, review: 0, ready: 0, progress: 0, completed: 0, cancelled: 0 });
    for (const hidden of [other.id, answer.skus.includes("sku-maker-a") ? "sku-maker-b" : "sku-maker-a"])
      assert.ok(!JSON.stringify(answer).includes(hidden), `${who.accountId} sees ${hidden}`);
  }
  const connection = async who => (await who.query(`SELECT pg_backend_pid() AS pid, session_user::text AS login,
    current_user::text AS role, (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS above`)).rows[0];

  await t.test("the app's own login does the work", async () => {
    const { login, role, above } = await connection(anna);
    assert.deepEqual({ login, role, above }, { login: "souqak_app", role: "souqak_app", above: false });
  });

  await t.test("a member lists and opens the request of the own factory", async () => {
    await onlyHas(anna, ofA, ofB);
    const page = await good(read(anna, ofA.id));
    assert.deepEqual([page.id, page.number, page.status, page.specification.sku], [ofA.id, ofA.number, "new", "sku-maker-a"]);
  });

  await t.test("a member of another factory gets no row, no count and the answer of an unknown id", async () => {
    const bob = member("person-bob", "fab-b");
    await onlyHas(bob, ofB, ofA);
    const unknown = await read(bob, randomUUID());
    assert.deepEqual(unknown, { ok: false, code: "missing" });
    assert.deepEqual(await read(bob, ofA.id), unknown);
    // The server believes this person belongs to fab-a. The database does not.
    const liar = member("person-bob", "fab-a");
    assert.deepEqual(await list(liar), { ok: false, code: "denied" });
    assert.deepEqual(await read(liar, ofA.id), { ok: false, code: "denied" });
  });

  await t.test("a person with two factories sees only the one they are connected for", async () => {
    const [forA, forB] = ["fab-a", "fab-b"].map(store => member("person-dual", store));
    await onlyHas(forA, ofA, ofB);
    await good(read(forA, ofA.id));
    await onlyHas(forB, ofB, ofA);
    assert.deepEqual(await read(forB, ofA.id), await read(forB, randomUUID()));
    assert.deepEqual(await read(forB, ofA.id), { ok: false, code: "missing" });
    // Asking for fab-a on a connection that is open for fab-b.
    const mixed = member("person-dual", "fab-a", factoryRights, "fab-b");
    assert.deepEqual(await list(mixed), { ok: false, code: "denied" });
    assert.deepEqual(await read(mixed, ofA.id), { ok: false, code: "denied" });
  });

  await t.test("the next list and read are refused when the membership has ended", async () => {
    const { pid } = await connection(anna);
    await onlyHas(anna, ofA, ofB);
    await good(read(anna, ofA.id));
    await admin("UPDATE souqak.memberships SET active = false WHERE user_id = 'person-anna' AND merchant_id = 'fab-a'");
    assert.deepEqual(await list(anna), { ok: false, code: "denied" });
    assert.deepEqual(await read(anna, ofA.id), { ok: false, code: "denied" });
    assert.equal((await connection(anna)).pid, pid, "the same connection of the pool");
    // Only this membership ended.
    await good(read(member("person-dual", "fab-a"), ofA.id));
  });

  const ownerA = member("person-files-a", "fab-a", fileRights);
  const specification = async (who, id) => (await good(read(who, id))).specification;

  await t.test("a member with the file right gets the request's files, the picture first", async () => {
    assert.deepEqual(await readRequestFiles(ownerA, await specification(ownerA, ofA.id)), filesOfA);
  });

  await t.test("a member without the file right gets no files", async () => {
    const viewer = member("person-dual", "fab-a");
    const own = await specification(viewer, ofA.id);
    assert.deepEqual([own.picture, own.files], [null, null]);
    assert.equal(await readRequestFiles(viewer, own), null);
    // Even when this person knows the ids.
    assert.deepEqual(await readRequestFiles(viewer, await specification(ownerA, ofA.id)), []);
  });

  await t.test("a member of another factory gets only the files of the own request", async () => {
    const ownerB = member("person-files-b", "fab-b", fileRights);
    assert.deepEqual(await readRequestFiles(ownerB, await specification(ownerB, ofB.id)), filesOfB);
    assert.deepEqual(await readRequestFiles(ownerB, await specification(ownerA, ofA.id)), []);
  });

  await t.test("the files are gone when the file right or the membership has ended", async () => {
    const earlier = await specification(ownerA, ofA.id);
    const change = (active, permissions) => admin(`UPDATE souqak.memberships SET active = $1, permissions = $2
      WHERE user_id = 'person-files-a' AND merchant_id = 'fab-a'`, [active, permissions]);
    await change(true, factoryRights);
    assert.deepEqual(await readRequestFiles(ownerA, earlier), []);
    assert.equal(await readRequestFiles(ownerA, await specification(ownerA, ofA.id)), null);
    await change(true, fileRights);
    assert.deepEqual(await readRequestFiles(ownerA, earlier), filesOfA);
    await change(false, fileRights);
    assert.deepEqual(await readRequestFiles(ownerA, earlier), []);
    assert.deepEqual(await read(ownerA, ofA.id), { ok: false, code: "denied" });
  });
});
