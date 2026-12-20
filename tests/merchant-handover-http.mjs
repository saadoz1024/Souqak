import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
  async function stopPostgres() {
    if (postgres?.pid && postgres.exitCode === null && postgres.signalCode === null) {
      run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
      await exit;
    }
  }
  t.after(async () => {
    try {
      await pool?.end();
      await admin?.end();
      await stopPostgres();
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
  async function startPostgres() {
    postgres = spawn(executable("postgres"), ["-D", data, "-h", host, "-p", String(port),
      "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
    await once(postgres, "spawn");
    exit = once(postgres, "exit");
    admin = new Pool({ host, port, user, password, database: "postgres", max: 2,
      connectionTimeoutMillis: 1500, statement_timeout: 5000 });
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const { rows } = await admin.query("SHOW server_version");
        assert.match(rows[0].server_version, /^17\./);
        return rows[0].server_version;
      } catch (error) {
        if (postgres.exitCode !== null || attempt === 29) throw error;
        await delay(150);
      }
    }
  }
  t.diagnostic("Isolated PostgreSQL " + await startPostgres());
  const dbPassword = randomBytes(32).toString("hex");
  await admin.query(`CREATE ROLE handover_fixture LOGIN PASSWORD '${dbPassword}'`);
  await admin.query("CREATE DATABASE souqak_handover_fixture OWNER handover_fixture");
  const openPool = () => new Pool({ host, port, user: "handover_fixture", password: dbPassword,
    database: "souqak_handover_fixture", max: 2, connectionTimeoutMillis: 1500, statement_timeout: 5000 });
  pool = openPool();
  await pool.query(await readFile(new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8"));
  async function restart() {
    await pool.end();
    pool = undefined;
    await admin.end();
    admin = undefined;
    await stopPostgres();
    await startPostgres();
    pool = openPool();
    return pool;
  }
  return { pool, dbPort: port, dbPassword, restart };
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

test("accepts a protected merchant handover and consumes an issued proof once after restart", { timeout: 120_000 }, async t => {
  let preview;
  t.after(() => preview?.stop());
  const { pool, dbPort, dbPassword, restart } = await openDatabase(t);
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
  const candidate = signIn("candidate"), manager = signIn("manager");
  const grant = { permissions: ["vendor.catalog.read"], owner: false, manage: false };
  const scopedPermissions = [...grant.permissions, "vendor.team.invite"];
  const team = createTeamRepository(pool, auth, merchantId, Date.now, (_recipient, proof) => {
    invitation = proof;
    return true;
  });
  assert.ok(await team.initialize([
    { merchantId, userId: owner.userId, permissions: scopedPermissions, owner: true, manage: true },
    { merchantId, userId: manager.userId, permissions: scopedPermissions, owner: false, manage: true },
  ]));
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
  async function request({ session, proof, issue, store = merchantId, authorization = gate,
    requestOrigin = origin } = {}) {
    const bodyToSend = issue === undefined ? proof : JSON.stringify(issue);
    const headers = { host, "x-forwarded-proto": "https", authorization };
    if (session) headers["x-souqak-handover-session"] = session;
    if (bodyToSend !== undefined) Object.assign(headers, {
      origin: requestOrigin, "content-type": issue === undefined ? "text/plain" : "application/json",
    });
    const req = httpRequest({ hostname: "127.0.0.1", port,
      path: `/api/vendor/handover/${store}` + (issue === undefined ? "" : "/invitations"),
      headers, method: bodyToSend === undefined ? "GET" : "POST",
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Preview request timed out")));
    const received = once(req, "response");
    req.end(bodyToSend);
    const [response] = await received;
    const body = Buffer.concat(await Array.fromAsync(response));
    return {
      status: response.statusCode,
      headers: new Headers(response.headers),
      body,
      json: () => JSON.parse(body.toString("utf8")),
    };
  }

  const disabled = await request({ session: recipient.bearer });
  assert.equal(disabled.status, 404);
  assert.match(disabled.headers.get("cache-control"), /no-store/);

  const config = {
    dbPort, dbPassword, stores: [merchantId, secondStore],
    sessions: [owner.binding, recipient.binding, other.binding, manager.binding, candidate.binding,
      { ...expired.binding, expiresAt: Date.now() }],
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

  const issue = { session: manager.bearer, issue: { accountId: candidate.userId, grant } };
  const issuanceDisabled = await request(issue);
  assert.equal(issuanceDisabled.status, 404);
  assert.match(issuanceDisabled.headers.get("cache-control"), /no-store/);

  const submit = { session: recipient.bearer, proof: invitation };
  assert.equal((await request({ ...submit, authorization: "Bearer " + recipient.bearer })).status, 401);
  assert.equal((await request({ ...submit, requestOrigin: "https://other.test" })).status, 403);
  assert.equal((await request({ proof: invitation })).status, 401);
  assert.equal((await request({ ...submit, session: expired.bearer })).status, 401);
  assert.equal((await request({ ...submit, session: [recipient.bearer, other.bearer] })).status, 401);
  assert.equal((await request({ ...submit, session: other.bearer })).status, 403);
  assert.equal((await request({ ...submit, store: "other" })).status, 403);
  assert.equal((await request({ ...submit, store: secondStore })).status, 403);
  const otherView = await request({ store: secondStore, session: other.bearer });
  assert.equal(otherView.status, 200);
  assert.deepEqual(otherView.json(), { merchantId: secondStore });
  assert.equal((await request({ session: recipient.bearer })).status, 403);
  const outcomes = await Promise.all([request(submit), request(submit)]);
  assert.deepEqual(outcomes.map(response => response.status).sort(), [204, 403]);
  assert.equal(outcomes.find(response => response.status === 204).body.length, 0);
  assert.equal((await request(submit)).status, 403);
  const view = await request({ session: recipient.bearer });
  assert.equal(view.status, 200);
  assert.match(view.headers.get("cache-control"), /no-store/);
  assert.deepEqual(view.json(), { merchantId });
  await preview.stop();
  const issuanceEnv = {
    ...env, SOUQAK_LOCAL_HANDOVER: JSON.stringify({ ...config, issueInvitations: true }),
  };
  preview = await openPreview(issuanceEnv);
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

  const status = async options => (await request({ ...issue, ...options })).status;
  assert.equal(await status({ session: undefined }), 401);
  assert.equal(await status({ session: expired.bearer }), 401);
  assert.equal(await status({ requestOrigin: "https://other.test" }), 403);
  assert.equal(await status({ session: other.bearer }), 403);
  assert.equal(await status({ store: secondStore }), 403);
  assert.equal(await status({ store: secondStore, session: other.bearer }), 403);
  assert.equal(await status({ issue: { ...issue.issue, owner: true } }), 400);
  assert.equal(await status({ issue: { ...issue.issue, padding: "x".repeat(2048) } }), 400);
  assert.equal(await status({ issue: { ...issue.issue, accountId: randomUUID() } }), 403);
  assert.equal(await status({ issue: { ...issue.issue, grant: { ...grant, owner: true, manage: true } } }), 403);
  assert.equal(await status({
    issue: { ...issue.issue, grant: { ...grant, permissions: ["vendor.catalog.publish"] } },
  }), 403);
  assert.equal((await team.read()).revision, "3");
  assert.equal((await second.read()).revision, "0");

  const attempts = await Promise.all([request(issue), request(issue)]);
  assert.deepEqual(attempts.map(response => response.status).sort(), [201, 403]);
  const issued = attempts.find(response => response.status === 201);
  assert.match(issued.headers.get("cache-control"), /no-store/);
  const { proof: candidateProof } = issued.json();
  assert.deepEqual(issued.json(), { proof: candidateProof });
  assert.match(candidateProof, /^[a-f0-9]{64}$/);
  assert.equal(await status({ session: candidate.bearer, issue: undefined, proof: candidateProof,
    store: secondStore }), 403);
  assert.equal(await status({ session: other.bearer, issue: undefined, proof: candidateProof }), 403);
  const accept = { session: candidate.bearer, proof: candidateProof };
  const pending = await team.read();
  assert.equal(pending.revision, "4");
  assert.equal(pending.memberships.some(member => member.userId === candidate.userId), false);
  assert.deepEqual(pending.audit.map(({ at, ...event }) => {
    assert.ok(Number.isSafeInteger(at) && at > 0);
    return event;
  }), [
    { action: "invite", merchantId, actor: owner.userId, target: recipient.userId },
    { action: "accept", merchantId, actor: recipient.userId, target: recipient.userId },
    { action: "remove", merchantId, actor: owner.userId, target: recipient.userId },
    { action: "invite", merchantId, actor: manager.userId, target: candidate.userId },
  ]);

  await preview.stop();
  const restartedPool = await restart();
  const restartedTeam = createTeamRepository(restartedPool, auth, merchantId, Date.now, () => false);
  assert.deepEqual(await restartedTeam.read(), pending);
  preview = await openPreview(issuanceEnv);
  port = preview.port;
  assert.equal((await request({ session: candidate.bearer })).status, 403);
  const accepts = await Promise.all([request(accept), request(accept)]);
  assert.deepEqual(accepts.map(response => response.status).sort(), [204, 403]);
  assert.equal(accepts.find(response => response.status === 204).body.length, 0);
  assert.equal((await request(accept)).status, 403);
  const consumed = await restartedTeam.read();
  assert.equal(consumed.revision, "5");
  const candidateMemberships = consumed.memberships.filter(member => member.userId === candidate.userId);
  assert.equal(candidateMemberships.length, 1);
  assert.deepEqual(candidateMemberships[0].permissions, grant.permissions);
  const acceptanceEvents = consumed.audit.slice(pending.audit.length);
  assert.equal(acceptanceEvents.length, 1);
  const { at, ...acceptanceEvent } = acceptanceEvents[0];
  assert.ok(Number.isSafeInteger(at) && at > 0);
  assert.deepEqual(acceptanceEvent, {
    action: "accept", merchantId, actor: candidate.userId, target: candidate.userId,
  });
  assert.deepEqual((await request({ session: candidate.bearer })).json(), { merchantId });
  assert.equal(await status(), 403);

  const revocable = await request({ ...issue, issue: { accountId: recipient.userId, grant } });
  assert.equal(revocable.status, 201);
  const { proof: revocableProof } = revocable.json();
  assert.deepEqual(revocable.json(), { proof: revocableProof });
  assert.ok(await restartedTeam.change("6", owner.bearer, manager.userId, { ...grant, manage: true }));
  assert.equal(await status({ issue: { accountId: recipient.userId, grant } }), 403);
  assert.equal((await request({ session: recipient.bearer, proof: revocableProof })).status, 403);
  const final = await restartedTeam.read();
  assert.equal(final.revision, "7");
  assert.deepEqual(final.memberships.find(member => member.userId === candidate.userId).permissions, grant.permissions);
  assert.equal(final.audit.filter(event => event.action === "invite").length, 3);
});
