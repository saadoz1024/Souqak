// What stands between a browser and our code: the proxy's own header, and the rule against frames.
// Needs `npm run build` and a Caddy 2 program, no database:
//   SOUQAK_CADDY=<caddy program> node --test tests/web-edge.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const read = file => readFile(new URL("../" + file, import.meta.url), "utf8");

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  await once(socket, "close");
  return port;
}

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    request({ host, port, path, headers }, async response => {
      let body = "";
      for await (const part of response) body += part;
      resolve({ status: response.statusCode, headers: response.headersDistinct, body });
    }).on("error", reject).end();
  });
}

/** Starts a program, waits until its port answers, and stops it with the test. */
async function start(t, port, command, args, options) {
  let output = "";
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", part => { output += part; });
  let failed;
  child.on("error", error => { failed = error; });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null || failed) return;
    const closed = once(child, "exit");
    child.kill();
    await closed;
  });
  for (let attempt = 0; attempt < 200; attempt++) {
    if (failed || child.exitCode !== null) break;
    if (await get(port, "/").then(() => true, () => false)) return;
    await delay(100);
  }
  throw failed ?? Error("Not started:\n" + output.slice(-2_000));
}

test("the proxy writes the caller's address and a caller cannot send it", { timeout: 60_000 }, async t => {
  assert.ok(process.env.SOUQAK_CADDY, "Set SOUQAK_CADDY to a Caddy 2 program");
  const name = (await read("deploy/hostinger/compose.yaml")).match(/^ +SOUQAK_ADDRESS_HEADER: (\S+)$/m)?.[1];
  assert.ok(name, "compose.yaml names the header for the app");

  // Our own app is not needed: this answers with what arrived behind the proxy.
  const behind = createServer((incoming, answer) => { answer.end(JSON.stringify(incoming.headersDistinct)); }).listen(0, host);
  await once(behind, "listening");
  t.after(() => { behind.closeAllConnections(); behind.close(); });

  // The example file itself. Only the two addresses are of this test, and plain http needs no certificate.
  const port = await freePort();
  const example = await read("deploy/hostinger/Caddyfile.example");
  const file = example.replace("https://staging.example.invalid", `http://${host}:${port}`)
    .replace("127.0.0.1:3180", `${host}:${behind.address().port}`);
  assert.ok(!file.includes("example.invalid") && !file.includes(":3180"));
  const folder = await mkdtemp(join(tmpdir(), "souqak-caddy-"));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }));
  await writeFile(join(folder, "Caddyfile"), "{\n\tadmin off\n}\n" + file);
  await start(t, port, process.env.SOUQAK_CADDY,
    ["run", "--config", join(folder, "Caddyfile"), "--adapter", "caddyfile"],
    { env: { ...process.env, HOME: folder, XDG_DATA_HOME: folder, XDG_CONFIG_HOME: folder, APPDATA: folder } });

  const arrives = async headers => JSON.parse((await get(port, "/", headers)).body)[name.toLowerCase()];
  assert.deepEqual(await arrives({}), [host], "the address is there without any help");
  for (const forged of [
    { [name]: "203.0.113.7" }, { [name.toUpperCase()]: "203.0.113.7" }, { [name]: ["203.0.113.7", "203.0.113.8"] },
    { [name]: "" }, { "X-Forwarded-For": "203.0.113.7", "X-Real-IP": "203.0.113.7", Forwarded: "for=203.0.113.7" },
    { [name]: "203.0.113.7", Connection: name },
  ]) assert.deepEqual(await arrives(forged), [host], JSON.stringify(forged));
});

test("no page, picture or answer of ours may be shown in a frame", { timeout: 60_000 }, async t => {
  // The customer test page answers only on this port, and never where CI is set.
  const port = 4372;
  const socket = createServer().listen(port, host);
  await once(socket, "listening"); // fails when another server is there already
  socket.close();
  await once(socket, "close");
  const env = { ...process.env, NODE_ENV: "production", SOUQAK_LOCAL_CUSTOMER_TEST: "1" };
  delete env.CI;
  const next = new URL("../node_modules/next/dist/bin/next", import.meta.url);
  await start(t, port, process.execPath, [fileURLToPath(next), "start", "-H", host, "-p", String(port)],
    { cwd: fileURLToPath(new URL("../", import.meta.url)), env });
  // Pages, a refused answer, a missing page, a picture and a page of the review gallery. A redirect shows nothing itself.
  for (const [path, expected] of [["/", 200], ["/api/catalog", 403], ["/no-such-page", 404],
    ["/design/airpods.webp", 200], ["/review-gallery/en.html", 200], ["/customer/test", 200]]) {
    const { status, headers } = await get(port, path);
    assert.equal(status, expected, path);
    assert.deepEqual(headers["x-frame-options"], ["DENY"], path);
    // The rule for all pages must not push out the stricter one that this page writes itself.
    if (path === "/customer/test") assert.match(headers["content-security-policy"]?.join() ?? "", /^default-src 'none'; /);
  }
});
