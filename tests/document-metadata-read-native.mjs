import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import { access, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  bindDocumentMetadataRead, createDocumentMetadataRead, createPostgresDocumentMetadataRead,
} from "../lib/server/document-metadata-read.ts";

const order = { kind: "order", id: "o1" };
const request = { kind: "request", id: "r1" };
const expected = id => ({ id, mediaType: "image/png", bytes: 10 });

test("disabled by default, requires trusted selection, and only projects metadata", async () => {
  const service = {
    async read(session, generation, parent, id) {
      assert.deepEqual([session, generation, parent, id], ["session", "selection", order, "d1"]);
      return { ...expected(id), storageKey: "fictional-internal-key" };
    },
  };
  const disabled = createDocumentMetadataRead(service);
  assert.equal(await disabled(() => assert.fail("resolved while disabled"), order, "d1"), null);

  const boundDisabled = bindDocumentMetadataRead(service, () => assert.fail("resolved while disabled"));
  assert.equal(await boundDisabled(order, "d1"), null);

  let active = true;
  const read = createDocumentMetadataRead(service, { enabled: true, isCurrent: () => active });
  assert.equal(await read(async () => null, order, "d1"), null);
  assert.deepEqual(await read(() => ({ session: "session", generation: "selection" }), order, "d1"), expected("d1"));
  let checks = 0;
  assert.equal(await read(() => checks++ ? null : { session: "session", generation: "selection" }, order, "d1"), null);
  checks = 0;
  assert.equal(await read(async () => {
    if (checks++) {
      await Promise.resolve();
      active = false;
    }
    return { session: "session", generation: "selection" };
  }, order, "d1"), null);
});

test("ACC-011 synthetic persisted selection on native PostgreSQL", { timeout: 90_000 }, async t => {
  const [
    { createAuth }, { createActorResolver }, { createTeamRepository },
    { createDocumentProcessor },
  ] = await Promise.all([
    import("../lib/server/auth.ts"),
    import("../lib/server/actor.ts"),
    import("../lib/server/team-repository.ts"),
    import("../lib/server/document-repository.ts"),
  ]);
  const bin = process.env.SOUQAK_ACC011_PG_BIN;
  assert.ok(bin, "Set SOUQAK_ACC011_PG_BIN to the PostgreSQL 17 bin directory");
  const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const root = await mkdtemp(join(tmpdir(), "souqak-ACC011-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const host = "127.0.0.1";
  let server, log, admin, authorityPool, port;
  const pools = new Map();
  t.after(async () => {
    try {
      await Promise.all([...pools.values()].map(pool => pool.end()).concat([authorityPool?.end(), admin?.end()]));
      for (const pool of [...pools.values(), authorityPool].filter(Boolean)) assert.equal(pool.totalCount, 0);
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          try {
            execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "-t", "10", "stop"], { timeout: 15_000 });
          } catch {
            execFileSync(exe("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "-t", "10", "stop"], { timeout: 15_000 });
          }
          await exited;
        }
      } finally {
        await log?.close();
      }
      await rm(root, { recursive: true, maxRetries: 3 });
      await assert.rejects(access(root), { code: "ENOENT" });
      if (port) {
        const probe = createServer().listen(port, host);
        await once(probe, "listening");
        await new Promise(resolve => probe.close(resolve));
      }
      t.diagnostic("Pools drained, cluster exited, loopback port released, and scratch removed");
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

  authorityPool = new pg.Pool({ ...connection, user: "fixture", password: adminPassword, max: 4 });
  const teamDb = {
    async connect() {
      const client = await authorityPool.connect();
      return {
        query: (sql, args) => client.query(sql, args),
        release: () => client.release(),
      };
    },
  };
  const db = { exec: sql => admin.query(sql) };
  const query = (sql, args = []) => admin.query(sql, args);
  await db.exec("CREATE ROLE sq_member; CREATE ROLE sq_guest; CREATE ROLE sq_publish");
  for (const path of [
    "../db/migrations/2026-12-12-merchant-boundaries.sql",
    "../db/migrations/2026-12-13-product-revision.sql",
    "../db/migrations/2026-12-13-document-metadata.sql",
    "../db/migrations/2026-12-13-document-spent.sql",
    "../db/migrations/2026-12-13-document-withdrawal.sql",
    "../db/migrations/2026-12-13-team-state.sql",
  ]) {
    await db.exec(await readFile(new URL(path, import.meta.url), "utf8"));
  }

  let confirmation;
  let now = Date.now();
  const auth = createAuth(() => now, (_address, _purpose, value) => { confirmation = value; });
  function login() {
    const secret = randomUUID();
    const email = randomUUID() + "@example.invalid";
    assert.ok(auth.register(email, secret).ok && auth.confirm(confirmation).ok);
    const result = auth.signIn(email, secret);
    assert.ok(result.ok);
    return { session: result.session, userId: auth.resolve(result.session).accountId };
  }
  const owner = login();
  const member = login();
  const merchantId = "merchant-a";
  const permissions = ["supplier.order.read", "supplier.document.read", "factory.request.read", "factory.attachment.read"];
  const team = createTeamRepository(teamDb,
    auth, merchantId, Date.now, () => true);
  assert.ok(await team.initialize([
    { userId: owner.userId, merchantId, permissions, owner: true, manage: true },
    { userId: member.userId, merchantId, permissions, owner: false, manage: false },
  ]));
  const otherMerchantId = "merchant-b";
  const otherTeam = createTeamRepository(teamDb,
    auth, otherMerchantId, () => now, () => true);
  assert.ok(await otherTeam.initialize([
    { userId: owner.userId, merchantId: otherMerchantId, permissions, owner: true, manage: true },
  ]));
  const cachedTeam = [...(await team.read()).memberships, ...(await otherTeam.read()).memberships];
  const actor = createActorResolver(auth, () => ({
    memberships: cachedTeam, orders: [], requests: [], products: [], files: [],
  }));
  const generation = actor.select(member.session, merchantId);
  const otherGeneration = actor.select(owner.session, otherMerchantId);
  assert.ok(generation && otherGeneration);

  const quoteRole = name => '"' + name.replaceAll('"', '""') + '"';
  const accounts = new Map([[member.userId, merchantId], [owner.userId, otherMerchantId]]);
  for (const accountId of accounts.keys()) {
    assert.match(accountId, /^[0-9a-f-]{36}$/);
    const role = quoteRole(accountId);

    const password = randomBytes(32).toString("hex");
    pools.set(accountId, new pg.Pool({ ...connection, user: accountId, password, max: 2 }));
    // Disposable login roles only. The application composition makes no grants.
    await db.exec(`
      CREATE ROLE ${role} LOGIN PASSWORD '${password}' IN ROLE sq_member;
      GRANT USAGE ON SCHEMA document_private TO ${role};
      GRANT SELECT(id) ON document_private.bound_ids TO ${role};
      GRANT SELECT(document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
        ON document_private.metadata TO ${role};
    `);
  }

  const processorPassword = randomBytes(32).toString("hex");
  await db.exec(`
    CREATE ROLE fixture_processor LOGIN PASSWORD '${processorPassword}';
    GRANT USAGE ON SCHEMA document_private TO fixture_processor;
    GRANT SELECT(document_id, revoked), UPDATE(revoked)
      ON document_private.metadata TO fixture_processor;
    CREATE POLICY fixture_processor_read ON document_private.metadata
      FOR SELECT TO fixture_processor USING (true);
    CREATE POLICY fixture_processor_withdraw ON document_private.metadata
      FOR UPDATE TO fixture_processor USING (true) WITH CHECK (revoked);
    CREATE TABLE fixture_selection (
      account_id uuid PRIMARY KEY,
      generation text NOT NULL,
      expires_ms bigint NOT NULL
    );
    INSERT INTO souqak.stores VALUES ('merchant-a',true), ('merchant-b',true);
    INSERT INTO souqak.orders VALUES ('o1','merchant-a','pending',NULL), ('o2','merchant-b','pending',NULL);
    INSERT INTO souqak.requests VALUES ('r1','merchant-a','open',NULL);
    INSERT INTO souqak.documents(id,merchant_id,order_id,request_id) VALUES
      ('d1','merchant-a','o1',NULL), ('d2','merchant-b','o2',NULL),
      ('f1','merchant-a',NULL,'r1'), ('f2','merchant-a',NULL,'r1');
    INSERT INTO document_private.metadata
      (document_id,merchant_id,order_id,request_id,media_type,bytes,expires_at,retain_until)
      SELECT id,merchant_id,order_id,request_id,'image/png',
        CASE WHEN id='f2' THEN 42 ELSE 10 END,'2100-01-01 UTC','2101-01-01 UTC'
      FROM souqak.documents;
    UPDATE document_private.metadata SET scan='clean',complete=true;
  `);
  for (const [accountId, merchant] of accounts) {
    await query("INSERT INTO souqak.identities VALUES ($1,$1::text::name)", [accountId]);
    await query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [accountId, merchant, permissions]);
  }
  const otherExpiry = now + 60_000;
  await query("INSERT INTO fixture_selection VALUES ($1,$2,$3), ($4,$5,$6)",
    [member.userId, generation, now + 120_000, owner.userId, otherGeneration, otherExpiry]);


  let acquisitions = 0;
  let wrongLogin = false;
  // The guarded fixture action only accepts the target. It uses the existing
  // authenticated request context to look up the persisted selection.
  const requestContext = new AsyncLocalStorage();
  let duringSelectionRead = () => {};
  const action = createPostgresDocumentMetadataRead({
    enabled: true,
    actor,
    memberships: () => cachedTeam,
    poolForAccount(accountId) {
      const pool = pools.get(wrongLogin ? owner.userId : accountId);
      assert.ok(pool);
      return {
        connect() {
          acquisitions++;
          return pool.connect();
        },
      };
    },
    async readTeam(selectedMerchant) {
      if (selectedMerchant === merchantId) return team.read();
      assert.equal(selectedMerchant, otherMerchantId);
      return otherTeam.read();
    },
    async resolveSelection() {
      const session = requestContext.getStore();
      const principal = auth.resolve(session);
      if (!principal) return null;
      const pending = authorityPool.query(
        "SELECT generation FROM fixture_selection WHERE account_id=$1 AND expires_ms>$2",
        [principal.accountId, now]);
      duringSelectionRead();
      const { rows: [selection] } = await pending;
      return selection ? { session, generation: selection.generation } : null;
    },
  });
  const invoke = (account, parent, id) => requestContext.run(account.session, () => action(parent, id));
  const read = (parent, id) => invoke(member, parent, id);
  const otherOrder = { kind: "order", id: "o2" };

  await t.test("current selection and exact order and request metadata", async () => {
    const storage = await query(`SELECT storage_key,
      has_column_privilege($1::name,'souqak.documents','storage_key','SELECT') AS reader_can_select
      FROM souqak.documents WHERE id='d1'`, [member.userId]);
    assert.deepEqual(storage.rows, [{ storage_key: "merchant-a/supplier-document/o1/d1", reader_can_select: false }]);
    assert.deepEqual(await read(order, "d1"), expected("d1"));
    assert.deepEqual(await read(request, "f1"), expected("f1"));
    assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
    assert.equal(await invoke(owner, order, "d1"), null);
    assert.equal(await action(order, "d1"), null);
  });
  await t.test("wrong parent and unrelated business are refused", async () => {
    assert.equal(await read(request, "d1"), null);
    assert.equal(await read({ kind: "order", id: "o2" }, "d2"), null);
  });
  await t.test("a lease authenticated as another account cannot read", async () => {
    wrongLogin = true;
    try {
      assert.equal(await read(order, "d1"), null);
    } finally {
      wrongLogin = false;
    }
    assert.deepEqual(await read(order, "d1"), expected("d1"));
  });
  await t.test("a persisted but stale selection generation never opens a lease", async () => {
    const before = acquisitions;
    await query("UPDATE fixture_selection SET generation=$1 WHERE account_id=$2", [randomUUID(), member.userId]);
    assert.equal(await read(order, "d1"), null);
    assert.equal(acquisitions, before);
    await query("UPDATE fixture_selection SET generation=$1 WHERE account_id=$2", [generation, member.userId]);
    assert.deepEqual(await read(order, "d1"), expected("d1"));
  });
  await t.test("a SQL membership denial refuses an otherwise current selection", async () => {
    assert.ok(actor.resolveSelection(owner.session, otherGeneration));
    await query("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [owner.userId]);
    assert.equal(await invoke(owner, otherOrder, "d2"), null);
    await query("UPDATE souqak.memberships SET active=true WHERE user_id=$1", [owner.userId]);
    assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
  });

  await t.test("concurrent account logins leave no transaction-local merchant", async () => {
    assert.deepEqual(await Promise.all([
      read(order, "d1"), invoke(owner, otherOrder, "d2"),
      read(otherOrder, "d2"), invoke(owner, order, "d1"),
    ]), [expected("d1"), expected("d2"), null, null]);
    for (const [accountId, pool] of pools) {
      assert.deepEqual((await pool.query(`
        SELECT session_user::text AS principal, current_user::text AS role,
          nullif(current_setting('souqak.merchant_id', true), '') AS merchant
      `)).rows, [{ principal: accountId, role: accountId, merchant: null }]);
    }
  });
  await t.test("SQL read permission removal and document expiry preserve other reads", async () => {
    await query("UPDATE souqak.memberships SET permissions=array_remove(permissions,'supplier.document.read') WHERE user_id=$1", [member.userId]);
    assert.equal(await read(order, "d1"), null);
    assert.deepEqual(await read(request, "f1"), expected("f1"));
    await query("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [member.userId, permissions]);
    assert.deepEqual(await read(order, "d1"), expected("d1"));
    assert.deepEqual(await read(request, "f2"), { id: "f2", mediaType: "image/png", bytes: 42 });
    await query("UPDATE document_private.metadata SET expires_at=statement_timestamp()-interval '1 second' WHERE document_id='f2'");
    assert.equal(await read(request, "f2"), null);
    assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
  });
  await t.test("ACC-010 processor withdrawal is idempotent and survives link restoration", async () => {
    const privilege = await query(`SELECT has_column_privilege($1::name,
      'document_private.metadata','revoked','UPDATE') AS can_withdraw`, [member.userId]);
    assert.deepEqual(privilege.rows, [{ can_withdraw: false }]);

    const snapshot = async () => (await query(`
      SELECT m.document_id, to_jsonb(m) - 'revoked' AS metadata, m.revoked, to_jsonb(d) AS link
      FROM document_private.metadata m JOIN souqak.documents d ON d.id=m.document_id
      ORDER BY m.document_id
    `)).rows;
    const original = await snapshot();
    for (const pool of pools.values()) {
      await assert.rejects(pool.query("UPDATE document_private.metadata SET revoked=true WHERE document_id='d1'"),
        { code: "42501" });
    }
    assert.deepEqual(await snapshot(), original);
    const writer = new pg.Client({ ...connection, user: "fixture_processor", password: processorPassword });
    await writer.connect();
    try {
      const processor = createDocumentProcessor(async work => {
        await writer.query("BEGIN");
        try {
          const result = await work((sql, args = []) => writer.query(sql, args));
          await writer.query("COMMIT");
          return result;
        } catch (error) {
          await writer.query("ROLLBACK");
          throw error;
        }
      }, () => now);
      await db.exec("UPDATE souqak.documents SET order_id=NULL, request_id='r1' WHERE id='d1'");
      const detached = await snapshot();
      assert.equal(detached[0].link.order_id, null);
      assert.equal(detached[0].link.request_id, "r1");
      assert.deepEqual(detached.slice(1), original.slice(1));
      assert.equal(await read(order, "d1"), null);
      assert.equal(await read(request, "d1"), null);
      assert.equal(await processor.revoke("d1"), true);
      assert.equal(await processor.revoke("d1"), false);
      assert.deepEqual(await snapshot(), [{ ...detached[0], revoked: true }, ...detached.slice(1)]);
      await db.exec("UPDATE souqak.documents SET order_id='o1', request_id=NULL WHERE id='d1'");
      assert.deepEqual(await snapshot(), [{ ...original[0], revoked: true }, ...original.slice(1)]);
      assert.equal(await read(order, "d1"), null);
      assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
    } finally {
      await writer.end();
    }
  });
  await t.test("durable membership loss denies a document even with cached selection", async () => {
    assert.deepEqual(await read(request, "f1"), expected("f1"));
    const before = acquisitions;
    assert.ok(await team.remove((await team.read()).revision, owner.session, member.userId));
    assert.ok(actor.resolveSelection(member.session, generation));
    assert.equal(await read(request, "f1"), null);
    assert.equal(acquisitions, before);
    assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
  });
  await t.test("a persisted selection lease expires at its exact boundary", async () => {
    now = otherExpiry - 1;
    assert.deepEqual(await invoke(owner, otherOrder, "d2"), expected("d2"));
    now = otherExpiry;
    assert.ok(actor.resolveSelection(owner.session, otherGeneration));
    const before = acquisitions;
    assert.equal(await invoke(owner, otherOrder, "d2"), null);
    assert.equal(acquisitions, before);
  });
  await t.test("sign-out during the final persisted selection lookup suppresses metadata", async () => {
    await query("UPDATE fixture_selection SET expires_ms=$1 WHERE account_id=$2", [now + 1, owner.userId]);
    assert.ok(auth.resolve(owner.session));
    const before = acquisitions;
    let lookups = 0;
    duringSelectionRead = () => {
      if (++lookups === 2) auth.signOut(owner.session);
    };
    try {
      assert.equal(await invoke(owner, otherOrder, "d2"), null);
      assert.equal(lookups, 2);
      assert.equal(acquisitions, before + 2);
    } finally {
      duringSelectionRead = () => {};
    }
  });
  assert.deepEqual((await query("SELECT session_user AS name")).rows, [{ name: "fixture" }]);
});
