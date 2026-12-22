import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstat, open, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createActorResolver } from "../lib/server/actor.ts";
import { createAuth } from "../lib/server/auth.ts";
import { createDashboardService } from "../lib/server/dashboard-service.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { asOf, file, runWindows, seed, within } from "./dashboard-service-fixture.mjs";

const host = "127.0.0.1";
const source = fileURLToPath(new URL("../", import.meta.url));
const ttl = 15 * 60_000;
const pauseMs = 12_000;
const requestLimit = 128;
const periods = new Set(["7d", "30d", "90d", "all"]);
const action = "factory.home.read";
const requestGrant = "WHERE user_id=$1 AND merchant_id='a' AND area='factory' AND tab='requests'";
const require = createRequire(import.meta.url);

function receipt(event, details = {}) {
  console.log(JSON.stringify({ fixture: "FAC-007", event, ...details }));
}

function unavailable(res, status) {
  res.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json" });
  res.end('{"error":"unavailable"}');
}

async function input(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > requestLimit) return null;
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && Object.keys(value).length === 2 && value.action === action && periods.has(value.period)
      ? value : null;
  } catch {
    return null;
  }
}

function transition(admin, accountId, stop) {
  let phase = "idle";
  let paused, pausedId, revocation, lateDenied, freshDenied, bVerified;
  function arm() {
    assert.equal(phase, "idle");
    phase = "armed";
    lateDenied = freshDenied = bVerified = false;
  }
  async function projected(id) {
    if (phase !== "armed") return;
    phase = "paused";
    pausedId = id;
    paused = Promise.withResolvers();
    receipt("projected", { id, pauseMs });
    const cancel = () => paused.reject(Error("Fixture stopped"));
    stop.addEventListener("abort", cancel, { once: true });
    try {
      if (stop.aborted) cancel();
      await within(paused.promise, pauseMs, "Projection pause expired");
    } finally {
      stop.removeEventListener("abort", cancel);
      if (phase === "paused") phase = "expired";
      paused = undefined;
    }
  }
  async function revoke() {
    assert.equal(phase, "paused");
    const gate = paused;
    const { rowCount } = await admin.query("DELETE FROM dashboard.entitlements " + requestGrant, [accountId]);
    assert.equal(rowCount, 1);
    assert.equal(phase, "paused", "The mutation missed the bounded pause");
    const { rows } = await admin.query(
      "SELECT tab FROM dashboard.entitlements WHERE user_id=$1 AND merchant_id='a' AND area='factory' ORDER BY tab",
      [accountId]);
    assert.deepEqual(rows.map(row => row.tab), ["home", "notifications", "products", "quotes"]);
    assert.equal(phase, "paused", "The grant check missed the bounded pause");
    revocation = Symbol();
    phase = "revoked";
    receipt("revoked", { id: pausedId, removed: "requests" });
    gate.resolve();
  }
  async function restore() {
    await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'a','factory','requests') ON CONFLICT DO NOTHING",
      [accountId]);
    revocation = undefined;
    phase = "idle";
  }
  function denied(id, revocationAtArrival) {
    if (phase !== "revoked") return;
    if (id === pausedId) lateDenied = true;
    else if (revocationAtArrival === revocation) freshDenied = true;
  }
  return {
    arm, projected, revoke, restore, denied,
    revocationAtArrival: () => revocation,
    verifiedB: () => { bVerified = true; },
    canRestore: () => phase === "revoked" && lateDenied && freshDenied && bVerified,
    phase: () => phase,
  };
}

async function run(pg, admin, connection, cookieFile, port, control, stop) {
  assert.equal((await admin.query("SHOW server_version_num")).rows[0].server_version_num, "170012");
  const clock = () => Date.parse(asOf + "T00:00:00Z");
  let proof;
  const auth = createAuth(clock, (_, __, value) => { proof = value; });
  function login() {
    const email = randomUUID() + "@example.invalid";
    const secret = randomUUID();
    assert.ok(auth.register(email, secret).ok && auth.confirm(proof).ok);
    const { session } = auth.signIn(email, secret);
    return { session, userId: auth.resolve(session).accountId };
  }
  const a = login(), b = login();
  await seed(admin, a.userId, b.userId);
  await admin.query(`ALTER ROLE k2_a PASSWORD '${connection.password}';
    ALTER ROLE k2_b PASSWORD '${connection.password}'`);
  await admin.query(await file("2026-12-13-team-state"));

  const pools = [];
  function pool(user) {
    const db = new pg.Pool({ ...connection, user, max: 1, connectionTimeoutMillis: 3000,
      query_timeout: 5000, statement_timeout: 4000 });
    db.on("error", () => stop.abort());
    pools.push(db);
    return db;
  }
  const teams = new Map();
  const teamPool = pool("fixture");
  const clients = new Map([[a.userId, pool("k2_a")], [b.userId, pool("k2_b")]]);
  const gate = transition(admin, a.userId, stop.signal);
  const operations = new Set();
  let app, listen, cookieWritten, operator, phaseReady;
  let activeCommands = 0;
  let nextRequest = 0;
  const errors = [];
  async function cleanup(work) {
    try {
      await within(Promise.resolve().then(work), 6000, "Cleanup timed out");
    } catch {
      errors.push("cleanup failed");
    }
  }
  try {
    const memberships = [];
    for (const [merchant, users] of [["a", [a, b]], ["b", [b]]]) {
      const team = createTeamRepository(teamPool, auth, merchant, clock, () => true);
      assert.ok(await team.initialize(users.map(({ userId }) => ({
        userId, merchantId: merchant, permissions: ["vendor.catalog.read"], manage: true, owner: true,
      }))));
      teams.set(merchant, team);
      memberships.push(...(await team.read()).memberships);
    }
    const actor = createActorResolver(auth, () => ({
      memberships, products: [], orders: [], requests: [], files: [],
    }));
    const ga = actor.select(a.session, "a"), gb = actor.select(b.session, "b");
    assert.ok(actor.resolveSelection(a.session, ga)?.membershipVersion);
    assert.ok(actor.resolveSelection(b.session, gb)?.membershipVersion);
    async function read(person, generation, command, id) {
      const service = createDashboardService(actor, async accountId => {
        const db = await clients.get(accountId).connect();
        return {
          async query(sql, values) {
            const result = await db.query(sql, values);
            if (id && accountId === a.userId && command.period === "7d" &&
                sql.includes("WITH allowed") && result.rows.length) await gate.projected(id);
            return result;
          },
          release: discard => db.release(discard),
        };
      }, merchant => teams.get(merchant).read(), clock);
      return service(person.session, generation, command);
    }
    const seven = { action, period: "7d" };
    const baselineA = await read(a, ga, seven);
    const baselineB = await read(b, gb, seven);
    for (const [baseline, merchant, count] of [[baselineA, "a", 8], [baselineB, "b", 4]]) {
      const rows = baseline?.tabs.find(tab => tab.id === "requests")?.items;
      assert.equal(rows?.length, count);
      assert.ok(rows.every(row => row.title.en === merchant));
    }

    const origin = `http://${host}:${port}`;
    const cookieName = "souqak-fac007-" + port;
    const cookieValue = randomBytes(32).toString("hex");
    const instance = randomBytes(16).toString("hex");
    const expires = Date.now() + ttl;
    function session(req) {
      const entries = (req.headers.cookie ?? "").split(";").map(value => value.trim())
        .filter(value => value.startsWith(cookieName + "="));
      return Date.now() < expires && entries.length === 1 && entries[0] === cookieName + "=" + cookieValue &&
        actor.resolveSelection(a.session, ga);
    }
    function lifetime(res, remaining) {
      res.writeHead(204, { "Cache-Control": "no-store", "X-Session-Instance": instance,
        "X-Session-Remaining-Ms": String(remaining) }).end();
    }
    async function handle(req, res) {
      if (stop.signal.aborted || !phaseReady) return unavailable(res, 503);
      if (req.headers.host !== `${host}:${port}` || !req.url?.startsWith("/") || req.url.startsWith("//"))
        return unavailable(res, 403);
      if (req.url === "/api/dashboard/session") {
        const post = req.method === "POST" && req.headers.origin === origin && !req.headers["transfer-encoding"] &&
          (!req.headers["content-length"] || req.headers["content-length"] === "0");
        const get = req.method === "GET" && (req.headers.origin === undefined || req.headers.origin === origin);
        const remaining = expires - Date.now();
        if ((post || get) && remaining > 0 && session(req)) {
          lifetime(res, remaining);
          receipt("session", { status: 204, phase: gate.phase(), sameInstance: true });
          return;
        }
        return unavailable(res, 403);
      }
      if (req.url === "/api/dashboard") {
        const revocationAtArrival = gate.revocationAtArrival();
        if (req.method !== "POST" || req.headers.origin !== origin || !session(req)) return unavailable(res, 403);
        if (activeCommands >= 4) return unavailable(res, 503);
        activeCommands++;
        try {
          const command = await input(req);
          if (!command) return unavailable(res, 400);
          if (!session(req)) return unavailable(res, 403);
          const id = ++nextRequest;
          const result = await read(a, ga, command, id);
          if (stop.signal.aborted) return unavailable(res, 503);
          if (!session(req)) return unavailable(res, 403);
          res.setHeader("X-FAC007-Receipt", String(id));
          if (result) {
            res.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
          } else {
            if (command.period === "7d") gate.denied(id, revocationAtArrival);
            unavailable(res, 404);
          }
          receipt("home", { id, period: command.period, status: result ? 200 : 404,
            body: result ? "scoped-home" : "unavailable", cache: "no-store" });
        } finally {
          activeCommands--;
        }
        return;
      }
      const path = req.url.split("?")[0];
      const staticAsset = /^\/_next\/static\/[A-Za-z0-9_./()\[\]%-]+$/.test(path) &&
        !path.includes("..") && !/%(?!28|29|5B|5D)/i.test(path);
      if ((req.method === "GET" || req.method === "HEAD") && (path === "/factory/home" || staticAsset)) {
        return app.getRequestHandler()(req, res);
      }
      return unavailable(res, 404);
    }

    listen = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
      req.setTimeout(5000, () => req.destroy());
      res.setTimeout(20_000, () => res.destroy());
      const operation = handle(req, res).catch(() => {
        if (res.headersSent) res.destroy();
        else unavailable(res, 503);
        receipt("request-failed");
        stop.abort();
      });
      operations.add(operation);
      void operation.finally(() => operations.delete(operation));
    });
    listen.maxConnections = 32;
    listen.listen(port, host);
    await within(once(listen, "listening"), 5000, "HTTP startup timed out");
    app = require("next")({ dev: false, dir: source, hostname: host, port, httpServer: listen });
    await within(app.prepare(), 30_000, "Next prepare timed out");
    if (stop.signal.aborted) return;
    const stopped = once(stop.signal, "abort");
    // The operator owns this directory and cookie transfer. The value never enters fixture output.
    const credential = await open(cookieFile, "wx", 0o600);
    cookieWritten = true;
    try {
      await credential.writeFile(JSON.stringify({
        name: cookieName, value: cookieValue, url: origin, path: "/", expires: Math.floor(expires / 1000),
        httpOnly: true, sameSite: "Strict", secure: false,
      }));
    } finally {
      await credential.close();
    }
    phaseReady = true;
    const timer = setTimeout(() => stop.abort(), Math.max(0, expires - Date.now()));
    receipt("ready", { origin, asOf, commands: ["arm", "revoke", "restore", "stop"] });
    try {
      operator = (async () => {
        for await (const line of control) {
          if (stop.signal.aborted) break;
          if (line === "stop") break;
          if (line === "arm") {
            gate.arm();
            receipt("armed");
          } else if (line === "revoke") {
            await gate.revoke();
            assert.deepEqual(await read(b, gb, seven), baselineB);
            gate.verifiedB();
            receipt("b-unchanged");
          } else if (line === "restore") {
            assert.ok(gate.canRestore(), "Wait for both A denials and the B control");
            await gate.restore();
            assert.deepEqual(await read(a, ga, seven), baselineA);
            receipt("a-restored");
          } else throw Error("Unknown operator command");
        }
      })().catch(() => { errors.push("operator command failed"); }).finally(() => stop.abort());
      await stopped;
    } finally {
      clearTimeout(timer);
    }
  } finally {
    phaseReady = false;
    stop.abort();
    control.close();
    if (listen?.listening) await cleanup(() => new Promise((resolve, reject) => {
      listen.close(error => error ? reject(error) : resolve());
      listen.closeAllConnections();
    }));
    await cleanup(() => Promise.all([operator, ...operations]));
    if (cookieWritten) await cleanup(() => unlink(cookieFile));
    await cleanup(() => gate.restore());
    await cleanup(() => app?.close());
    await cleanup(() => Promise.all(pools.map(db => db.end())));
    if (errors.length) throw Error("Fixture execution or cleanup failed");
  }
}

async function main() {
  const [portText, cookieFile, ...extra] = process.argv.slice(2);
  const port = Number(portText);
  const deps = process.env.SOUQAK_DASHBOARD_PG_DEPS;
  assert.ok(process.platform === "win32" && isAbsolute(deps ?? "") && extra.length === 0 &&
    /^\d{4,5}$/.test(portText) && port >= 1024 && port <= 65535 && isAbsolute(cookieFile ?? "") && cookieFile.endsWith(".local.json"));
  const folder = await lstat(dirname(cookieFile));
  assert.ok(folder.isDirectory() && !folder.isSymbolicLink());
  const pg = createRequire(join(deps, "package.json"))("pg");
  const stop = new AbortController();
  const control = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
  const cancel = () => stop.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    await runWindows(pg, (admin, connection) => run(pg, admin, connection, cookieFile, port, control, stop),
      residual => receipt("postgres-residual", residual));
    receipt("closed");
  } finally {
    control.close();
    process.stdin.pause();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

try {
  await main();
} catch {
  // Driver errors can carry SQL, paths or credentials.
  receipt("failed");
  process.exitCode = 1;
}
