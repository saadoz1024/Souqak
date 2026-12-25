// app/api/health/route.ts with a pretended pool. tests/production-system.mjs asks the real one.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { GET } from "../app/api/health/route.ts";
import { createDatabase, type Database, type Pool } from "../lib/server/db.ts";

const shared = globalThis as typeof globalThis & { souqakDatabase?: Promise<Database>; souqakIntegrations?: unknown };
const secret = "postgresql://souqak_app:hunter2@database.example/souqak";
let connections = 0;

function connect({ down = false, limited = true } = {}) {
  const pool = Object.assign(new EventEmitter(), {
    async connect() {
      connections += 1;
      if (down) throw Object.assign(new Error(secret), { code: "ECONNREFUSED" });
      return {
        query: async ({ text }: { text: string }) => ({ rows: [{ limited }], rowCount: 1, command: text }),
        release() {},
      };
    },
    async end() {},
  }) as unknown as Pool;
  process.env.SOUQAK_DATABASE_URL = secret;
  process.env.SOUQAK_ORIGIN = "http://127.0.0.1:3200";
  shared.souqakDatabase = Promise.resolve(createDatabase(pool));
}

const ask = async (path = "") => {
  const response = await GET(new Request("http://10.0.0.7:3200/api/health" + path));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
};
const notReady = { status: 503, body: { alive: true, ready: false } };

beforeEach(t => {
  connections = 0;
  delete process.env.SOUQAK_DATABASE_URL;
  delete process.env.SOUQAK_ADDRESS_HEADER;
  delete shared.souqakDatabase;
  delete shared.souqakIntegrations;
  if ("mock" in t) t.mock.method(console, "error", () => {});
});

test("ready while the database answers", async () => {
  connect();
  assert.deepEqual(await ask(), { status: 200, body: { alive: true, ready: true } });
});

test("not ready without a database, and it can become ready again", async () => {
  assert.deepEqual(await ask(), notReady);
  connect({ down: true });
  assert.deepEqual(await ask(), notReady);
  connect();
  assert.equal((await ask()).status, 200);
});

test("not ready with a login that db.ts refuses, or with a wrong setting", async () => {
  connect({ limited: false });
  assert.deepEqual(await ask(), notReady);
  connect();
  process.env.SOUQAK_ORIGIN = "http://shop.example";
  assert.deepEqual(await ask(), notReady);
});

test("not ready with a key for digital codes that would only switch them off", async t => {
  const said = t.mock.method(console, "error", () => {});
  t.after(() => { delete process.env.SOUQAK_CODES_KEY; });
  connect();
  for (const key of ["", " ", Buffer.alloc(32, 7).toString("base64")]) {
    process.env.SOUQAK_CODES_KEY = key;
    assert.equal((await ask()).status, 200, `a key of ${key.length} letters`);
  }
  // As long as the key has to be, but written like the other secrets. And one that lost its end.
  for (const key of ["07".repeat(32), Buffer.alloc(32, 7).toString("base64").slice(0, 40)]) {
    process.env.SOUQAK_CODES_KEY = key;
    assert.deepEqual(await ask(), notReady);
    assert.deepEqual(said.mock.calls.at(-1)?.arguments, ["Not ready:", "SOUQAK_CODES_KEY"]);
  }
});

test("not ready with a payment company but without the login for payments, and the log names it", async t => {
  const said = t.mock.method(console, "error", () => {});
  const company = { SOUQAK_PAYMENT: "test", SOUQAK_PAYMENT_URL: "http://127.0.0.1:4000",
    SOUQAK_PAYMENT_KEY: "invented", SOUQAK_PAYMENT_NOTICE_SECRET: "invented" };
  t.after(() => {
    for (const setting of [...Object.keys(company), "SOUQAK_PAYMENTS_DATABASE_URL"]) delete process.env[setting];
  });
  connect();
  Object.assign(process.env, company);
  // Compose passes an unset setting as an empty text.
  for (const login of ["", " "]) {
    process.env.SOUQAK_PAYMENTS_DATABASE_URL = login;
    assert.deepEqual(await ask(), notReady);
    assert.deepEqual(said.mock.calls.at(-1)?.arguments, ["Not ready:", "SOUQAK_PAYMENTS_DATABASE_URL"]);
  }
  process.env.SOUQAK_PAYMENTS_DATABASE_URL = "postgresql://invented@database.example/souqak";
  assert.equal((await ask()).status, 200);
});

test("not ready with a half-filled block of settings, and the log names the missing one", async t => {
  const said = t.mock.method(console, "error", () => {});
  for (const [missing, half] of Object.entries({
    SOUQAK_MAIL_FROM: { SOUQAK_SMTP_URL: "smtp://mailpit:1025" },
    SOUQAK_PAYMENT_KEY: { SOUQAK_PAYMENT: "test", SOUQAK_PAYMENT_URL: "http://127.0.0.1:4000" },
  })) {
    connect();
    Object.assign(process.env, half);
    try {
      assert.deepEqual(await ask(), notReady, missing);
      assert.deepEqual(said.mock.calls.at(-1)?.arguments, ["Not ready:", missing]);
    } finally {
      for (const setting of Object.keys(half)) delete process.env[setting];
    }
  }
  connect();
  assert.equal((await ask()).status, 200);
});

test("a half-filled block does not end the app, and integrations.ts says so", async () => {
  connect();
  process.env.SOUQAK_PAYMENT = "test";
  try {
    assert.deepEqual(await ask("?only=alive"), { status: 200, body: { alive: true } });
    assert.deepEqual(await ask(), notReady);
  } finally {
    delete process.env.SOUQAK_PAYMENT;
  }
  // Its words as one line. How the worker ends is in tests/worker.test.mjs.
  const file = readFileSync(new URL("../lib/server/integrations.ts", import.meta.url), "utf8");
  const words = file.replaceAll(/\s+(?:\/\/|\*) /g, " ");
  assert.match(words, /The app .* stays up: \/api\/health answers 503/);
  assert.doesNotMatch(words, /stops the app/);
});

test("alive does not ask the database", async () => {
  connect({ down: true });
  assert.deepEqual(await ask("?only=alive"), { status: 200, body: { alive: true } });
  assert.equal(connections, 0);
});

test("the log does not repeat the address of the database", async t => {
  const lines: string[] = [];
  t.mock.method(console, "error", (...parts: unknown[]) => { lines.push(parts.join(" ")); });
  connect({ down: true });
  await ask();
  assert.ok(lines.length > 0);
  assert.doesNotMatch(lines.join("\n"), /hunter2|database\.example/);
});

test("the log names the reason, but only in words that we know", async t => {
  const lines: string[] = [];
  t.mock.method(console, "error", (...parts: unknown[]) => { lines.push(parts.join(" ")); });
  const reason = async () => {
    assert.deepEqual(await ask(), notReady);
    return lines.at(-1);
  };
  connect({ limited: false });
  assert.equal(await reason(), "Not ready: the database login is not allowed (see db.ts)");
  connect();
  process.env.SOUQAK_ORIGIN = "http://shop.example";
  assert.equal(await reason(), "Not ready: SOUQAK_ORIGIN");
  // db.ts refuses this address before it connects.
  delete shared.souqakDatabase;
  process.env.SOUQAK_DATABASE_URL = secret + "?host=elsewhere.example";
  assert.equal(await reason(), "Not ready: SOUQAK_DATABASE_URL");
  connect();
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort(new DOMException(secret, "TimeoutError")));
  assert.equal(await reason(), "Not ready: the database did not answer");
});

test("many questions at once use one connection", async () => {
  connect();
  const answers = await Promise.all(Array.from({ length: 50 }, () => ask()));
  assert.ok(answers.every(({ status }) => status === 200));
  assert.equal(connections, 1);
});
