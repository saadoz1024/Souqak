// Two messages at the same moment. The embedded database has one connection and cannot show this.
// Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/messages-native.mjs
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";

const bin = process.env.SOUQAK_PG_BIN;
const exe = name => join(bin, name + (process.platform === "win32" ? ".exe" : ""));
const host = "127.0.0.1";

/** A new PostgreSQL in its own temporary folder, stopped and deleted after the test. */
async function startServer(t) {
  assert.ok(bin, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const root = await mkdtemp(join(tmpdir(), "souqak-messages-"));
  const data = join(root, "data");
  const passwordFile = join(root, "init-password");
  const adminPassword = randomBytes(32).toString("hex");
  const appPassword = randomBytes(32).toString("hex");
  let server, log, admin, pool;
  t.after(async () => {
    try {
      await Promise.all([admin?.end(), pool?.end()]);
    } finally {
      try {
        if (server?.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { timeout: 30_000 });
          await exited;
        }
      } finally {
        await log?.close();
      }
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  await writeFile(passwordFile, adminPassword + "\n", { mode: 0o600 });
  execFileSync(exe("initdb"), ["-D", data, "-U", "fixture", "--auth=scram-sha-256",
    "--pwfile=" + passwordFile, "--no-locale", "-E", "UTF8"], { timeout: 60_000 });
  await rm(passwordFile);
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  log = await open(join(root, "postgres.log"), "w");
  server = spawn(exe("postgres"), ["-D", data, "-h", host, "-p", String(port),
    "-c", "unix_socket_directories="], { stdio: ["ignore", log.fd, log.fd] });
  await once(server, "spawn");
  const connection = { host, port, database: "postgres", ssl: false,
    connectionTimeoutMillis: 3_000, query_timeout: 10_000 };
  for (let attempt = 0; !admin; attempt++) {
    const client = new pg.Client({ ...connection, user: "fixture", password: adminPassword });
    try {
      await client.connect();
      admin = client;
    } catch (error) {
      await client.end();
      if (server.exitCode !== null || attempt === 60) throw error;
      await delay(150);
    }
  }
  t.diagnostic("Native PostgreSQL " + (await admin.query("SHOW server_version")).rows[0].server_version);
  const { a, b } = customers();
  await prepare({ exec: sql => admin.query(sql), query: (sql, values) => admin.query(sql, values),
    password: appPassword }, a.id, b.id);
  pool = new pg.Pool({ ...connection, user: "souqak_app", password: appPassword, max: 4,
    options: "-c jit=off" }); // As lib/server/db.ts does.
  return { a, b, db: createDatabase(pool), admin: async (sql, values) => (await admin.query(sql, values)).rows };
}

// `a` works at shop-a, `b` shops there.
test("messages at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin(`UPDATE souqak.memberships SET permissions = permissions
    || ARRAY['business.message.read','business.message.send'] WHERE user_id = $1`, [a.id]);
  const buyer = { personId: b.id };
  const store = { personId: a.id, businessId: "shop-a" };
  const ask = (identity, call, values) => db.transaction(identity, async query =>
    (await query(`SELECT messaging.${call} AS answer`, values)).rows[0].answer);
  const start = (key, text) => ask(buyer, "start_conversation('product','shop-a-cup',$1,$2,'{}')", [key, text]);
  const send = (identity, id, key, text) => ask(identity, "send_message($1,$2,$3,'{}')", [id, key, text]);
  const count = async table => (await admin(`SELECT count(*)::int AS n FROM ${table}`))[0].n;
  let conversation;

  await t.test("two first messages at once make one conversation with both", async () => {
    const answers = await Promise.all([start(randomUUID(), "one"), start(randomUUID(), "two")]);
    assert.deepEqual(answers.map(x => x.outcome), ["ok", "ok"]);
    assert.equal(answers[0].conversation, answers[1].conversation);
    assert.deepEqual(answers.map(x => x.message.number).sort(), [1, 2]);
    assert.deepEqual([await count("messaging.conversations"), await count("messaging.messages")], [1, 2]);
    conversation = answers[0].conversation;
  });

  await t.test("the same key on two connections sends once", async () => {
    for (let round = 0; round < 10; round++) {
      const key = randomUUID();
      const answers = await Promise.all([1, 2].map(() => send(buyer, conversation, key, "once " + round)));
      assert.deepEqual(answers.map(x => x.outcome), ["ok", "ok"]);
      assert.deepEqual(answers.map(x => x.repeated).sort(), [false, true]);
    }
    assert.equal(await count("messaging.messages"), 12);
  });

  await t.test("20 messages at once leave no gap, and both counters agree with them", async () => {
    const answers = await Promise.all(Array.from({ length: 20 },
      (_, i) => send(i % 2 ? store : buyer, conversation, randomUUID(), "burst " + i)));
    assert.deepEqual(answers.map(x => x.message.number).sort((x, y) => x - y),
      Array.from({ length: 20 }, (_, i) => 13 + i));
    const [wrong] = await admin(`SELECT count(*)::int AS n FROM messaging.messages m WHERE m.asked <>
      (SELECT count(*) FROM messaging.messages x WHERE x.conversation_id = m.conversation_id
        AND x.number <= m.number AND x.by_asker)`);
    assert.equal(wrong.n, 0);
    assert.equal((await ask(store, "count_unread()", [])).messages, 22);
  });

  await t.test("a removal and a send at once: the send is saved before it, or refused", async () => {
    for (let round = 0; round < 10; round++) {
      await admin("UPDATE souqak.memberships SET active = true WHERE user_id = $1", [a.id]);
      const [answer] = await Promise.all([send(store, conversation, randomUUID(), "late " + round),
        admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1", [a.id])]);
      assert.ok(["ok", "denied"].includes(answer.outcome), answer.outcome);
      assert.equal((await send(store, conversation, randomUUID(), "after")).outcome, "denied");
    }
  });
});
