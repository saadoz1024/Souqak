import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

function digest(value) {
  return createHash("sha256").update(value).digest();
}

function verifier(expected) {
  return value => typeof value === "string" && timingSafeEqual(expected, digest(value));
}

export function previewConfig(env) {
  const host = env.RENDER_EXTERNAL_HOSTNAME;
  const origin = "https://" + host;
  const port = Number(env.PORT);
  if (env.RENDER !== "true" || env.RENDER_SERVICE_TYPE !== "web" ||
      env.SOUQAK_PREVIEW_MODE !== "render-free" ||
      !host || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com$/.test(host) ||
      env.RENDER_EXTERNAL_URL !== origin ||
      !["render-external", origin].includes(env.SOUQAK_PREVIEW_ORIGIN) ||
      !/^[1-9]\d{0,4}$/.test(env.PORT) || port > 65535 || [18012, 18013, 19099].includes(port)) {
    throw new Error("Invalid preview configuration");
  }
  return protectedPreviewConfig(env, host, origin, port);
}

export function protectedPreviewConfig(env, host, origin, port) {
  const password = env.SOUQAK_PREVIEW_PASSWORD;
  if (env.SOUQAK_DASHBOARD_ORIGIN !== undefined ||
      (env.NODE_ENV !== undefined && env.NODE_ENV !== "production") ||
      !password || !/^[a-zA-Z0-9_-]{43}$/.test(password) || new Set(password).size < 12 ||
      Buffer.from(password, "base64url").toString("base64url") !== password ||
      Object.entries(env).some(([name, value]) => name.startsWith("NEXT_PUBLIC_") &&
        (name.includes("PREVIEW_PASSWORD") || value.includes(password)))) {
    throw new Error("Invalid preview configuration");
  }
  const expected = digest("Basic " + Buffer.from("owner:" + password).toString("base64"));
  return Object.freeze({ host, origin, port, accepts: verifier(expected) });
}

// Next can replace earlier cache headers, including for immutable framework assets.
function protectResponse(res) {
  const write = res.writeHead;
  res.writeHead = function (status, message, fields) {
    const reason = typeof message === "string" ? message : undefined;
    const headers = reason === undefined ? message : fields;
    if (Array.isArray(headers)) {
      for (let i = 0; i < headers.length; i += 2) this.appendHeader(headers[i], headers[i + 1]);
    } else if (headers) {
      for (const [key, value] of Object.entries(headers)) this.setHeader(key, value);
    }
    this.setHeader("Cache-Control", "private, no-store");
    this.setHeader("X-Robots-Tag", "noindex, nofollow");
    this.setHeader("X-Frame-Options", "DENY");
    this.setHeader("Referrer-Policy", "same-origin");
    return write.call(this, status, reason);
  };
}

function stripCredentials(req) {
  for (const name of ["authorization", "proxy-authorization"]) {
    delete req.headers[name];
    delete req.headersDistinct[name];
  }
  for (let i = req.rawHeaders.length - 2; i >= 0; i -= 2) {
    if (/^(proxy-)?authorization$/i.test(req.rawHeaders[i])) req.rawHeaders.splice(i, 2);
  }
}

export function guardedServer(config, handle) {
  async function serve(req, res) {
    protectResponse(res);
    try {
      const headers = req.headersDistinct;
      const exact = (key, value) => headers[key]?.length === 1 && headers[key][0] === value;
      if (!exact("host", config.host) || !exact("x-forwarded-proto", "https") ||
          (headers["x-forwarded-host"] && !exact("x-forwarded-host", config.host)) ||
          (headers.origin && !exact("origin", config.origin)) ||
          !req.url.startsWith("/") || req.url.startsWith("//") || headers.upgrade) {
        return res.writeHead(403).end();
      }
      if (headers.authorization?.length !== 1 || !config.accepts(headers.authorization[0])) {
        return res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Private preview"' }).end();
      }
      if (!["GET", "HEAD", "POST"].includes(req.method)) return res.writeHead(405).end();
      if (req.method === "POST" && !exact("origin", config.origin)) return res.writeHead(403).end();
      stripCredentials(req);
      if (headers.expect) res.writeContinue();
      await handle(req, res);
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end();
    }
  }
  const server = createServer({ shouldUpgradeCallback: () => false }, serve);
  server.on("checkContinue", serve);
  server.on("connect", (_req, socket) => socket.destroy());
  return server;
}

// The only external listener is the gate. Next runs in the same process.
export async function preparePreview(config = previewConfig(process.env)) {
  delete process.env.SOUQAK_PREVIEW_PASSWORD;
  process.env.NODE_ENV = "production";
  Object.defineProperty(globalThis, "souqakGatedOrigin", { value: config.origin });
  const { default: next } = await import("next");
  const app = next({ dev: false, hostname: config.host, port: config.port, quiet: true });
  await app.prepare();
  return { server: guardedServer(config, app.getRequestHandler()), port: config.port };
}

export async function startPreview(configure, bind) {
  const fail = () => {
    console.error("Private preview startup failed. Check the build and staging configuration.");
    process.exit(1);
  };
  try {
    const { server, port } = await preparePreview(configure(process.env));
    server.on("error", fail);
    server.listen(port, bind);
  } catch {
    fail();
  }
}

if (import.meta.main) await startPreview(previewConfig, "0.0.0.0");
