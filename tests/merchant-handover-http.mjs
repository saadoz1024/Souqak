import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createAuth } from "../lib/server/auth.ts";
import { createMerchantHandover } from "../lib/server/merchant-handover.ts";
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
  const user = "handover_fixture";
  let postgres, exit, pool, log;
  t.after(async () => {
    try {
      await pool?.end();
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
  pool = new Pool({ host, port, user, password, database: "postgres", max: 2,
    connectionTimeoutMillis: 1500, statement_timeout: 5000 });
  let version;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      version = (await pool.query("SHOW server_version")).rows[0].server_version;
      break;
    } catch (error) {
      if (postgres.exitCode !== null || attempt === 29) throw error;
      await delay(150);
    }
  }
  assert.match(version, /^17\./);
  t.diagnostic("Isolated PostgreSQL " + version);
  await pool.query(await readFile(new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8"));
  return pool;
}

test("accepts a merchant handover through the protected Next.js route", { timeout: 120_000 }, async t => {
  const pool = await openDatabase(t);
  let confirmation, invitation;
  const auth = createAuth(Date.now, (_recipient, _purpose, proof) => { confirmation = proof; });
  function signIn(name) {
    const email = `${name}@merchant.example`;
    const password = randomBytes(32).toString("hex");
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(confirmation).ok);
    const login = auth.signIn(email, password);
    assert.ok(login.ok);
    return { bearer: login.session, userId: auth.resolve(login.session).accountId };
  }
  const merchantId = "prebuilt";
  const owner = signIn("owner"), recipient = signIn("recipient"), other = signIn("other");
  const grant = { permissions: ["vendor.catalog.read"], owner: false, manage: false };
  const team = createTeamRepository(pool, auth, merchantId, Date.now, (_recipient, proof) => {
    invitation = proof;
    return true;
  });
  assert.ok(await team.initialize([{ ...grant, merchantId, userId: owner.userId, owner: true, manage: true }]));
  assert.ok(await team.invite("0", owner.bearer, recipient.userId, grant));

  const host = "merchant-handover.test";
  const origin = `https://${host}`;
  const gatePassword = randomBytes(32).toString("base64url");
  const gate = "Basic " + Buffer.from("owner:" + gatePassword).toString("base64");
  const { server } = await preparePreview(protectedPreviewConfig({ SOUQAK_PREVIEW_PASSWORD: gatePassword }, host, origin, 0));
  t.after(() => server.listening && new Promise(resolve => server.close(resolve)));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  async function request({ session, proof, store = merchantId, authorization = gate, requestOrigin = origin } = {}) {
    const headers = { host, "x-forwarded-proto": "https", authorization };
    if (session) headers["x-souqak-handover-session"] = session;
    if (proof !== undefined) Object.assign(headers, { origin: requestOrigin, "content-type": "text/plain" });
    const req = httpRequest({ hostname: "127.0.0.1", port: server.address().port,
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

  const handle = createMerchantHandover(pool, auth, [merchantId]);
  // The gate consumes Basic auth. Only this loopback fixture translates its second credential.
  globalThis.souqakMerchantHandover = (incoming, store) => {
    assert.equal(incoming.headers.has("authorization"), false);
    const headers = new Headers(incoming.headers);
    const bearer = headers.get("x-souqak-handover-session");
    headers.delete("x-souqak-handover-session");
    if (bearer) headers.set("authorization", "Bearer " + bearer);
    return handle(new Request(incoming.url, {
      method: incoming.method, headers, body: incoming.body, duplex: "half",
    }), store);
  };
  t.after(() => { delete globalThis.souqakMerchantHandover; });

  const submit = { session: recipient.bearer, proof: invitation };
  assert.equal((await request({ ...submit, authorization: "Bearer " + recipient.bearer })).status, 401);
  assert.equal((await request({ ...submit, requestOrigin: "https://other.test" })).status, 403);
  assert.equal((await request({ proof: invitation })).status, 401);
  assert.equal((await request({ ...submit, session: other.bearer })).status, 403);
  assert.equal((await request({ ...submit, store: "other" })).status, 403);
  assert.equal((await request({ session: recipient.bearer })).status, 403);
  const outcomes = await Promise.all([request(submit), request(submit)]);
  assert.deepEqual(outcomes.map(response => response.status).sort(), [204, 403]);
  assert.equal((await request(submit)).status, 403);
  const view = await request({ session: recipient.bearer });
  assert.equal(view.status, 200);
  assert.match(view.headers.get("cache-control"), /no-store/);
  assert.deepEqual(view.json(), { merchantId });
  const accepted = await team.read();
  assert.equal(accepted.revision, "2");
  assert.equal(accepted.memberships.filter(member => member.userId === recipient.userId).length, 1);
  assert.equal(accepted.audit.filter(event => event.action === "accept").length, 1);
  assert.ok(await team.remove("2", owner.bearer, recipient.userId));
  assert.equal((await request({ session: recipient.bearer })).status, 403);
});
