import assert from "node:assert/strict";
import test from "node:test";
import { appDatabase, createDatabase, type Pool } from "../lib/server/db.ts";

type Script = { fail?: RegExp; hang?: RegExp; limited?: boolean; commitTag?: string; refuse?: boolean };

function fake(script: Script = {}) {
  const log: string[] = [];
  const released: boolean[] = [];
  const pool: Pool = {
    async connect() {
      if (script.refuse) throw Error("password authentication failed for user secret");
      return {
        async query({ text, values }) {
          const name = text.includes("set_config") ? "IDENTIFY " + values!.join("|") : text;
          log.push(name);
          if (script.hang?.test(name)) return new Promise<never>(() => {});
          if (script.fail?.test(name)) throw Error("query failed");
          return {
            rows: [{ limited: script.limited ?? true }], rowCount: 1,
            command: name === "COMMIT" ? script.commitTag ?? "COMMIT" : name.split(" ")[0],
          };
        },
        release: destroy => { released.push(destroy === true); },
        on: () => {},
        removeListener: () => {},
      };
    },
    on: () => {},
    async end() {},
  };
  return { db: createDatabase(pool), pool, log, released };
}

const alice = { personId: "alice", businessId: "shop" };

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

test("connection failures do not expose server details", async () => {
  const { db } = fake({ refuse: true });
  await assert.rejects(db.transaction(alice, async () => {}), { message: "Database unavailable" });
});

test("cancel and time limit destroy the connection without committing", async () => {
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
