import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAuth } from "../lib/server/auth.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { preparePreview, protectedPreviewConfig } from "../tools/render-preview.mjs";

async function openDatabase(t) {
  const bin = process.env.SOUQAK_HANDOVER_TEST_PG_BIN;
  assert.ok(bin, "Set SOUQAK_HANDOVER_TEST_PG_BIN to the PostgreSQL 17 bin directory");
  const { Pool } = await import("pg");
  const root = await mkdtemp(join(tmpdir(), "souqak-handover-http-"));
  const data = join(root, "data");
  const executable = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const run = (name, args) => execFileSync(executable(name), args, { timeout: 30_000, stdio: "ignore" });
  const password = randomBytes(32).toString("hex");
  const passwordFile = join(root, "fixture-password");
  const user = "fixture_bootstrap";
  let postgres, exit, admin, pool, log;
  t.after(async () => {
    try {
      await pool?.end();
      await admin?.end();
      if (postgres?.pid && postgres.exitCode === null && postgres.signalCode === null) {
        run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
        await exit;
      }
    } finally {
      await log?.close();
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  await writeFile(passwordFile, password + "\n", { mode: 0o600 });
  run("initdb", ["-D", data, "-U", user, "--auth=scram-sha-256", "--pwfile=" + passwordFile,
    "--no-locale", "-E", "UTF8"]);
  await rm(passwordFile);

  const host = "127.0.0.1";
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  postgres = spawn(executable("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(postgres, "spawn");
  exit = once(postgres, "exit");
  admin = new Pool({ host, port, user, password, database: "postgres", max: 2,
    connectionTimeoutMillis: 1500, statement_timeout: 5000 });
  let version;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      version = (await admin.query("SHOW server_version")).rows[0].server_version;
      break;
    } catch (error) {
      if (postgres.exitCode !== null || attempt === 29) throw error;
      await delay(150);
    }
  }
  assert.match(version, /^17\./);
  t.diagnostic("Isolated PostgreSQL " + version);
  const dbPassword = randomBytes(32).toString("hex");
  await admin.query(`CREATE ROLE handover_fixture LOGIN PASSWORD '${dbPassword}'`);
  await admin.query("CREATE DATABASE souqak_handover_fixture OWNER handover_fixture");
  pool = new Pool({ host, port, user: "handover_fixture", password: dbPassword,
    database: "souqak_handover_fixture", max: 2, connectionTimeoutMillis: 1500, statement_timeout: 5000 });
  await pool.query(await readFile(new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8"));
  return { pool, dbPort: port, dbPassword };
}

const launcher = "tools/local-handover-preview.mjs";

async function openPreview(env) {
  const child = spawn(process.execPath, [launcher], { env, stdio: ["ignore", "pipe", "inherit"] });
  const exited = once(child, "exit");
  async function stop() {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    const port = line.match(/^Local handover preview listening on (\d+)$/)?.[1];
    if (port) return { port: Number(port), stop };
  }
  assert.fail("Local handover preview exited before listening");
}

test("accepts a protected merchant handover and keeps identity and store state across startup", { timeout: 120_000 }, async t => {
  let preview;
  t.after(() => preview?.stop());
  const { pool, dbPort, dbPassword } = await openDatabase(t);
  let confirmation, invitation;
  const auth = createAuth(Date.now, (_recipient, _purpose, proof) => { confirmation = proof; });
  function signIn(name) {
    const email = `${name}@merchant.example`;
    const password = randomBytes(32).toString("hex");
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(confirmation).ok);
    const login = auth.signIn(email, password);
    assert.ok(login.ok);
    const { accountId, expiresAt } = auth.resolve(login.session);
    const digest = createHash("sha256").update(login.session).digest("hex");
    return { bearer: login.session, userId: accountId, binding: { digest, accountId, expiresAt } };
  }
  const merchantId = "prebuilt";
  const owner = signIn("owner"), recipient = signIn("recipient"), other = signIn("other"), expired = signIn("expired");
  const grant = { permissions: ["vendor.catalog.read"], owner: false, manage: false };
  const team = createTeamRepository(pool, auth, merchantId, Date.now, (_recipient, proof) => {
    invitation = proof;
    return true;
  });
  assert.ok(await team.initialize([{ ...grant, merchantId, userId: owner.userId, owner: true, manage: true }]));
  assert.ok(await team.invite("0", owner.bearer, recipient.userId, grant));
  const secondStore = "second-store";
  const second = createTeamRepository(pool, auth, secondStore, Date.now, () => false);
  assert.ok(await second.initialize([{ ...grant, merchantId: secondStore, userId: other.userId, owner: true, manage: true }]));

  const host = "merchant-handover.test";
  const origin = `https://${host}`;
  const gatePassword = randomBytes(32).toString("base64url");
  const gate = "Basic " + Buffer.from("owner:" + gatePassword).toString("base64");
  const { server } = await preparePreview(protectedPreviewConfig({ SOUQAK_PREVIEW_PASSWORD: gatePassword }, host, origin, 0));
  t.after(() => server.listening && new Promise(resolve => server.close(resolve)));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let port = server.address().port;
  async function request({ session, proof, store = merchantId, authorization = gate, requestOrigin = origin } = {}) {
    const headers = { host, "x-forwarded-proto": "https", authorization };
    if (session) headers["x-souqak-handover-session"] = session;
    if (proof !== undefined) Object.assign(headers, { origin: requestOrigin, "content-type": "text/plain" });
    const req = httpRequest({ hostname: "127.0.0.1", port,
      path: `/api/vendor/handover/${store}`, headers, method: proof === undefined ? "GET" : "POST",
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Preview request timed out")));
    const received = once(req, "response");
    req.end(proof);
    const [response] = await received;
    const body = Buffer.concat(await Array.fromAsync(response));
    return {
      status: response.statusCode,
      headers: new Headers(response.headers),
      json: () => JSON.parse(body.toString("utf8")),
    };
  }

  const disabled = await request({ session: recipient.bearer });
  assert.equal(disabled.status, 404);
  assert.match(disabled.headers.get("cache-control"), /no-store/);

  const config = {
    dbPort, dbPassword, stores: [merchantId, secondStore],
    sessions: [owner.binding, recipient.binding, other.binding, { ...expired.binding, expiresAt: Date.now() }],
  };
  const env = {
    ...process.env, SOUQAK_PREVIEW_MODE: "local-handover", SOUQAK_PREVIEW_PASSWORD: gatePassword,
    SOUQAK_LOCAL_HANDOVER: JSON.stringify(config),
  };
  for (const invalid of [undefined, { ...config, stores: ["missing-store"] }]) {
    const result = spawnSync(process.execPath, [launcher], { encoding: "utf8", timeout: 15_000,
      env: { ...env, SOUQAK_LOCAL_HANDOVER: JSON.stringify(invalid) } });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Local handover preview failed/);
  }
  preview = await openPreview(env);
  port = preview.port;

  const submit = { session: recipient.bearer, proof: invitation };
  assert.equal((await request({ ...submit, authorization: "Bearer " + recipient.bearer })).status, 401);
  assert.equal((await request({ ...submit, requestOrigin: "https://other.test" })).status, 403);
  assert.equal((await request({ proof: invitation })).status, 401);
  assert.equal((await request({ ...submit, session: expired.bearer })).status, 401);
  assert.equal((await request({ ...submit, session: [recipient.bearer, other.bearer] })).status, 401);
  assert.equal((await request({ ...submit, session: other.bearer })).status, 403);
  assert.equal((await request({ ...submit, store: "other" })).status, 403);
  assert.equal((await request({ ...submit, store: secondStore })).status, 403);
  assert.equal((await request({ store: secondStore, session: other.bearer })).status, 200);
  assert.equal((await request({ session: recipient.bearer })).status, 403);
  const outcomes = await Promise.all([request(submit), request(submit)]);
  assert.deepEqual(outcomes.map(response => response.status).sort(), [204, 403]);
  assert.equal((await request(submit)).status, 403);
  const view = await request({ session: recipient.bearer });
  assert.equal(view.status, 200);
  assert.match(view.headers.get("cache-control"), /no-store/);
  assert.deepEqual(view.json(), { merchantId });
  await preview.stop();
  preview = await openPreview(env);
  port = preview.port;
  assert.deepEqual((await request({ session: recipient.bearer })).json(), { merchantId });
  assert.equal((await request({ ...submit, store: secondStore })).status, 403);
  assert.equal((await request(submit)).status, 403);
  assert.equal((await second.read()).revision, "0");
  const accepted = await team.read();
  assert.equal(accepted.revision, "2");
  assert.equal(accepted.memberships.filter(member => member.userId === recipient.userId).length, 1);
  assert.equal(accepted.audit.filter(event => event.action === "accept").length, 1);
  assert.ok(await team.remove("2", owner.bearer, recipient.userId));
  assert.equal((await request({ session: recipient.bearer })).status, 403);
});
