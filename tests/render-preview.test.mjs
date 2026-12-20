import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { test } from "node:test";
import { guardedServer, previewConfig } from "../tools/render-preview.mjs";
import { hostingerPreviewConfig } from "../tools/hostinger-preview.mjs";

const host = "sample-preview.onrender.com";
const origin = "https://" + host;
const secret = randomBytes(32).toString("base64url");
const authorization = "Basic " + Buffer.from("owner:" + secret).toString("base64");
const env = {
  RENDER: "true", RENDER_SERVICE_TYPE: "web", RENDER_EXTERNAL_HOSTNAME: host,
  RENDER_EXTERNAL_URL: origin, PORT: "10000", SOUQAK_PREVIEW_MODE: "render-free",
  SOUQAK_PREVIEW_ORIGIN: "render-external", SOUQAK_PREVIEW_PASSWORD: secret,
};

test("only explicit staging can select the exact Render origin and port", () => {
  for (const selection of ["render-external", origin]) {
    const config = previewConfig({ ...env, SOUQAK_PREVIEW_ORIGIN: selection });
    assert.equal(config.origin, origin);
    assert.equal(config.port, 10000);
    assert.ok(!JSON.stringify(config).includes(secret));
  }
  for (const name of Object.keys(env)) {
    assert.throws(() => previewConfig({ ...env, [name]: undefined }), /configuration/);
  }
  for (const patch of [
    { NODE_ENV: "development" }, { RENDER: "false" }, { RENDER_SERVICE_TYPE: "worker" },
    { SOUQAK_PREVIEW_MODE: "true" }, { SOUQAK_DASHBOARD_ORIGIN: "http://127.0.0.1:3000" },
    { SOUQAK_PREVIEW_ORIGIN: origin + "/" }, { SOUQAK_PREVIEW_ORIGIN: "https://else.onrender.com" },
    { RENDER_EXTERNAL_URL: "http://" + host }, { RENDER_EXTERNAL_URL: origin + "/path" },
    { NEXT_PUBLIC_SOUQAK_PREVIEW_PASSWORD: secret }, { NEXT_PUBLIC_OTHER: secret },
    ...["127.0.0.1", "a.onrender.com.invalid", "user@" + host, "*.onrender.com", "a.onrender.com:443"]
      .map(h => ({ RENDER_EXTERNAL_HOSTNAME: h, RENDER_EXTERNAL_URL: "https://" + h })),
    ...["", "0", "-3", "1e3", "1234 ", "65536", "18012", "18013", "19099"].map(PORT => ({ PORT })),
    ...["", "short", "a".repeat(43), secret + "=", secret + "\n", secret.slice(0, -1) + "!"]
      .map(SOUQAK_PREVIEW_PASSWORD => ({ SOUQAK_PREVIEW_PASSWORD })),
  ]) {
    assert.throws(() => previewConfig({ ...env, ...patch }),
      error => /configuration/.test(error.message) && !error.message.includes(secret));
  }
});

test("an unsafe launch exits before starting Next and never logs credentials", () => {
  const result = spawnSync(process.execPath, ["tools/render-preview.mjs"], {
    env: { ...env, SOUQAK_PREVIEW_ORIGIN: "https://wrong.invalid" },
    encoding: "utf8", timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("Private preview startup failed"));
  for (const value of [secret, authorization]) {
    assert.ok(!result.stdout.includes(value) && !result.stderr.includes(value));
  }
});

test("Hostinger requires an explicit HTTPS DNS origin and production-only configuration", () => {
  const origin = "https://sample-preview.example.com";
  const config = {
    SOUQAK_PREVIEW_MODE: "hostinger", SOUQAK_PREVIEW_ORIGIN: origin, SOUQAK_PREVIEW_PASSWORD: secret,
  };
  const accepted = hostingerPreviewConfig(config);
  assert.equal(accepted.origin, origin);
  assert.equal(accepted.host, "sample-preview.example.com");
  assert.equal(accepted.port, 3180);
  assert.ok(accepted.accepts(authorization));
  assert.ok(!JSON.stringify(accepted).includes(secret));
  assert.throws(() => previewConfig(config), /configuration/);
  assert.throws(() => hostingerPreviewConfig(env), /configuration/);
  for (const patch of [
    ...Object.keys(config).map(name => ({ [name]: undefined })),
    { NODE_ENV: "development" }, { RENDER: "true" }, { RENDER_EXTERNAL_HOSTNAME: host },
    { SOUQAK_DASHBOARD_ORIGIN: origin }, { NEXT_PUBLIC_OTHER: secret },
    ...["http://preview.example.com", "https://127.0.0.1", "https://localhost", "https://*.example.com",
      "https://PREVIEW.example.com", origin + ".", origin + "/", origin + ":443", origin + "?a",
      origin + "#fragment", origin + "\n", "https://user@preview.example.com", "render-external",
      "https://" + host].map(value => ({ SOUQAK_PREVIEW_ORIGIN: value })),
  ]) {
    assert.throws(() => hostingerPreviewConfig({ ...config, ...patch }), /configuration/);
  }
  const result = spawnSync(process.execPath, ["tools/hostinger-preview.mjs"], {
    env: { ...config, SOUQAK_PREVIEW_ORIGIN: origin + "/" }, encoding: "utf8", timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Private preview startup failed/);
  assert.ok(!result.stdout.includes(secret) && !result.stderr.includes(secret));
});

async function localGate(t) {
  let calls = 0;
  const server = guardedServer(previewConfig(env), async (req, res) => {
    calls++;
    const raw = JSON.stringify([req.headers, req.rawHeaders, req.headersDistinct]);
    if (raw.includes(authorization) || raw.includes(secret)) { res.end("leak"); return; }
    if (req.url === "/throw") throw new Error(secret);
    res.setHeader("Cache-Control", "public, immutable");
    res.writeHead(200, { "cache-control": "public, max-age=9999" });
    res.end("next");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => server.close());
  function send(path, method = "GET", headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1", port: server.address().port, path, method, agent: false,
        headers: { host, "x-forwarded-proto": "https", ...headers },
      }, res => {
        let body = "";
        res.on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }
  return { send, calls: () => calls };
}

test("every path and method requires Basic credentials before any application handler", async t => {
  const { send, calls } = await localGate(t);
  for (const path of ["/", "/vendor", "/?product=cup", "/api/catalog", "/api/dashboard",
    "/api/dashboard/session", "/design/cup.webp", "/_next/static/chunks/test.js", "/_next/image",
    "/favicon.ico", "/health", "/robots.txt", "/missing"]) {
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const res = await send(path, method, { origin });
      assert.equal(res.status, 401, method + " " + path);
      assert.match(res.headers["www-authenticate"], /^Basic /);
      assert.match(res.headers["cache-control"], /no-store/);
      assert.equal(res.headers["set-cookie"], undefined);
      assert.ok(!res.body.includes("next"));
    }
  }
  for (const invalid of ["Basic bad", "Bearer invalid", authorization + "x",
    "Basic " + Buffer.from("other:" + secret).toString("base64"), [authorization, authorization]]) {
    const response = await send("/", "GET", { authorization: invalid });
    assert.equal(response.status, 401);
    assert.ok(!JSON.stringify(response).includes(secret));
  }
  assert.equal(calls(), 0);
});

test("valid credentials cannot override host, protocol or same-origin protections", async t => {
  const { send, calls } = await localGate(t);
  for (const [method, patch] of [
    ["GET", { host: "else.invalid" }], ["GET", { "x-forwarded-proto": "http" }],
    ["GET", { "x-forwarded-proto": "http, https" }], ["GET", { origin: "null" }],
    ["POST", {}], ["POST", { origin: "https://else.invalid" }],
    ["GET", { "x-forwarded-host": "else.invalid" }],
  ]) {
    assert.equal((await send("/", method, { authorization, ...patch })).status, 403);
  }
  assert.equal(calls(), 0);
});

test("only authenticated requests reach Next without credentials, caching or reflected errors", async t => {
  const { send, calls } = await localGate(t);
  for (const [method, path] of [["GET", "/"], ["GET", "/_next/static/test.js"], ["POST", "/api/dashboard"]]) {
    const response = await send(path, method, { origin, authorization });
    assert.equal(response.status, 200);
    assert.equal(response.body, "next");
    assert.match(response.headers["cache-control"], /no-store/);
    assert.ok(!JSON.stringify(response).includes(secret));
  }
  const failure = await send("/throw", "GET", { authorization });
  assert.equal(failure.status, 500);
  assert.ok(!JSON.stringify(failure).includes(secret));
  assert.equal(calls(), 4);
});
