// Explicit local smoke test after a production build. No hosting credentials or external requests.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { preparePreview } from "../tools/render-preview.mjs";

if (process.env.RENDER || process.env.SOUQAK_PREVIEW_PASSWORD || process.env.SOUQAK_DASHBOARD_ORIGIN) {
  throw new Error("Run the preview check in a clean local process");
}
const host = "sample-preview.onrender.com";
const origin = "https://" + host;
const password = randomBytes(32).toString("base64url");
const authorization = "Basic " + Buffer.from("owner:" + password).toString("base64");
Object.assign(process.env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", RENDER: "true", RENDER_SERVICE_TYPE: "web",
  RENDER_EXTERNAL_HOSTNAME: host, RENDER_EXTERNAL_URL: origin, PORT: "10000",
  SOUQAK_PREVIEW_MODE: "render-free", SOUQAK_PREVIEW_ORIGIN: "render-external",
  SOUQAK_PREVIEW_PASSWORD: password,
});
const { server } = await preparePreview();
assert.ok(!process.env.SOUQAK_PREVIEW_PASSWORD);

async function send(path, status, { auth = true, method = "GET", cookie, body, from = origin } = {}) {
  const headers = { host, "x-forwarded-proto": "https" };
  if (auth) headers.authorization = authorization;
  if (method === "POST") headers.origin = from;
  if (cookie) headers.cookie = cookie;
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
  if (!auth) {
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
    catalog, "/design/cup.webp", chunk, "/health", "/missing"]) {
    await send(path, 401, { auth: false });
  }
  await send(chunk, 200);
  await send("/design/cup.webp", 200);
  await send("/vendor", 200);
  await send(session, 403);
  await send(session, 401, { auth: false, method: "POST" });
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
  const publish = { cookie, method: "POST", body: { action: "vendor.catalog.publish", id: "p1" } };
  await send(dashboard, 401, { ...publish, auth: false });
  await send(dashboard, 403, { ...publish, from: "https://other.invalid" });
  await send(dashboard, 200, publish);
  await send(dashboard, 404, publish);
  await send(catalog, 401, { auth: false, cookie });
  for (const [key, count] of [[undefined, 19], [cookie, 20]]) {
    const list = await send(catalog, 200, { cookie: key });
    assert.equal(JSON.parse(list.text).count, count);
    const detail = await send("/?product=cup", 200, { cookie: key });
    assert.equal(detail.text.includes('data-testid="product-title"'), !!key);
    assert.ok(!detail.text.includes(cookie.split("=")[1]));
  }
  console.log("Local production preview passed: gate, assets, secure session, publication and isolation");
} finally {
  server.close();
}
