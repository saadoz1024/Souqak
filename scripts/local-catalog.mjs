import { lstatSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createCatalogReader } from "../lib/server/catalog-connection.ts";

function checkSocket(host) {
  if (!host.startsWith("/") || realpathSync(host) !== host) throw new Error("Invalid catalog socket");
  const dir = lstatSync(host);
  const socket = lstatSync(join(host, ".s.PGSQL.5432"));
  if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077) ||
      !socket.isSocket() || socket.uid !== dir.uid)
    throw new Error("Invalid catalog socket");
}

export function installLocalCatalog(host, port) {
  if (process.versions.node.split(".")[0] !== "24" ||
      !Number.isInteger(port) || port < 1024 || port > 65535 ||
      globalThis.souqakGatedOrigin !== undefined || Object.hasOwn(globalThis, "souqakCatalogRead") ||
      Object.keys(process.env).some(key => /^(PG|RENDER|VERCEL|SOUQAK_)/.test(key)))
    throw new Error("Invalid local configuration");
  checkSocket(host);
  const require = createRequire(import.meta.url);
  const path = "../../node_modules/pg";
  if (require(path + "/package.json").version !== "8.16.3") throw new Error("Invalid pg version");
  const { Pool } = require(path);
  const reader = createCatalogReader(host, config => new Pool(config));
  process.env.SOUQAK_DASHBOARD_ORIGIN = "http://127.0.0.1:" + port;
  process.env.SOUQAK_LOCAL_CATALOG = "local";
  Object.defineProperty(globalThis, "souqakCatalogRead", {
    value: async () => {
      try {
        checkSocket(host);
        return await reader.read();
      } catch {
        throw new Error("Catalog unavailable");
      }
    },
  });
  return reader;
}

async function start() {
  const port = Number(process.argv[3]);
  const reader = installLocalCatalog(process.argv[2], port);
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  const { default: next } = await import("next");
  const hostname = "127.0.0.1";
  const app = next({ dev: false, hostname, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  const server = createServer((req, res) => {
    if (req.headers.host !== hostname + ":" + port) return res.writeHead(403).end();
    handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(503, { "Cache-Control": "no-store" });
      res.end();
    });
  });
  server.on("error", fail);
  server.listen(port, hostname);
  const stop = () => server.close(async () => {
    await reader.close();
    await app.close();
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

function fail() {
  console.error("Local catalog unavailable");
  process.exit(1);
}

if (import.meta.main) start().catch(fail);
