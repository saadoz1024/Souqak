import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { renderEntry, renderImport } from "../lib/basket-import/view.ts";
import { createAuth } from "../lib/server/auth.ts";
import { createBasketImportRecovery } from "../lib/server/basket-import-recovery.ts";
import { localReviewRequest } from "../lib/server/local-inventory-enabled.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";

const port = Number(process.env.SOUQAK_WEB072_PORT ?? "4374");
const hosted = ["RENDER", "VERCEL", "NETLIFY", "CF_PAGES", "K_SERVICE", "FLY_APP_NAME",
  "RAILWAY_ENVIRONMENT", "DYNO", "WEBSITE_SITE_NAME", "AWS_LAMBDA_FUNCTION_NAME", "SOUQAK_PREVIEW_MODE"];
if (process.env.SOUQAK_WEB072_LOOPBACK !== "1" || process.env.NODE_ENV === "production"
  || hosted.some(key => process.env[key] !== undefined)
  || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw Error("Basket import requires an explicitly enabled loopback fixture.");
}

const { Client, Pool } = await import("pg");
const origin = `http://127.0.0.1:${port}`;
const cookie = "souqak_web072_session";
const pools = new Map();
const recoveries = new Map();
let confirmation;
const auth = createAuth(Date.now, (_recipient, purpose, code) => {
  if (purpose === "confirmation") confirmation = code;
});
const shoppers = new Map(["a", "b"].map(which => {
  const email = `shopper-${which}@web072.invalid`;
  const password = randomUUID();
  if (!auth.register(email, password).ok || !auth.confirm(confirmation).ok) throw Error("Fixture registration failed.");
  const login = auth.signIn(email, password);
  if (!login.ok) throw Error("Fixture login failed.");
  return [which, { email, password, session: login.session, id: auth.resolve(login.session).accountId }];
}));
const owner = shoppers.get("a");
const basket = createShopperBasket(auth,
  (id, permission) => pools.has(id) && permission === "shopper.basket.own",
  async (id, work) => {
    const client = await pools.get(id).connect();
    let cleanupError;
    try {
      await client.query("BEGIN");
      const result = await work(async (sql, params) => (await client.query(sql, params)).rows);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (failure) {
        cleanupError = failure;
        throw failure;
      }
      throw error;
    } finally {
      client.release(cleanupError);
    }
  });

const styles = new Map(["storefront", "controls"].map(name => [
  `/${name}.css`, readFileSync(new URL(`../app/(shop)/${name === "storefront" ? "style" : name}.css`,
    import.meta.url), "utf8"),
]));
const container = `souqak-web072-${randomUUID()}`;
const password = randomBytes(32).toString("hex");
const docker = (args, env = process.env) => execFileSync("docker", args, { env, timeout: 60_000 }).toString().trim();
let admin;
let started = false;

async function seed() {
  const endpoint = docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  if (process.env.DOCKER_HOST || !/^(unix|npipe):\/\//.test(endpoint)) throw Error("Local Docker is required.");
  docker(["run", "--detach", "--rm", "--pull", "never", "--name", container, "--publish", "127.0.0.1::5432",
    "--tmpfs", "/var/lib/postgresql/data:rw,nosuid,nodev,size=256m",
    "--env", "POSTGRES_USER=fixture", "--env", "POSTGRES_PASSWORD", "postgres:17"],
  { ...process.env, POSTGRES_PASSWORD: password });
  started = true;
  const address = /^127\.0\.0\.1:([0-9]+)$/.exec(docker(["port", container, "5432/tcp"]));
  if (!address) throw Error("Fixture database must bind to loopback.");
  const connection = { host: "127.0.0.1", port: Number(address[1]), database: "postgres",
    ssl: false, connectionTimeoutMillis: 1000, statement_timeout: 5000 };

  for (let attempt = 0; ; attempt++) {
    const client = new Client({ ...connection, user: "fixture", password });
    try {
      await client.connect();
      admin = client;
      break;
    } catch (error) {
      await client.end();
      if (attempt === 29) throw error;
      await delay(200);
    }
  }
  const { rows: [version] } = await admin.query("SELECT current_setting('server_version_num')::int / 10000 AS major");
  if (version.major !== 17) throw Error("PostgreSQL 17 is required.");
  await admin.query("CREATE ROLE sq_app; CREATE ROLE sq_guest; CREATE ROLE sq_publish; CREATE ROLE sq_member; CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE sq_worker; CREATE ROLE sq_payments");
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(migrations).filter(name => name.endsWith(".sql")).sort()) {
    await admin.query(readFileSync(new URL(file, migrations), "utf8"));
  }
  for (const [which, shopper] of shoppers) {
    const user = `fixture_shopper_${which}`;
    const rolePassword = randomBytes(32).toString("hex");
    await admin.query(`CREATE ROLE ${user} LOGIN IN ROLE sq_shopper PASSWORD '${rolePassword}'`);
    await admin.query("INSERT INTO souqak.identities VALUES ($1, $2)", [shopper.id, user]);
    pools.set(shopper.id, new Pool({ ...connection, user, password: rolePassword, max: 1 }));
  }
  await admin.query("INSERT INTO souqak.stores VALUES ('sample-shop',true),('other-sample-shop',true)");
  const product = (id, slug, merchant = "sample-shop") => admin.query(`
    INSERT INTO souqak.products VALUES ($1,$2,$3,true,'a','b','c','d','cat','brand',101,110,4,'store',7)`,
  [id, merchant, slug]);

  await product("travel-mug", "account-item");
  await product("notebook", "device-item");
  await product("original-headphones", "headphones");
  await product("retired-lamp", "retired-lamp");
  await product("available-lamp", "reading-lamp");

  const { session } = owner;
  await basket.write(session, "0", { type: "quantity", slug: "account-item", quantity: 2,
    selection: await basket.select(session, "account-item") });
  const earlierLine = { slug: "device-item", quantity: 1, saved: false,
    selection: await basket.select(session, "device-item") };
  const captures = new Map();
  for (const slug of ["headphones", "retired-lamp"]) {
    captures.set(slug, await basket.select(session, slug));
  }

  await admin.query("UPDATE souqak.products SET slug = 'retired-headphones' WHERE id = 'original-headphones'");
  await product("replacement-headphones", "headphones", "other-sample-shop");
  await admin.query("UPDATE souqak.products SET published = false WHERE id = 'retired-lamp'");

  for (const [scenario, stale, eligible] of [
    ["replaced", "headphones", "headphones"], ["unpublished", "retired-lamp", "reading-lamp"],
  ]) {
    recoveries.set(scenario, createBasketImportRecovery(basket, auth, owner.id, {
      type: "merge", id: randomUUID(),
      items: [earlierLine, { slug: stale, quantity: 3, saved: true, selection: captures.get(stale) }],
    }, { slug: eligible, selection: await basket.select(session, eligible) }));
  }
  for (const shopper of shoppers.values()) auth.signOut(shopper.session);
  await admin.end();
  admin = undefined;
}

function send(response, status, body = "", type = "text/html; charset=utf-8") {
  response.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

function redirect(response, location, session) {
  const headers = { Location: location, "Cache-Control": "private, no-store" };
  if (session) headers["Set-Cookie"] = `${cookie}=${session}; Path=/; HttpOnly; SameSite=Strict`;
  response.writeHead(303, headers);
  response.end();
}

function session(request) {
  const matches = (request.headers.cookie ?? "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith(cookie + "="));
  return matches.length === 1 ? matches[0].slice(cookie.length + 1) : "";
}

async function handle(request, response) {
  const headers = new Headers();
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    headers.append(request.rawHeaders[index], request.rawHeaders[index + 1]);
  }
  const site = headers.get("sec-fetch-site");
  if (request.socket.remoteAddress !== "127.0.0.1" || !localReviewRequest(headers, origin)
    || (site !== null && site !== "same-origin" && site !== "none")) return send(response, 404);
  const { method, url } = request;
  if (method !== "GET" && (method !== "POST" || headers.get("origin") !== origin)) return send(response, 405);

  const signIn = /^\/(ar|en)\/shopper\/([ab])$/.exec(url);
  if (method === "POST" && signIn) {
    const [, locale, which] = signIn;
    const shopper = shoppers.get(which);
    const login = auth.signIn(shopper.email, shopper.password);
    if (!login.ok) return send(response, 503);
    auth.signOut(session(request));
    return redirect(response, `/${locale}`, login.session);
  }
  if (method === "GET") {
    const style = styles.get(url);
    if (style) return send(response, 200, style, "text/css; charset=utf-8");
    if (url === "/" || url === "/en" || url === "/ar") {
      return send(response, 200, renderEntry(url === "/ar" ? "ar" : "en",
        auth.resolve(session(request))?.accountId === owner.id));
    }
  }
  const route = /^\/(ar|en)\/basket-import\/(replaced|unpublished)(?:\/(import|reselect))?$/.exec(url);
  if (!route) return send(response, 404);
  const [, locale, scenario, action] = route;
  if ((method === "POST") !== !!action) return send(response, 405);
  const recovery = recoveries.get(scenario);
  const credential = session(request);
  try {
    if (action) {
      await recovery.submit(credential, action);
      return redirect(response, `/${locale}/basket-import/${scenario}`);
    }
    return send(response, 200, renderImport(locale, scenario, await recovery.read(credential)));
  } catch (error) {
    if (error instanceof Error && error.message === "Denied") {
      return send(response, 404, renderImport(locale, scenario, "denied"));
    }
    return send(response, 503, renderImport(locale, scenario, "failed"));
  }
}

const server = createServer((request, response) => {
  void handle(request, response).catch(() => send(response, 503));
});
let closing;
function close() {
  closing ??= (async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    try {
      await Promise.all([admin?.end(), ...[...pools.values()].map(pool => pool.end())]);
    } finally {
      if (started) docker(["stop", container]);
    }
  })();
  return closing;
}

try {
  await seed();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => void close().catch(() => { process.exitCode = 1; }));
  }
  console.log(`WEB-072 basket import: ${origin}/en`);
} catch {
  await close();
  console.error("Unable to start the isolated basket import fixture.");
  process.exitCode = 1;
}
