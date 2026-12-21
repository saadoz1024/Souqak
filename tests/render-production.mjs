// Explicit local smoke test after a production build. No hosting credentials or external requests.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { preparePreview } from "../tools/render-preview.mjs";
import { hostingerPreviewConfig } from "../tools/hostinger-preview.mjs";

if (Object.keys(process.env).some(name => name === "RENDER" || name.startsWith("RENDER_") ||
    name.startsWith("SOUQAK_PREVIEW_") || name === "SOUQAK_DASHBOARD_ORIGIN")) {
  throw new Error("Run the preview check in a clean local process");
}
const hostinger = process.argv[2] === "hostinger";
const host = hostinger ? "sample-preview.example.com" : "sample-preview.onrender.com";
const origin = "https://" + host;
const password = randomBytes(32).toString("base64url");
const authorization = "Basic " + Buffer.from("owner:" + password).toString("base64");
Object.assign(process.env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  ...(hostinger ? {
    SOUQAK_PREVIEW_MODE: "hostinger", SOUQAK_PREVIEW_ORIGIN: origin,
  } : {
    RENDER: "true", RENDER_SERVICE_TYPE: "web", RENDER_EXTERNAL_HOSTNAME: host,
    RENDER_EXTERNAL_URL: origin, PORT: "10000", SOUQAK_PREVIEW_MODE: "render-free",
    SOUQAK_PREVIEW_ORIGIN: "render-external",
  }),
  SOUQAK_PREVIEW_PASSWORD: password,
});
const { server } = await preparePreview(hostinger ? hostingerPreviewConfig(process.env) : undefined);
assert.ok(!process.env.SOUQAK_PREVIEW_PASSWORD);

async function send(path, status, { auth = authorization, method = "GET", cookie, body, instance, from = origin } = {}) {
  const headers = { host, "x-forwarded-host": host, "x-forwarded-proto": "https" };
  if (auth) headers.authorization = auth;
  if (method === "POST" && from !== null) headers.origin = from;
  if (cookie) headers.cookie = cookie;
  if (instance) headers["X-Session-Instance"] = instance;
  if (body) headers["content-type"] = "application/json";
  const result = await new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: server.address().port, agent: false, method, path, headers,
      signal: AbortSignal.timeout(15000),
    }, res => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end(body && JSON.stringify(body));
  });
  assert.equal(result.status, status, method + " " + path + " got " + result.status);
  assert.match(result.headers["cache-control"], /no-store/);
  for (const value of [authorization, password]) assert.ok(!JSON.stringify(result).includes(value));
  if (status === 401) {
    assert.match(result.headers["www-authenticate"], /^Basic /);
    assert.ok(!result.text && !result.headers["set-cookie"]);
  }
  return result;
}

try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const session = "/api/dashboard/session";
  const dashboard = "/api/dashboard";
  const catalog = "/api/catalog";
  const page = await send("/", 200);
  const chunk = page.text.match(/src="(\/_next\/static\/[^"]+\.js[^"]*)"/)?.[1];
  assert.ok(chunk, "Expected a compiled client asset");
  for (const path of ["/", "/vendor", "/?product=cup", "/search?q=cup", session, dashboard,
    catalog, "/terms", "/privacy", "/returns", "/about", "/design/cup.webp", chunk, "/health", "/missing"]) {
    await send(path, 401, { auth: false });
  }
  await send(chunk, 200);
  await send(chunk, 401, { auth: "Basic invalid" });
  await send("/design/cup.webp", 200);
  await send("/vendor", 200);
  await send(session, 403);
  await send(session, 401, { auth: false, method: "POST" });
  await send(session, 403, { method: "POST", from: null });
  await send(session, 403, { method: "POST", from: "http://" + host });
  await send(session, 403, { method: "POST", from: "https://other.invalid" });
  const start = await send(session, 204, { method: "POST" });
  const issued = start.headers["set-cookie"]?.find(value => value.startsWith("__Host-souqak-preview="));
  assert.ok(issued && /; Secure/i.test(issued) && /; HttpOnly/i.test(issued) &&
    /; SameSite=Strict/i.test(issued) && /; Path=\//i.test(issued) && !/Domain=/i.test(issued));
  const cookie = issued.split(";")[0];
  const check = await send(session, 204, { cookie });
  assert.ok(!check.headers["set-cookie"]);
  assert.ok(check.headers["x-session-instance"] &&
    check.headers["x-session-instance"] === start.headers["x-session-instance"]);
  assert.ok(Number(check.headers["x-session-remaining-ms"]) > 0);
  const instance = start.headers["x-session-instance"];
  const publish = { cookie, instance, method: "POST", body: { action: "vendor.catalog.publish", id: "p1" } };
  await send(dashboard, 401, { ...publish, auth: false });
  await send(dashboard, 403, { ...publish, from: "https://other.invalid" });
  const read = { method: "POST", body: { action: "vendor.catalog.read", id: "p1" } };
  const draft = { id: "p1", slug: "cup", published: false };
  assert.deepEqual(JSON.parse((await send(dashboard, 200, { ...read, cookie })).text), draft);
  const fresh = await send(session, 204, { method: "POST" });
  const replacement = fresh.headers["set-cookie"]?.find(value => value.startsWith("__Host-souqak-preview="))?.split(";")[0];
  assert.ok(replacement && replacement !== cookie && instance !== fresh.headers["x-session-instance"]);
  await send(dashboard, 403, { ...publish, cookie: replacement });
  await send(dashboard, 403, { ...publish, instance: undefined });
  for (const key of [cookie, replacement]) {
    assert.deepEqual(JSON.parse((await send(dashboard, 200, { ...read, cookie: key })).text), draft);
  }
  await send(dashboard, 200, publish);
  await send(dashboard, 404, publish);
  await send(catalog, 401, { auth: false, cookie });
  for (const [key, count] of [[undefined, 19], [replacement, 19], [cookie, 20]]) {
    const list = await send(catalog, 200, { cookie: key });
    assert.equal(JSON.parse(list.text).count, count);
    const detail = await send("/?product=cup", 200, { cookie: key });
    assert.equal(detail.text.includes('data-testid="product-title"'), count === 20);
    assert.ok(!detail.text.includes(cookie.split("=")[1]));
  }
  console.log("Local production preview passed: gate, assets, secure session, stale write denial and isolation");
} catch {
  // The Next production handler installs its own uncaught exception listener.
  // Always fail CI on a broken assertion without printing responses or credentials.
  process.exitCode = 1;
  console.error("Local production preview failed");
} finally {
  server.close();
}
