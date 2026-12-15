// Node 24, local Playwright + Chromium. For installed Chrome run
// TEAMTAB_CHROME=1 node tests/team-removal.mjs
// Synthetic in-memory authority only. Login, removal and invitations are in-process.
// The blank documents exercise the next request, not app UI, proactive erasure,
// deployed cookies, persistence, concurrent requests or multiple server processes.
import { randomUUID } from "node:crypto";
import { createServer, get } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createTeam } from "../lib/server/team.ts";

let phase = "setup";
function check(ok, label) {
  if (!ok) {
    phase = label;
    throw new Error("failed check");
  }
}

async function run() {
  const clock = () => 1000;
  let proof;
  const auth = createAuth(clock, (_, __, code) => { proof = code; });
  function account() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    check(auth.register(email, password).ok && auth.confirm(proof).ok, "confirmation");
    const login = auth.signIn(email, password);
    check(login.ok, "login");
    return { session: login.session, id: auth.resolve(login.session).accountId };
  }
  const owner = account(), member = account();
  check(owner.id !== member.id, "distinct accounts");
  const merchantId = "shop";
  const command = { action: "investor.metrics.read" };
  const grant = { permissions: [command.action], manage: false, owner: false };
  let invitation;
  const team = createTeam(auth, merchantId, [
    { userId: owner.id, merchantId, ...grant, manage: true, owner: true },
    { userId: member.id, merchantId, ...grant },
  ], clock, (recipient, code) => {
    if (recipient !== member.id) return false;
    invitation = code;
    return true;
  });
  const actor = createActorResolver(auth, () => ({
    memberships: team.memberships(), products: [], requests: [], files: [],
    orders: [{ merchantId, id: "sample", status: "open" }],
  }));

  const host = "127.0.0.1";
  let origin, browser;
  const server = createServer((req, res) => {
    function reply(status, body = "", type = "text/plain") {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    }
    if (req.headers.host !== new URL(origin).host) return reply(400);
    const route = req.method + " " + req.url;
    if (route === "GET /") return reply(200, "<!doctype html>", "text/html");
    const session = /^sid=([a-f0-9]{64})$/.exec(req.headers.cookie ?? "")?.[1];
    if (!session || !auth.resolve(session)) return reply(401);
    if (route === "POST /select") {
      if (req.headers.origin !== origin) return reply(400);
      const key = actor.select(session, merchantId);
      return key ? reply(200, key) : reply(403);
    }
    if (route !== "GET /metrics") return reply(404);
    const data = actor.dispatch(session, req.headers["x-selection"], command);
    return data === null ? reply(403) : reply(200, JSON.stringify(data));
  });

  try {
    server.listen(0, host);
    await once(server, "listening");
    origin = "http://" + host + ":" + server.address().port;
    phase = "browser launch";
    browser = await chromium.launch({
      channel: process.env.TEAMTAB_CHROME === "1" ? "chrome" : undefined,
      args: ["--disable-background-networking", "--no-proxy-server",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    });

    async function open(user) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await context.route("**/*", route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      await context.addCookies([{ name: "sid", value: user.session, url: origin,
        httpOnly: true, sameSite: "Strict" }]);
      const page = await context.newPage();
      await page.goto(origin);
      const document = await page.evaluateHandle(() => window.document);
      async function select() {
        return page.evaluate(async () => {
          const response = await fetch("/select", { method: "POST" });
          return response.ok ? response.text() : null;
        });
      }
      const original = await select();
      check(!!original, "initial selection");

      // Independent HTTP client, identical credentials, no browser state or redirects.
      function direct(key) {
        return new Promise((resolve, reject) => {
          const request = get(origin + "/metrics", { agent: false, headers: {
            Cookie: "sid=" + user.session, "X-Selection": key,
          } }, async response => {
            try {
              let body = "";
              for await (const chunk of response) body += chunk;
              resolve([response.statusCode, body]);
            } catch (error) { reject(error); }
          });
          request.setTimeout(5000, () => request.destroy());
          request.on("error", reject);
        });
      }
      async function read(label, expected, key = original) {
        phase = label;
        const tab = await document.evaluate(async (doc, selection) => {
          if (doc !== window.document) throw new Error("document changed");
          const response = await fetch("/metrics", { headers: { "X-Selection": selection } });
          return [response.status, await response.text()];
        }, key);
        const http = await direct(key);
        const summary = label + " tab=" + tab[0] + " direct=" + http[0];
        check([tab, http].every(([status, body]) => status === expected &&
          body === (expected === 200 ? '{"orderCount":1}' : "")), summary);
        console.log(summary);
      }
      return { read, select, original };
    }

    phase = "open contexts";
    const target = await open(member), control = await open(owner);
    await target.read("member before", 200);
    await control.read("owner before", 200);
    check(team.remove(owner.session, member.id), "remove");
    await target.read("member removed", 403);
    await control.read("owner after removal", 200);
    check(team.invite(owner.session, member.id, grant) &&
      team.accept(member.session, invitation), "rejoin");
    await target.read("member rejoined old selection", 403);
    const fresh = await target.select();
    check(fresh && fresh !== target.original, "fresh selection");
    await target.read("member reselected", 200, fresh);
    await target.read("member replay old selection", 403);
    await control.read("owner after rejoin", 200);
  } finally {
    try { await browser?.close(); }
    finally {
      if (server.listening) {
        const closed = once(server, "close");
        server.close();
        server.closeAllConnections();
        await closed;
      }
    }
  }
}

// Never print exception objects, request headers, selections or response bodies.
run().catch(() => {
  console.error("FAIL " + phase);
  process.exitCode = 1;
});
