// A real S3 server and a real ClamAV, in Docker. Run: node tests/storage-docker.mjs
//
// Needs Docker with about 4 GB of memory, the internet for the first pull, and some minutes: ClamAV reads all
// its virus names at the start. It makes two containers with names of its own and removes only those.
// It reads the images and the scanner's settings from deploy/production/compose.yaml, so that it asks what really runs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { deflateSync } from "node:zlib";
import { createClamav } from "../lib/server/clamav.ts";
import { createS3Store } from "../lib/server/s3-store.ts";

const compose = readFileSync(new URL("../deploy/production/compose.yaml", import.meta.url), "utf8");
const image = name => new RegExp(`image: "?(${name}:[^\\s"]+)`).exec(compose)[1];
const images = { storage: image("versity/versitygw"), scanner: image("clamav/clamav") };
// Such as CLAMD_CONF_AlertExceedsMax: "yes".
const scannerSettings = [...compose.matchAll(/(CLAMD_CONF_\w+)(?:: *|=)"?(\w+)/g)]
  .flatMap(([, name, value]) => ["--env", `${name}=${value}`]);
// The largest file that the database allows.
const largest = 33_554_432;

const run = randomBytes(4).toString("hex");
const names = { storage: `souqak-test-storage-${run}`, scanner: `souqak-test-scanner-${run}` };
const login = { key: "test" + randomBytes(8).toString("hex"), secret: randomBytes(20).toString("hex") };
const docker = (...args) => execFileSync("docker", args, { timeout: 15 * 60_000, encoding: "utf8",
  env: { ...process.env, ROOT_ACCESS_KEY: login.key, ROOT_SECRET_KEY: login.secret } }).trim();
const address = (name, port) => /127\.0\.0\.1:\d+/.exec(docker("port", name, `${port}/tcp`))[0];

async function until(what, ready, minutes) {
  const end = Date.now() + minutes * 60_000;
  while (!await ready().catch(() => false)) {
    if (Date.now() > end) throw Error(`${what} was not ready after ${minutes} minutes`);
    await pause(1_000);
  }
}
const ping = where => new Promise((resolve, reject) => {
  const [host, port] = where.split(":");
  const socket = connect({ host, port: Number(port) }, () => socket.write("zPING\0"));
  socket.setTimeout(5_000, () => socket.destroy(Error("silent")));
  socket.on("data", data => { resolve(String(data).startsWith("PONG")); socket.destroy(); });
  socket.on("error", reject).on("close", () => reject(Error("closed")));
});

let settings, store, scanner, patient;

before(async () => {
  // Without values on the command line, where other programs could read them.
  docker("run", "--detach", "--rm", "--name", names.storage, "--publish", "127.0.0.1::7070",
    "--env", "ROOT_ACCESS_KEY", "--env", "ROOT_SECRET_KEY", "--env", "VGW_REGION=us-east-1", "--entrypoint", "sh",
    images.storage, "-c", "mkdir -p /data/files && exec versitygw --port :7070 --health /health posix /data");
  docker("run", "--detach", "--rm", "--name", names.scanner, "--publish", "127.0.0.1::3310", ...scannerSettings,
    images.scanner);
  settings = { endpoint: "http://" + address(names.storage, 7070), region: "us-east-1", bucket: "files", ...login };
  store = createS3Store(settings);
  const clamd = address(names.scanner, 3310);
  scanner = createClamav({ address: clamd });
  // For what costs ClamAV seconds even on a fast computer. On a Mac its image runs emulated, much slower.
  patient = createClamav({ address: clamd }, { scanMs: 10 * 60_000 });
  await until("The storage", async () => (await fetch(settings.endpoint + "/health")).ok, 1);
  await until("ClamAV", () => ping(clamd), 15);
}, { timeout: 40 * 60_000 });

after(() => {
  for (const name of Object.values(names)) {
    try {
      docker("rm", "--force", "--volumes", name);
    } catch {
      console.error("Not removed, or never started:", name);
    }
  }
});

const hash = content => createHash("sha256").update(content).digest("hex");
async function scan(content, by = scanner) {
  const key = randomUUID();
  await store.put(key, content);
  const result = await by.scan((await store.get(key)).stream);
  await store.delete(key);
  return result;
}

test("the storage keeps content whole and forgets it", async () => {
  const key = randomUUID();
  assert.equal(await store.get(key), null);
  for (const content of [Buffer.from("سوقك"), randomBytes(largest)]) {
    await store.put(key, content);
    const found = await store.get(key);
    assert.equal(found.bytes, content.length);
    assert.equal(hash(Buffer.from(await new Response(found.stream).arrayBuffer())), hash(content));
  }
  await store.delete(key);
  await store.delete(key);
  assert.equal(await store.get(key), null);
});

test("a wrong secret or bucket is an error, not a missing file", async () => {
  const key = randomUUID();
  await assert.rejects(createS3Store({ ...settings, secret: "wrong" }).get(key), /refused: 403/);
  await assert.rejects(createS3Store({ ...settings, bucket: "nobody" }).get(key), /refused: 404 NoSuchBucket/);
});

// Harmless, but every scanner knows it. In two parts, so that this file itself raises no alarm.
const eicar = Buffer.from(String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$` + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
const harmless = Buffer.from("سوقك");
/** A PDF with these contents, packed as in a real one. */
const pdf = (...contents) => Buffer.concat([Buffer.from("%PDF-1.7\n"), ...contents.flatMap((content, index) => {
  const packed = deflateSync(content);
  return [Buffer.from(`${index + 1} 0 obj\n<< /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`), packed,
    Buffer.from("\nendstream\nendobj\n")];
}), Buffer.from("trailer\n<< /Root 1 0 R >>\n%%EOF\n")]);

test("ClamAV refuses the EICAR test text and lets other content through", async () => {
  assert.equal(await scan(eicar), "refused");
  assert.equal(await scan(harmless), "clean");
});

// The next two belong together. ClamAV also says "OK" to a file that it stopped reading at one of its limits,
// unless AlertExceedsMax is yes. Only then "clean" means that it read everything.
test("a small file that unpacks past ClamAV's limit is refused, not called clean", async () => {
  // MaxFileSize is 100 MB. Without the setting this is "clean".
  assert.equal(await scan(pdf(Buffer.alloc(101 * 1024 * 1024)), patient), "refused");
});

test("ClamAV takes the largest file and reads it to its end", async () => {
  assert.equal(await scan(randomBytes(largest)), "clean");
  const filled = randomBytes(largest - 100_000);
  assert.equal(await scan(pdf(filled, harmless)), "clean");
  assert.equal(await scan(pdf(filled, eicar)), "refused");
});
