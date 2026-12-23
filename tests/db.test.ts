import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import test from "node:test";
import { inspect } from "node:util";
import pg from "pg";
import { appDatabase, createDatabase, isCommitUnknown, type Database, type Pool } from "../lib/server/db.ts";

type Script = {
  fail?: RegExp; error?: object; hang?: RegExp; limited?: boolean; commitTag?: string; refuse?: boolean;
  onCommit?: () => void;
};

function fake(script: Script = {}) {
  const log: string[] = [];
  const released: boolean[] = [];
  let state = "I";
  const pool: Pool = {
    async connect() {
      if (script.refuse) throw Error("password authentication failed for user secret");
      return {
        async query({ text, values }) {
          const name = text.includes("set_config") ? "IDENTIFY " + values!.join("|") : text;
          log.push(name);
          if (name === "COMMIT") script.onCommit?.();
          if (script.hang?.test(name)) return new Promise<never>(() => {});
          if (script.fail?.test(name)) {
            // Not at once: the driver sends a statement only after the one before it.
            await new Promise(setImmediate);
            throw Object.assign(Error("query failed"), script.error);
          }
          if (/\b(BEGIN|COMMIT|ROLLBACK(?! TO))\b/.test(name)) state = name.startsWith("BEGIN") ? "T" : "I";
          return {
            rows: [{ limited: script.limited ?? true }], rowCount: 1,
            command: name === "COMMIT" ? script.commitTag ?? "COMMIT" : name.split(" ")[0],
          };
        },
        release: destroy => { released.push(destroy === true); },
        getTransactionStatus: () => state,
      };
    },
    on: () => {},
    async end() {},
  };
  // This pool answers before any timer can run, so only a missing answer meets the short end limit.
  return { db: createDatabase(pool, undefined, 20), pool, log, released };
}

const alice = { personId: "alice", businessId: "shop" };
// Without its limit a missing answer would hang the whole run instead of failing one test.
const mustEnd = { timeout: 2_000 };

/** Runs work on the app's own database, connected through this address. */
async function connectedTo<T>(address: string, work: (db: Database) => Promise<T>) {
  const before = process.env.SOUQAK_DATABASE_URL;
  const shared = globalThis as { souqakDatabase?: unknown };
  process.env.SOUQAK_DATABASE_URL = address;
  let db: Database | null | undefined;
  try {
    db = await appDatabase();
    return await work(db!);
  } finally {
    await db?.close();
    delete shared.souqakDatabase;
    if (before === undefined) delete process.env.SOUQAK_DATABASE_URL;
    else process.env.SOUQAK_DATABASE_URL = before;
  }
}

test("without a connection setting there is no database", async () => {
  const before = process.env.SOUQAK_DATABASE_URL;
  delete process.env.SOUQAK_DATABASE_URL;
  try {
    assert.equal(await appDatabase(), null);
  } finally {
    if (before !== undefined) process.env.SOUQAK_DATABASE_URL = before;
  }
});

test("a request names the person, commits, and cleans the connection", async () => {
  const { db, log, released } = fake();
  assert.equal(await db.transaction(alice, async query => (await query("SELECT 1")).rowCount), 1);
  assert.deepEqual(log, ["BEGIN ISOLATION LEVEL READ COMMITTED", "IDENTIFY alice|shop", "SELECT 1", "COMMIT", "DISCARD ALL"]);
  assert.deepEqual(released, [false]);
});

test("no identity is sent as empty, and read only is asked of the database", async () => {
  const { db, log } = fake();
  await db.transaction(null, async () => {}, { readOnly: true });
  assert.deepEqual(log.slice(0, 2), ["BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY", "IDENTIFY |"]);
});

test("bad identities never reach the database", async () => {
  const { db, log } = fake();
  for (const identity of [{ personId: "" }, { personId: "a b" }, { personId: "a';--" },
    { personId: "alice", businessId: "Shop" }, { personId: 1 as unknown as string }])
    await assert.rejects(db.transaction(identity, async () => {}), /Invalid identity/);
  assert.deepEqual(log, []);
});

test("an error rolls back and the query handle dies with the transaction", async () => {
  const { db, log, released } = fake();
  let stolen!: (sql: string) => Promise<unknown>;
  await assert.rejects(db.transaction(alice, async query => {
    stolen = query;
    throw Error("boom");
  }), /boom/);
  assert.deepEqual(log.slice(2), ["ROLLBACK", "DISCARD ALL"]);
  assert.deepEqual(released, [false]);
  await assert.rejects(stolen("SELECT 1"), /Transaction is over/);
});

test("work cannot end the transaction itself", async () => {
  const { db } = fake();
  await db.transaction(alice, async query => {
    for (const sql of ["COMMIT", " rollback", "BEGIN", "end"])
      await assert.rejects(query(sql), /Transaction control/);
    await query("ROLLBACK TO SAVEPOINT a");
  });
});

test("a COMMIT hidden behind a comment is not reported as saved", async () => {
  const { db, log, released } = fake();
  await assert.rejects(db.transaction(alice, query => query("/* x */ COMMIT")), /Transaction control/);
  assert.deepEqual(log.slice(2), ["/* x */ COMMIT", "ROLLBACK", "DISCARD ALL"]);
  assert.deepEqual(released, [false]);
  // Without this method the check above would silently do nothing.
  assert.equal(typeof pg.Client.prototype.getTransactionStatus, "function");
});

test("two statements can be started together and both may fail", mustEnd, async () => {
  const refused = { fail: /^SELECT/, error: { severity: "ERROR" } };
  const both = async (query: (sql: string, values: unknown[]) => Promise<unknown>) => {
    const first = query("SELECT 1", []);
    const second = query("SELECT 2", []);
    await first;
    await second;
  };
  for (const run of [fake(refused).db.transaction(alice, both), fake(refused).db.forAccount()("alice", both)])
    await assert.rejects(run, /query failed/);
  // The test runner fails this test for a rejection that nobody hears.
  await new Promise(setImmediate);
});

test("a failed statement nobody waited for is not reported as saved", mustEnd, async () => {
  const forget = async (query: (sql: string) => Promise<unknown>) => { void query("SELECT 1"); return "saved"; };
  // The server knows its own failure and answers ROLLBACK.
  const failed = fake({ fail: /^SELECT/, error: { severity: "ERROR" }, commitTag: "ROLLBACK" });
  await assert.rejects(failed.db.transaction(alice, forget), /Transaction failed/);
  // It knows nothing of a statement the driver could not send, and would answer COMMIT.
  const unsent = fake({ fail: /^SELECT/ });
  await assert.rejects(unsent.db.transaction(alice, forget), /Transaction failed/);
  assert.ok(!unsent.log.includes("COMMIT"));
  await new Promise(setImmediate);
});

test("a failed rollback or cleanup destroys the connection", async () => {
  const broken = fake({ fail: /^ROLLBACK$/ });
  await assert.rejects(broken.db.transaction(alice, async () => { throw Error("boom"); }), /boom/);
  assert.deepEqual(broken.released, [true]);
  const dirty = fake({ fail: /^DISCARD/ });
  assert.equal(await dirty.db.transaction(alice, async () => "saved"), "saved");
  assert.deepEqual(dirty.released, [true]);
});

test("a swallowed query error is not reported as saved", async () => {
  const { db } = fake({ commitTag: "ROLLBACK" });
  await assert.rejects(db.transaction(alice, async () => {}), /Transaction failed/);
});

test("an unsafe login is refused before any work", async () => {
  const { db, log } = fake({ limited: false });
  let ran = false;
  await assert.rejects(db.transaction(alice, async () => { ran = true; }), /not allowed/);
  assert.equal(ran, false);
  assert.ok(!log.includes("COMMIT"));
});

test("connection failures tell the caller nothing and the operator only the code", mustEnd, async t => {
  const logged = t.mock.method(console, "error", () => {});
  const attempt = (connect: Pool["connect"]) =>
    assert.rejects(createDatabase({ ...fake().pool, connect }).transaction(alice, async () => {}),
      { message: "Database unavailable" });
  const secret = "password authentication failed for user hidden";
  await attempt(async () => { throw Object.assign(Error(secret), { code: "28P01" }); });
  await attempt(async () => { throw Error(secret); });
  // The driver throws at once when it cannot read the address or a certificate file.
  await attempt(() => { throw Object.assign(Error(secret), { code: "ERR_INVALID_URL" }); });
  await connectedTo("postgres://hidden:hidden@127.0.0.1:1/db?sslrootcert=/no/such/file.pem", db =>
    assert.rejects(db.query(null, "SELECT 1"), { message: "Database unavailable" }));
  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [
    ["Database unavailable:", "28P01"],
    ["Database unavailable:", "no code (no answer in time, or a server without encryption)"],
    ["Database unavailable:", "ERR_INVALID_URL"],
    ["Database unavailable:", "ENOENT"],
  ]);
});

test("the address may only say how to encrypt", async () => {
  for (const rest of ["?statement_timeout=0", "?sslmode=require&options=-c%20search_path%3Dpublic", "?%6Cock_timeout=0",
    "?host=elsewhere", "?ssl", "?ssl=0", ":port"])
    await assert.rejects(connectedTo("postgres://hidden:hidden@localhost" + rest, async () => {}), error => {
      assert.match((error as Error).message, /^SOUQAK_DATABASE_URL must/);
      assert.doesNotMatch(inspect(error), /hidden/);
      return true;
    }, rest);
});

test("the connection is encrypted unless the address says otherwise, and carries its limits", mustEnd, async t => {
  t.mock.method(console, "error", () => {});
  const first: Buffer[] = [];
  const server = createServer(socket => {
    socket.on("error", () => {}).once("data", data => { first.push(data); socket.destroy(); });
  });
  t.after(() => server.close());
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = `postgres://hidden:hidden@127.0.0.1:${(server.address() as AddressInfo).port}/db`;
  for (const rest of ["", "?sslmode=disable"])
    await assert.rejects(connectedTo(address + rest, db => db.query(null, "SELECT 1")), { message: "Database unavailable" });
  // PostgreSQL's request for encryption, and nothing else.
  assert.equal(first[0].toString("hex"), "0000000804d2162f");
  const settings = first[1].subarray(8).toString().split("\0");
  for (const [name, value] of [["statement_timeout", "5000"], ["lock_timeout", "3000"],
    ["idle_in_transaction_session_timeout", "10000"], ["options", "-c search_path=pg_catalog,pg_temp -c jit=off"]])
    assert.equal(settings[settings.indexOf(name) + 1], value, name);
});

test("a shutdown message right after the pool hands over a connection does not stop the process", mustEnd, async () => {
  // The real pool, with a connection that is told to close in the same moment.
  class Closing extends EventEmitter {
    connect(done: () => void) {
      setImmediate(() => { done(); this.emit("error", Error("terminating connection")); });
    }
    async query() { throw Error("not queryable"); }
    end(done?: () => void) { done?.(); }
  }
  const pool = new pg.Pool({ Client: Closing as never });
  await assert.rejects(createDatabase(pool).transaction(alice, async () => {}), /not queryable/);
});

test("cancel and time limit destroy the connection without committing", mustEnd, async () => {
  const hung = fake({ hang: /^SELECT/ });
  const stop = new AbortController();
  const pending = hung.db.transaction(alice, query => query("SELECT 1"), { signal: stop.signal });
  setImmediate(() => stop.abort(Error("gone")));
  await assert.rejects(pending, /gone/);
  assert.deepEqual(hung.released, [true]);
  assert.ok(!hung.log.includes("COMMIT"));

  const slow = fake();
  await assert.rejects(createDatabase(slow.pool, 20).transaction(alice, () => new Promise(() => {})),
    { name: "TimeoutError" });
  assert.deepEqual(slow.released, [true]);

  const early = fake();
  await assert.rejects(early.db.transaction(alice, async () => {}, { signal: AbortSignal.abort(Error("early")) }), /early/);
  assert.deepEqual(early.log, []);
});

test("a COMMIT without an answer is unknown, and nothing is sent after it", mustEnd, async () => {
  const { db, log, released } = fake({ hang: /^COMMIT$/ });
  await assert.rejects(db.transaction(alice, async () => "saved"),
    { name: "CommitUnknownError", code: "COMMIT_UNKNOWN", message: "The change may or may not be saved" });
  await assert.rejects(db.query(alice, "UPDATE a"), isCommitUnknown);
  assert.equal(log.filter(name => name === "ROLLBACK" || name === "DISCARD ALL").length, 0);
  assert.deepEqual(released, [true, true]);
});

test("only the server's own refusal of COMMIT means not saved", async () => {
  for (const error of [undefined, { severity: "FATAL", code: "57P01" }, { severity: "PANIC", code: "XX000" },
    { severity: "ERROR", code: "08P01" }]) {
    const broken = fake({ fail: /^COMMIT$/, error });
    await assert.rejects(broken.db.query(alice, "UPDATE a"), isCommitUnknown);
    assert.equal(broken.log.at(-1), "COMMIT");
    assert.deepEqual(broken.released, [true]);
  }
  const refused = fake({ fail: /^COMMIT$/, error: { severity: "ERROR", code: "23505" } });
  await assert.rejects(refused.db.query(alice, "UPDATE a"), { message: "query failed", code: "23505" });
  assert.deepEqual(refused.log.slice(-3), ["COMMIT", "ROLLBACK", "DISCARD ALL"]);
  assert.deepEqual(refused.released, [false]);
  assert.ok(![undefined, null, "COMMIT_UNKNOWN", Error("x")].some(isCommitUnknown));
});

test("a read-only request has nothing to save, so it fails as usual", mustEnd, async () => {
  const { db, log, released } = fake({ hang: /^COMMIT$/ });
  await assert.rejects(db.query(alice, "SELECT 1", [], { readOnly: true }), { message: "Database unavailable" });
  assert.equal(log.at(-1), "COMMIT");
  assert.deepEqual(released, [true]);
});

test("a cancel during COMMIT cannot hide what happened", mustEnd, async () => {
  for (const hang of [undefined, /^COMMIT$/]) {
    const stop = new AbortController();
    const { db, released } = fake({ hang, onCommit: () => stop.abort(Error("gone")) });
    const saving = db.transaction(alice, async () => "saved", { signal: stop.signal });
    if (hang) await assert.rejects(saving, isCommitUnknown);
    else assert.equal(await saving, "saved");
    assert.deepEqual(released, [Boolean(hang)]);
  }
});

test("a ROLLBACK or clean-up without an answer ends in time and destroys the connection", mustEnd, async () => {
  for (const hang of [/^ROLLBACK$/, /^DISCARD/]) {
    const failing = fake({ hang });
    await assert.rejects(failing.db.transaction(alice, async () => { throw Error("boom"); }), /boom/);
    assert.deepEqual(failing.released, [true]);
  }
  const saved = fake({ hang: /^DISCARD/ });
  assert.equal(await saved.db.transaction(alice, async () => "saved"), "saved");
  assert.deepEqual(saved.released, [true]);
});

test("the app waits a little longer than the server's 5 seconds for the end", mustEnd, async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const hang of [/^COMMIT$/, /^ROLLBACK$/, /^DISCARD/]) {
    const { pool, released } = fake({ hang });
    const pending = createDatabase(pool).transaction(alice, async () => {
      if (hang.source.includes("ROLLBACK")) throw Error("boom");
    }).catch(() => {});
    await new Promise(setImmediate);
    t.mock.timers.tick(5_000);
    await new Promise(setImmediate);
    assert.deepEqual(released, []);
    t.mock.timers.tick(1_000);
    await pending;
    assert.deepEqual(released, [true]);
  }
});
