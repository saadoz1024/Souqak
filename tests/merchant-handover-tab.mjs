import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import test from "node:test";
import { GET } from "../app/api/vendor/handover/[store]/route.ts";
import { createAuth } from "../lib/server/auth.ts";
import { createMerchantHandover } from "../lib/server/merchant-handover.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";

const store = "synthetic-team";
const route = "/api/vendor/handover/" + store;
const host = "127.0.0.1";
const pageHtml = `<!doctype html><html lang="en"><title>Team access fixture</title>
<main><h1>Team access fixture</h1><p id="status" role="status"></p><p id="store"></p></main>
<script>
  const status = document.querySelector("#status");
  const store = document.querySelector("#store");
  async function refresh() {
    try {
      const response = await fetch(${JSON.stringify(route)}, { cache: "no-store" });
      store.textContent = response.ok ? (await response.json()).merchantId : "";
      status.textContent = String(response.status);
    } catch {
      store.textContent = "";
      status.textContent = "Unavailable";
    } finally {
      setTimeout(refresh, 400);
    }
  }
  refresh();
</script></html>`;

test("protected handover content clears in the same Chrome document after team removal", {
  skip: process.env.SOUQAK_TEST_HANDOVER_TAB !== "1",
  timeout: 45_000,
}, async () => {
  const { chromium } = await import("playwright");
  const { PGlite } = await import("@electric-sql/pglite");
  const clock = () => 1000;
  let confirmation;
  const auth = createAuth(clock, (_email, _purpose, proof) => { confirmation = proof; });
  function account(name) {
    const email = name + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(confirmation).ok);
    return {
      signIn() {
        const login = auth.signIn(email, password);
        assert.ok(login.ok);
        return login.session;
      },
    };
  }
  const owner = account("owner").signIn();
  const member = account("member");
  const oldSession = member.signIn();
  const ownerId = auth.resolve(owner).accountId;
  const memberId = auth.resolve(oldSession).accountId;
  const db = new PGlite();
  // A polling tab may read during removal. Serialize whole transactions on the
  // one embedded connection so BEGIN/COMMIT cannot interleave.
  let available = Promise.resolve();
  const pool = {
    async connect() {
      const previous = available;
      let release;
      available = new Promise(resolve => { release = resolve; });
      await previous;
      return {
        async query(sql, values) {
          const { rows, affectedRows } = await db.query(sql, values);
          return { rows, rowCount: affectedRows };
        },
        release,
      };
    },
  };
  const team = createTeamRepository(pool, auth, store, clock, () => false);
  let origin, browser;
  const server = createServer(async (request, response) => {
    const headers = { "Cache-Control": "no-store" };
    try {
      if (request.headers.host !== new URL(origin).host || request.method !== "GET")
        return response.writeHead(404, headers).end();
      if (request.url === "/")
        return response.writeHead(200, { ...headers, "Content-Type": "text/html; charset=utf-8" }).end(pageHtml);
      if (request.url !== route) return response.writeHead(404, headers).end();

      const session = /^sid=([a-f0-9]{64})$/.exec(request.headers.cookie ?? "")?.[1];
      const result = await GET(new Request(origin + route, {
        headers: session ? { Authorization: "Bearer " + session } : {},
      }), { params: Promise.resolve({ store }) });
      response.writeHead(result.status, Object.fromEntries(result.headers));
      response.end(await result.text());
    } catch {
      response.writeHead(500, headers).end();
    }
  });

  try {
    await db.exec(await readFile(new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8"));
    const permissions = ["vendor.catalog.read"];
    assert.ok(await team.initialize([
      { merchantId: store, userId: ownerId, permissions, manage: true, owner: true },
      { merchantId: store, userId: memberId, permissions, manage: false, owner: false },
    ]));
    server.listen(0, host);
    await once(server, "listening");
    origin = `http://${host}:${server.address().port}`;
    const read = session => fetch(origin + route, {
      headers: session ? { Cookie: "sid=" + session } : {},
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal((await read(oldSession)).status, 404);
    globalThis.souqakMerchantHandover = createMerchantHandover(pool, auth, [store], clock);
    assert.equal((await read()).status, 401);

    browser = await chromium.launch({ channel: "chrome", headless: true, args: [
      "--disable-background-networking", "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ] });
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", request => new URL(request.request().url()).origin === origin
      ? request.continue() : request.abort());
    await context.addCookies([{ name: "sid", value: oldSession, url: origin, httpOnly: true, sameSite: "Strict" }]);
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForFunction(id => document.querySelector("#store").textContent === id, store, { timeout: 8_000 });
    const documentHandle = await page.evaluateHandle(() => document);
    assert.equal(await page.locator("#status").textContent(), "200");
    assert.ok(await team.remove("0", owner, memberId));
    await page.waitForFunction(() => document.querySelector("#status").textContent === "403", null, { timeout: 8_000 });
    assert.ok(await documentHandle.evaluate(original => document === original));
    assert.equal(await page.locator("#store").textContent(), "");

    const freshSession = member.signIn();
    assert.ok(freshSession !== oldSession);
    assert.equal(auth.resolve(freshSession)?.accountId, memberId);
    assert.equal(auth.resolve(oldSession)?.accountId, memberId);
    for (const session of [oldSession, freshSession]) {
      const denied = await read(session);
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get("cache-control"), "no-store");
      assert.equal(await denied.text(), "");
    }
    const allowed = await read(owner);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("cache-control"), "no-store");
    assert.deepEqual(await allowed.json(), { merchantId: store });
  } finally {
    delete globalThis.souqakMerchantHandover;
    try {
      await browser?.close();
    } finally {
      try {
        if (server.listening) {
          const closed = once(server, "close");
          server.close();
          server.closeAllConnections();
          await closed;
        }
      } finally {
        await available;
        await db.close();
      }
    }
  }
});
