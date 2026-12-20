import assert from "node:assert/strict";
import { execFileSync, fork, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { sections } from "../lib/appearance.ts";

const host = "127.0.0.1";
const database = "souqak_merchant_pilot";
const admin = "sq_pilot_admin";
const generate = () => randomBytes(32).toString("hex");
const digest = session => createHash("sha256").update(session).digest("hex");

function openPool(port, user, password, db = database) {
  const require = createRequire(join(process.env.SOUQAK_APPEARANCE_PG_DEPS, "package.json"));
  const { Pool } = require("pg");
  return new Pool({ host, port, user, password, database: db,
    connectionTimeoutMillis: 2000, statement_timeout: 5000 });
}

async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}

async function serve({ dbPort, enable, fixtures, expiringSessionDigests }) {
  const next = createRequire(import.meta.url)("next");
  let app;
  const server = createServer((request, response) => app.getRequestHandler()(request, response));
  const port = await listen(server);
  const origin = "http://" + host + ":" + port;
  app = next({ dev: false, hostname: host, port });
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  process.env.SOUQAK_LOCAL_APPEARANCE = "1";
  if (enable === "on") process.env.SOUQAK_LOCAL_APPEARANCE_DRAFT = "1";
  if (enable !== "off") process.env.SOUQAK_LOCAL_APPEARANCE_PUBLISH = "1";
  if (enable !== "unbound") {
    const sessions = new Map();
    const pools = new Map();
    for (const { role, password, sessionDigest, expiresAt, selection } of fixtures) {
      sessions.set(sessionDigest, { selection: Object.freeze(selection), expiresAt });
      pools.set(selection.accountId, openPool(dbPort, role, password));
    }
    for (const key of expiringSessionDigests)
      sessions.set(key, { ...sessions.get(fixtures[0].sessionDigest) });
    process.on("message", message => {
      if (expiringSessionDigests.includes(message.expire)) {
        sessions.get(message.expire).expiresAt = Date.now();
        process.send("fixture session expired");
      }
    });
    Object.defineProperty(globalThis, "souqakMerchantAppearance", { value: Object.freeze({
      origin,
      resolve(session) {
        const entry = sessions.get(digest(session));
        return entry && Date.now() < entry.expiresAt ? entry.selection : null;
      },
      queryAs(accountId, sql, params) {
        return pools.get(accountId).query(sql, params);
      },
      async transactionAs(accountId, run) {
        const client = await pools.get(accountId).connect();
        try {
          await client.query("BEGIN");
          const result = await run((sql, params) => client.query(sql, params));
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
    }) });
  }
  if (enable === "unbound") process.env.SOUQAK_LOCAL_APPEARANCE_DRAFT = "1";
  await app.prepare();
  process.send(origin);
}

if (process.argv[2] === "serve") {
  process.once("message", config => {
    serve(config).catch(() => {
      console.error("Production appearance fixture failed to start.");
      process.exit(1);
    });
  });
} else {
  test("production appearance draft and publish with two isolated PostgreSQL stores", { timeout: 180_000 }, async t => {
    const bin = process.env.SOUQAK_PILOT_PG_BIN;
    const deps = process.env.SOUQAK_APPEARANCE_PG_DEPS;
    assert.ok(bin && isAbsolute(bin) && deps && isAbsolute(deps),
      "Set absolute paths for PostgreSQL 17 binaries and a local pg package installation");
    for (const name of ["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE", "SOUQAK_LOCAL_APPEARANCE_DRAFT",
      "SOUQAK_LOCAL_APPEARANCE_PUBLISH"])
      assert.equal(process.env[name], undefined, "Use a clean local process");
    const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
    const root = await mkdtemp(join(tmpdir(), "souqak-appearance-smoke-"));
    const data = join(root, "data");
    const passwordFile = join(root, "init-password");
    const credential = generate();
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
    let postgres, log, child, maintenance, owner;
    async function stopApp() {
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }
    }
    async function stopDatabase() {
      if (postgres?.pid && postgres.exitCode === null && postgres.signalCode === null) {
        const exited = once(postgres, "exit");
        execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 15_000 });
        await exited;
      }
    }
    t.after(async () => {
      try {
        await stopApp();
        await Promise.all([owner?.end(), maintenance?.end()]);
        await stopDatabase();
      } finally {
        await log?.close();
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    });
    await writeFile(passwordFile, credential + "\n", { mode: 0o600 });
    execFileSync(exe("initdb"), ["-D", data, "-U", admin, "--auth=scram-sha-256",
      "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8",
      "--set=shared_buffers=16MB", "--set=max_connections=20"], { env, timeout: 90_000 });
    await rm(passwordFile);
    const reservation = createServer();
    const dbPort = await listen(reservation);
    await new Promise(resolve => reservation.close(resolve));
    log = await open(join(root, "postgres.log"), "w");
    async function startDatabase() {
      postgres = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(dbPort),
        "-c", "unix_socket_directories="], { env, stdio: ["ignore", log.fd, log.fd] });
      await once(postgres, "spawn");
      maintenance = openPool(dbPort, admin, credential, "postgres");
      for (let attempt = 0; ; attempt++) {
        try {
          const { rows } = await maintenance.query("SHOW server_version");
          assert.match(rows[0].server_version, /^17\./);
          t.diagnostic("Native PostgreSQL " + rows[0].server_version);
          return;
        } catch (error) {
          if (postgres.exitCode !== null || attempt === 29) throw error;
          await delay(150);
        }
      }
    }
    await startDatabase();
    await maintenance.query("CREATE DATABASE souqak_merchant_pilot TEMPLATE template0");
    execFileSync(process.execPath, ["tools/merchant-pilot-db.mjs", "--initialize"], { env: {
      ...env, SOUQAK_PILOT_PORT: String(dbPort), SOUQAK_PILOT_ADMIN_PASSWORD: credential,
    }, timeout: 30_000 });
    owner = openPool(dbPort, admin, credential);
    const fixtures = [];
    const sessions = new Map();
    for (const [merchantId, role, source] of [
      ["pilot-cedar", "sq_pilot_inventory_a", "living"],
      ["pilot-dune", "sq_pilot_inventory_b", "market"],
    ]) {
      const accountId = merchantId + "-owner";
      const membershipVersion = merchantId + "-v1";
      const password = generate();
      const session = generate();
      try {
        await owner.query("ALTER ROLE " + role + " LOGIN PASSWORD '" + password + "'; " +
          "GRANT CONNECT ON DATABASE souqak_merchant_pilot TO " + role);
      } catch {
        throw Error("Could not provision a scoped synthetic login");
      }
      fixtures.push({ role, password, sessionDigest: digest(session), expiresAt: Date.now() + 300_000,
        selection: { accountId, merchantId, membershipVersion, source } });
      sessions.set(merchantId, session);
      await owner.query("INSERT INTO appearance_private.entitlements VALUES ($1,$2,$3,'appearance.read')",
        [accountId, merchantId, membershipVersion]);
    }
    const cedar = "pilot-cedar", dune = "pilot-dune";
    const grant = id => owner.query("INSERT INTO appearance_private.entitlements VALUES ($1,$2,$3,'appearance.save')",
      [id + "-owner", id, id + "-v1"]);
    const grantPublish = id => owner.query("INSERT INTO appearance_private.publish_entitlements VALUES ($1,$2,$3)",
      [id + "-owner", id, id + "-v1"]);
    await grant(cedar);
    await grantPublish(dune);

    // Exercise the database gates directly on a merchant login.
    const cedarLogin = openPool(dbPort, fixtures[0].role, fixtures[0].password);
    try {
      for (const table of ["drafts", "entitlements", "publish_entitlements", "reviewed_drafts", "published_versions"])
        await assert.rejects(cedarLogin.query("SELECT * FROM appearance_private." + table), { code: "42501" });
      for (const accountId of [cedar + "-owner", dune + "-owner"]) {
        const { rows } = await cedarLogin.query(
          "SELECT * FROM appearance_private.access_draft($1,$2,$3,0,$4)",
          [accountId, dune, dune + "-v1", {}]);
        assert.equal(rows[0].outcome, "denied");
        const publication = await cedarLogin.query(
          "SELECT * FROM appearance_private.publish_draft($1,$2,$3,1)",
          [accountId, dune, dune + "-v1"]);
        assert.equal(publication.rows[0].outcome, "denied");
      }
    } finally {
      await cedarLogin.end();
    }

    const expiringSaveSession = generate();
    const expiringPublishSession = generate();
    async function startApp(enable) {
      child = fork(fileURLToPath(import.meta.url), ["serve"], { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });
      const origin = Promise.race([
        once(child, "message").then(([value]) => value),
        once(child, "exit").then(() => { throw Error("Production appearance fixture exited"); }),
      ]);
      child.send({ dbPort, enable, fixtures,
        expiringSessionDigests: [expiringSaveSession, expiringPublishSession].map(digest) });
      return origin;
    }
    let origin;
    const draftPath = id => "/api/vendor/appearance/" + id + "/draft";
    const publishPath = id => "/api/vendor/appearance/" + id + "/publish";
    async function request(path, status, { method, headers, body } = {}) {
      const response = await fetch(origin + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(response.status, status, method + " " + path);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response;
    }
    const identity = id => ({ authorization: "Bearer " + sessions.get(id) });
    const load = (id, status, search = "", session = id) =>
      request(draftPath(id) + search, status, { headers: identity(session) });
    const save = (id, status, body, session = id, headers = {}) => request(draftPath(id), status, {
      method: "POST", body, headers: { ...identity(session), origin, "content-type": "application/json", ...headers },
    });
    const publish = (id, status, body, session = id, headers = {}, search = "") =>
      request(publishPath(id) + search, status, {
        method: "POST", body, headers: { ...identity(session), origin, "content-type": "application/json", ...headers },
      });
    const review = id => owner.query(`INSERT INTO appearance_private.reviewed_drafts
      SELECT merchant_id, revision, layout FROM appearance_private.drafts WHERE merchant_id = $1`, [id]);
    const versions = async () => (await owner.query(`SELECT merchant_id, revision::integer, layout
      FROM appearance_private.published_versions ORDER BY merchant_id, revision`)).rows;
    async function expireWhileBlocked(operation, session, submit) {
      const lockedDraft = await owner.connect();
      let response;
      try {
        await lockedDraft.query("BEGIN");
        await lockedDraft.query("SELECT 1 FROM appearance_private.drafts WHERE merchant_id = $1 FOR UPDATE", [cedar]);
        response = submit({ authorization: "Bearer " + session });
        let blocked = false;
        for (let attempt = 0; attempt < 50 && !blocked; attempt++) {
          const { rows } = await owner.query(`SELECT EXISTS (
            SELECT FROM pg_stat_activity WHERE usename = $1 AND wait_event_type = 'Lock'
              AND query LIKE $2
          ) AS blocked`, [fixtures[0].role, "SELECT * FROM appearance_private." + operation + "%"]);
          blocked = rows[0].blocked;
          if (!blocked) await delay(50);
        }
        assert.ok(blocked, "Command must wait for the draft lock before its session expires");
        const expired = once(child, "message");
        child.send({ expire: digest(session) });
        const [confirmation] = await expired;
        assert.equal(confirmation, "fixture session expired");
      } finally {
        await lockedDraft.query("ROLLBACK");
        lockedDraft.release();
      }
      await response;
    }
    const draft = {
      theme: "linen", heading: { ar: "مجموعة الأرز التجريبية", en: "Fictional Cedar collection" },
      sections: [...sections].reverse().map(id => ({ id, visible: id !== "about" })), products: ["chair"],
    };
    const second = { ...draft, theme: "grove", heading: { ar: "متجر الكثبان التجريبي", en: "Fictional Dune store" },
      products: ["produce"] };
    for (const enable of ["off", "unbound"]) {
      origin = await startApp(enable);
      await load(cedar, 404);
      await save(cedar, 404, { revision: 0, draft });
      await publish(cedar, 404, { revision: 1 });
      await stopApp();
    }

    origin = await startApp("on");
    const demoSession = await request("/api/dashboard/session", 204, { method: "POST", headers: { origin } });
    const cookie = demoSession.headers.get("set-cookie").split(";")[0];
    const demoPath = "/api/vendor/appearance/living";
    const demoBefore = await (await request(demoPath, 200, { headers: { cookie } })).json();
    await publish(cedar, 401, { revision: 1 }, cedar, { authorization: "", cookie });
    await request(publishPath(cedar), 403, {
      method: "POST", body: { revision: 1 }, headers: { ...identity(cedar), "content-type": "application/json" },
    });
    await publish(cedar, 404, { revision: 1 }, cedar, { forwarded: "for=192.0.2.5" });
    await publish(cedar, 415, { revision: 1 }, cedar, { "content-type": "text/plain" });
    await publish(cedar, 400, { revision: 1, draft });
    await publish(cedar, 400, { revision: 0 });
    await publish(cedar, 400, { revision: 1 }, cedar, {}, "?preview=1");
    await request(draftPath(cedar), 401, { headers: { cookie } });
    await request(draftPath(cedar), 401, {
      method: "POST", headers: { cookie, origin, "content-type": "application/json",
        "X-Session-Instance": demoSession.headers.get("x-session-instance") }, body: { revision: 0, draft },
    });
    await save(cedar, 404, { revision: 0, draft }, cedar, { origin: "http://outside.test" });
    await save(cedar, 404, { revision: 0, draft }, cedar, { forwarded: "for=192.0.2.5" });
    await save(cedar, 415, { revision: 0, draft }, cedar, { "content-type": "text/plain" });
    await save(cedar, 400, { revision: 0, draft, merchantId: dune });
    await save(cedar, 400, { revision: 0, draft: second });
    await save(cedar, 400, { revision: 0, draft: { ...draft, heading: { en: "x".repeat(4200), ar: "اختبار" } } });
    await load(cedar, 400, "?preview=1&preview=2");
    await load(cedar, 403, "", dune);
    await load(cedar, 403, "?preview=1", dune);
    await save(dune, 403, { revision: 0, draft: second }, cedar);
    await save(dune, 403, { revision: 0, draft: second });
    await load(cedar, 404, "?preview=1");
    assert.deepEqual(await (await load(cedar, 200)).json(), { revision: 0, draft: null });
    assert.deepEqual(await (await save(cedar, 200, { revision: 0, draft })).json(), { revision: 1, draft });
    await expireWhileBlocked("access_draft", expiringSaveSession, headers =>
      save(cedar, 403, { revision: 1, draft: { ...draft, theme: "grove" } }, cedar, headers));
    const afterExpiry = await owner.query("SELECT revision::integer, layout FROM appearance_private.drafts WHERE merchant_id = $1", [cedar]);
    assert.deepEqual(afterExpiry.rows, [{ revision: 1, layout: draft }]);
    await review(cedar);
    await publish(cedar, 403, { revision: 1 });
    await grantPublish(cedar);
    await publish(dune, 409, { revision: 1 });
    await save(cedar, 409, { revision: 0, draft });
    const alternative = { ...draft, theme: "signature" };
    const writes = await Promise.all([draft, alternative].map(candidate => fetch(origin + draftPath(cedar), {
      method: "POST", headers: { ...identity(cedar), origin, "content-type": "application/json" },
      body: JSON.stringify({ revision: 1, draft: candidate }), signal: AbortSignal.timeout(10_000),
    })));
    assert.deepEqual(writes.map(response => response.status).sort(), [200, 409]);
    const current = await writes.find(response => response.ok).json();
    assert.equal(current.revision, 2);
    const preview = await (await load(cedar, 200, "?preview=2")).json();
    assert.deepEqual(preview.layout, current.draft);
    assert.equal(preview.shop.id, "living");
    await load(cedar, 409, "?preview=1");
    assert.deepEqual(await (await load(dune, 200)).json(), { revision: 0, draft: null });
    await grant(dune);
    await save(dune, 200, { revision: 0, draft: second });
    const dunePreview = await (await load(dune, 200, "?preview=1")).json();
    assert.deepEqual(dunePreview.layout, second);
    await publish(dune, 403, { revision: 1 }, cedar);
    await publish(cedar, 409, { revision: 1 });
    await publish(cedar, 409, { revision: 2 });
    await publish(dune, 409, { revision: 1 });
    assert.deepEqual(await versions(), []);
    await review(cedar);
    await expireWhileBlocked("publish_draft", expiringPublishSession, headers =>
      publish(cedar, 403, { revision: 2 }, cedar, headers));
    assert.deepEqual(await versions(), []);
    await owner.query(`CREATE FUNCTION appearance_private.reject_fixture_publish() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic publish failure'; END $$;
      CREATE TRIGGER reject_fixture_publish AFTER INSERT ON appearance_private.published_versions
      FOR EACH ROW EXECUTE FUNCTION appearance_private.reject_fixture_publish()`);
    await publish(cedar, 503, { revision: 2 });
    assert.deepEqual(await versions(), []);
    await owner.query(`DROP TRIGGER reject_fixture_publish ON appearance_private.published_versions;
      DROP FUNCTION appearance_private.reject_fixture_publish()`);
    const receipts = await Promise.all([publish(cedar, 200, { revision: 2 }), publish(cedar, 200, { revision: 2 })]);
    for (const receipt of receipts) assert.deepEqual(await receipt.json(), { publishedRevision: 2 });
    const cedarVersion = { merchant_id: cedar, revision: 2, layout: current.draft };
    assert.deepEqual(await versions(), [cedarVersion]);
    await review(dune);
    await owner.query("DELETE FROM appearance_private.publish_entitlements WHERE merchant_id = $1", [dune]);
    await publish(dune, 403, { revision: 1 });
    await grantPublish(dune);
    await publish(dune, 200, { revision: 1 });
    const duneVersion = { merchant_id: dune, revision: 1, layout: second };
    assert.deepEqual(await versions(), [cedarVersion, duneVersion]);
    assert.deepEqual(await (await request(demoPath, 200, { headers: { cookie } })).json(), demoBefore);

    await owner.query(
      "UPDATE team_private.state SET payload = jsonb_set(payload, '{members,0,0}', to_jsonb($2::text)) WHERE merchant_id = $1",
      [cedar, "pilot-cedar-replacement"]);
    await load(cedar, 403, "?preview=2");
    await save(cedar, 403, { revision: 2, draft });
    await publish(cedar, 403, { revision: 2 });
    await owner.query("UPDATE souqak.memberships SET active = false WHERE merchant_id = $1", [dune]);
    await load(dune, 403);
    await save(dune, 403, { revision: 1, draft: second });
    await publish(dune, 403, { revision: 1 });
    // An old session must stay denied even if the merchant's membership returns with a new version.
    await owner.query(
      "UPDATE team_private.state SET payload = jsonb_set(payload, '{members,0,1,membershipVersion}', to_jsonb($2::text)) WHERE merchant_id = $1",
      [dune, dune + "-v2"]);
    await owner.query("UPDATE souqak.memberships SET active = true WHERE merchant_id = $1", [dune]);
    await load(dune, 403, "?preview=1");
    await publish(dune, 403, { revision: 1 });
    await owner.query("UPDATE appearance_private.entitlements SET membership_version = $2 WHERE merchant_id = $1",
      [dune, dune + "-v2"]);

    await stopApp();
    await Promise.all([owner.end(), maintenance.end()]);
    owner = maintenance = undefined;
    await stopDatabase();
    await startDatabase();
    const newSession = generate();
    const duneFixture = fixtures.find(fixture => fixture.selection.merchantId === dune);
    duneFixture.sessionDigest = digest(newSession);
    duneFixture.selection.membershipVersion = dune + "-v2";
    sessions.set(dune, newSession);
    origin = await startApp("on");
    assert.deepEqual(await (await load(dune, 200)).json(), { revision: 1, draft: second });
    assert.deepEqual((await (await load(dune, 200, "?preview=1")).json()).layout, second);
    await load(cedar, 403);
    owner = openPool(dbPort, admin, credential);
    await publish(dune, 403, { revision: 1 });
    assert.deepEqual(await versions(), [cedarVersion, duneVersion]);
    const { rows } = await owner.query("SELECT merchant_id, revision::integer, layout FROM appearance_private.drafts ORDER BY merchant_id");
    assert.deepEqual(rows, [
      { merchant_id: cedar, revision: 2, layout: current.draft },
      { merchant_id: dune, revision: 1, layout: second },
    ]);
  });
}
