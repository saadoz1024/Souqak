import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdtemp, open, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAuth } from "../lib/server/auth.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { preparePreview, protectedPreviewConfig } from "../tools/render-preview.mjs";

const loopback = "127.0.0.1";

async function within(label, milliseconds, work) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + " timed out")), milliseconds);
    });
    return await Promise.race([deadline, Promise.resolve().then(work)]);
  } finally {
    clearTimeout(timer);
  }
}

async function closeServer(server) {
  const closed = new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
  server.closeAllConnections?.();
  await within("Loopback server close", 5000, () => closed);
}

async function assertPortReleased(port) {
  const probe = createServer();
  const listening = once(probe, "listening");
  probe.listen({ host: loopback, port, exclusive: true });
  try {
    await within("Loopback port release", 5000, () => listening);
  } finally {
    if (probe.listening) await closeServer(probe);
  }
}

function running(child) {
  return child?.pid && child.exitCode === null && child.signalCode === null;
}

function trackExit(child) {
  const exited = once(child, "exit");
  void exited.catch(() => {});
  return exited;
}

async function openDatabase(t) {
  const bin = process.env.SOUQAK_HANDOVER_TEST_PG_BIN;
  assert.ok(bin, "Set SOUQAK_HANDOVER_TEST_PG_BIN to the PostgreSQL 17 bin directory");
  const { Pool } = await import("pg");
  const root = await mkdtemp(join(await realpath(tmpdir()), "souqak-handover-http-"));
  const identity = await lstat(root);
  const data = join(root, "data");
  const executable = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
  const run = (name, args, timeout = 30_000) =>
    execFileSync(executable(name), args, { timeout, killSignal: "SIGKILL", stdio: "ignore" });
  const password = randomBytes(32).toString("hex");
  const passwordFile = join(root, "fixture-password");
  const user = "fixture_bootstrap";
  let postgres, exit, admin, pool, log, port;
  async function assertScratchIdentity() {
    const current = await lstat(root);
    assert.ok(current.isDirectory() && current.dev === identity.dev && current.ino === identity.ino,
      "PostgreSQL scratch directory identity changed");
  }
  async function stopOwnedPostgres(mode) {
    await within("PostgreSQL stop ownership check", 5000, async () => {
      await assertScratchIdentity();
      assert.equal(relative(data, await realpath(data)), "", "PostgreSQL data directory was redirected");
      const [pid, directory] = (await readFile(join(data, "postmaster.pid"), "utf8")).split(/\r?\n/);
      assert.equal(Number(pid), postgres.pid, "PostgreSQL PID file does not match the owned child");
      assert.equal(relative(data, directory), "", "PostgreSQL PID file belongs to a different cluster");
    });
    if (running(postgres)) run("pg_ctl", ["-D", data, "-m", mode, "-w", "-t", "5", "stop"], 8000);
  }
  async function stopPostgres() {
    if (!postgres?.pid) return;
    try {
      if (running(postgres)) {
        try {
          await stopOwnedPostgres("fast");
          await within("Owned PostgreSQL exit", 5000, () => exit);
        } catch (error) {
          try {
            if (running(postgres)) await stopOwnedPostgres("immediate");
          } finally {
            await within("Owned PostgreSQL exit after fallback", 5000, () => exit);
          }
          throw error;
        }
      }
      await within("Owned PostgreSQL exit", 5000, () => exit);
    } finally {
      postgres.unref();
    }
  }
  async function closePools() {
    const results = await Promise.allSettled([
      within("Handover pool drain", 5000, () => pool?.end()),
      within("Handover admin pool drain", 5000, () => admin?.end()),
    ]);
    pool = admin = undefined;
    const failures = results.filter(result => result.status === "rejected");
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), "Handover pool cleanup failed");
  }
  async function assertDatabaseReleased() {
    if (!postgres?.pid) return;
    assert.ok(!running(postgres), "Owned PostgreSQL child is still running");
    assert.throws(() => process.kill(postgres.pid, 0), { code: "ESRCH" });
    await within("PostgreSQL PID file removal", 5000, () =>
      assert.rejects(lstat(join(data, "postmaster.pid")), { code: "ENOENT" }));
    await assertPortReleased(port);
  }
  t.after(async () => {
    try {
      try {
        await closePools();
      } finally {
        try {
          await stopPostgres();
        } finally {
          await within("PostgreSQL log close", 5000, () => log?.close());
          await assertDatabaseReleased();
          await within("PostgreSQL scratch identity check", 5000, assertScratchIdentity);
          await within("PostgreSQL scratch removal", 5000, () => rm(root, { recursive: true, maxRetries: 3 }));
          await assert.rejects(lstat(root), { code: "ENOENT" });
        }
      }
    } catch (error) {
      throw new Error(`PostgreSQL cleanup failed (PID ${postgres?.pid ?? "unavailable"}, ${loopback}:${port ?? "unassigned"}, scratch ${root})`,
        { cause: error });
    }
  });
  await writeFile(passwordFile, password + "\n", { mode: 0o600 });
  run("initdb", ["-D", data, "-U", user, "--auth=scram-sha-256", "--pwfile=" + passwordFile,
    "--no-locale", "-E", "UTF8"]);
  await rm(passwordFile);

  const host = loopback;
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  port = socket.address().port;
  await closeServer(socket);
  log = await open(join(root, "postgres.log"), "w");
  async function startPostgres() {
    postgres = spawn(executable("postgres"), ["-D", data, "-h", host, "-p", String(port),
      "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
    exit = trackExit(postgres);
    await once(postgres, "spawn");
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
    try {
      await closePools();
    } finally {
      await stopPostgres();
    }
    await assertDatabaseReleased();
    await startPostgres();
    pool = openPool();
    return pool;
  }
  return { pool, dbPort: port, dbPassword, restart };
}

const launcher = "tools/local-handover-preview.mjs";

async function openPreview(env) {
  const child = spawn(process.execPath, [launcher], { env, stdio: ["ignore", "pipe", "inherit"] });
  const exited = trackExit(child);
  let port;
  async function stop() {
    try {
      if (!child.pid) return;
      if (running(child)) child.kill();
      try {
        await within("Owned preview child exit", 5000, () => exited);
      } catch (error) {
        if (running(child)) child.kill("SIGKILL");
        await within("Owned preview child exit after fallback", 5000, () => exited);
        throw error;
      } finally {
        if (!running(child)) {
          assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" });
          if (port) await assertPortReleased(port);
        }
      }
    } catch (error) {
      throw new Error(`Preview cleanup failed (PID ${child.pid ?? "unavailable"}, ${loopback}:${port ?? "unassigned"})`,
        { cause: error });
    } finally {
      child.stdout.destroy();
      child.unref();
    }
  }
  const lines = createInterface({ input: child.stdout });
  try {
    await within("Local handover preview startup", 15_000, async () => {
      for await (const line of lines) {
        const announced = line.match(/^Local handover preview listening on (\d+)$/)?.[1];
        if (announced) {
          port = Number(announced);
          return;
        }
      }
      assert.fail("Local handover preview exited before listening");
    });
    return { port, stop };
  } catch (error) {
    await stop();
    throw error;
  } finally {
    lines.close();
  }
}

test("issues, accepts and cancels protected merchant invitations across restart", { timeout: 120_000 }, async t => {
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
  t.after(async () => {
    if (server.listening) {
      const { port } = server.address();
      await closeServer(server);
      await assertPortReleased(port);
    }
  });
  server.listen(0, loopback);
  await once(server, "listening");
  let port = server.address().port;
  async function request({ session, proof, issue, cancel, store = merchantId, authorization = gate,
    requestOrigin = origin } = {}) {
    const action = cancel !== undefined ? "/invitations/cancel" : issue !== undefined ? "/invitations" : "";
    const bodyToSend = action ? JSON.stringify(cancel === undefined ? issue : cancel) : proof;
    const headers = { host, "x-forwarded-proto": "https", authorization };
    if (session) headers["x-souqak-handover-session"] = session;
    if (bodyToSend !== undefined) Object.assign(headers, {
      origin: requestOrigin, "content-type": action ? "application/json" : "text/plain",
    });
    const req = httpRequest({ hostname: loopback, port,
      path: `/api/vendor/handover/${store}${action}`,
      headers, method: bodyToSend === undefined ? "GET" : "POST",
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Preview request timed out")));
    const received = once(req, "response");
    req.end(bodyToSend);
    const [response] = await received;
    const body = Buffer.concat(await Array.fromAsync(response));
    if (response.statusCode >= 400 && response.statusCode < 500) {
      assert.equal(body.length, 0, `Expected an empty ${response.statusCode} response body`);
    }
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
    const result = spawnSync(process.execPath, [launcher], { encoding: "utf8", timeout: 15_000, killSignal: "SIGKILL",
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
  const secondBefore = await second.read();
  assert.equal(secondBefore.revision, "0");
  assert.deepEqual(secondBefore.audit, []);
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
  assert.deepEqual(consumed.audit.slice(0, pending.audit.length), pending.audit);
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

  const issuedForCancellation = await request({ ...issue, session: owner.bearer,
    issue: { accountId: recipient.userId, grant } });
  assert.equal(issuedForCancellation.status, 201);
  const { proof: cancelledProof } = issuedForCancellation.json();
  assert.match(cancelledProof, /^[a-f0-9]{64}$/);
  const beforeCancellation = await restartedTeam.read();
  assert.deepEqual(beforeCancellation.audit.slice(0, consumed.audit.length), consumed.audit);
  assert.deepEqual(beforeCancellation.audit.slice(consumed.audit.length).map(({ at, ...event }) => {
    assert.ok(Number.isSafeInteger(at) && at > 0);
    return event;
  }), [
    { action: "invite", merchantId, actor: manager.userId, target: recipient.userId },
    { action: "change", merchantId, actor: owner.userId, target: manager.userId },
    { action: "invite", merchantId, actor: owner.userId, target: recipient.userId },
  ]);
  const cancel = { accountId: recipient.userId, revision: beforeCancellation.revision };
  const cancelRequest = { session: manager.bearer, cancel };
  const disabledCancellation = await request(cancelRequest);
  assert.equal(disabledCancellation.status, 404);
  assert.match(disabledCancellation.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await restartedTeam.read(), beforeCancellation);

  await preview.stop();
  const cancellationEnv = {
    ...env, SOUQAK_LOCAL_HANDOVER: JSON.stringify({ ...config, cancelInvitations: true }),
  };
  preview = await openPreview(cancellationEnv);
  port = preview.port;
  const cancelStatus = async options => (await request({ ...cancelRequest, ...options })).status;
  assert.equal(await cancelStatus({ session: undefined }), 401);
  assert.equal(await cancelStatus({ session: expired.bearer }), 401);
  assert.equal(await cancelStatus({ requestOrigin: "https://other.test" }), 403);
  assert.equal(await cancelStatus({ session: candidate.bearer }), 403);
  assert.equal(await cancelStatus({ session: other.bearer }), 403);
  assert.equal(await cancelStatus({ store: secondStore }), 403);
  assert.equal(await cancelStatus({ store: "unknown-store" }), 403);
  assert.equal(await cancelStatus({ cancel: { ...cancel, revision: final.revision } }), 403);
  assert.equal(await cancelStatus({ cancel: { ...cancel, revision: "9223372036854775808" } }), 400);
  assert.equal(await cancelStatus({ cancel: { ...cancel, accountId: "invalid" } }), 400);
  assert.equal(await cancelStatus({ cancel: { ...cancel, accountId: randomUUID() } }), 403);
  assert.deepEqual(await restartedTeam.read(), beforeCancellation);

  const cancellation = await request(cancelRequest);
  assert.equal(cancellation.status, 204);
  assert.equal(cancellation.body.length, 0);
  assert.match(cancellation.headers.get("cache-control"), /no-store/);
  const cancelled = await restartedTeam.read();
  assert.equal(cancelled.revision, String(BigInt(beforeCancellation.revision) + 1n));
  assert.deepEqual(cancelled.memberships, beforeCancellation.memberships);
  assert.deepEqual(cancelled.audit.slice(0, beforeCancellation.audit.length), beforeCancellation.audit);
  const [{ at: cancelledAt, ...cancellationEvent }, ...extraEvents] =
    cancelled.audit.slice(beforeCancellation.audit.length);
  assert.ok(Number.isSafeInteger(cancelledAt) && cancelledAt > 0);
  assert.deepEqual(extraEvents, []);
  assert.deepEqual(cancellationEvent, {
    action: "cancel", merchantId, actor: manager.userId, target: recipient.userId,
  });

  await preview.stop();
  const poolAfterCancellation = await restart();
  const teamAfterCancellation = createTeamRepository(poolAfterCancellation, auth, merchantId, Date.now, () => false);
  const secondAfterCancellation = createTeamRepository(poolAfterCancellation, auth, secondStore, Date.now, () => false);
  preview = await openPreview(cancellationEnv);
  port = preview.port;
  assert.deepEqual(await teamAfterCancellation.read(), cancelled);
  assert.deepEqual(await secondAfterCancellation.read(), secondBefore);
  assert.equal(await cancelStatus({ cancel: { ...cancel, revision: cancelled.revision } }), 403);
  assert.equal((await request({ session: recipient.bearer, proof: cancelledProof })).status, 403);
  assert.equal((await request({ session: recipient.bearer })).status, 403);
  assert.equal((await request(accept)).status, 403);
  assert.equal((await request({ session: other.bearer })).status, 403);
  assert.equal((await request({ store: secondStore, session: candidate.bearer })).status, 403);
  assert.equal((await request()).status, 401);
  for (const [store, session] of [[merchantId, manager.bearer], [merchantId, candidate.bearer], [secondStore, other.bearer]]) {
    const response = await request({ store, session });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.deepEqual(response.json(), { merchantId: store });
  }
  assert.deepEqual(await teamAfterCancellation.read(), cancelled);
  assert.deepEqual(await secondAfterCancellation.read(), secondBefore);
});
