// Run with: node --test tests/account-store.mjs
// Needs @electric-sql/pglite 0.3.14, like the other embedded database suites.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth, limits } from "../lib/server/auth.ts";

const sql = name => readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");
const boundaries = await sql("2026-12-12-merchant-boundaries");
const migration = await sql("2026-12-23-accounts");
const tables = "auth_private.accounts, auth_private.sessions, auth_private.budgets";
const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

// The app's login reaches the database only as a member of sq_accounts.
async function open(dir) {
  const db = new PGlite(dir);
  if (!(await db.query("SELECT FROM pg_roles WHERE rolname = 'app'")).rows.length) {
    await db.exec(`CREATE ROLE sq_guest; CREATE ROLE sq_member; CREATE ROLE sq_publish;
      CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE app IN ROLE sq_accounts; CREATE ROLE outsider`);
    await db.exec(boundaries);
    // Stands in for 2026-12-22-app-connection.sql until that migration is in this branch.
    await db.exec("ALTER TABLE souqak.identities ALTER COLUMN principal DROP NOT NULL");
    await db.exec(migration);
  }
  await db.exec("SET SESSION AUTHORIZATION app");
  const query = async (text, values) => {
    const result = await db.query(text, values);
    return { rows: result.rows, rowCount: result.affectedRows ?? null };
  };
  return { db, query };
}

async function asOwner(db, work) {
  await db.exec("SET SESSION AUTHORIZATION postgres");
  try {
    return await work();
  } finally {
    await db.exec("SET SESSION AUTHORIZATION app");
  }
}

// The existing auth tests, unchanged in what they assert, over the database store.
const shared = await open();
after(() => shared.db.close());
let ready = Promise.resolve();
globalThis.souqakAccountStore = () => {
  // A new store is empty from its first use, as a new in-memory store is.
  let emptied;
  return createPostgresAccountStore(async (text, values) => {
    emptied ??= ready = ready.then(() => asOwner(shared.db,
      () => shared.db.exec("TRUNCATE souqak.identities CASCADE; TRUNCATE " + tables)));
    await emptied;
    return shared.query(text, values);
  });
};
await import("./auth-lifecycle.test.ts");
await import("./contact-change.test.ts");

async function enrolled(query, clock = () => 1_000) {
  const codes = [];
  const auth = createStoredAuth(clock, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore(query));
  const email = address();
  const password = fresh();
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes[0])).ok);
  return { auth, codes, email, password };
}

async function own(t) {
  const opened = await open();
  t.after(() => opened.db.close());
  return opened;
}

test("a restart keeps people signed in and keeps their password", async t => {
  const dir = await mkdtemp(join(tmpdir(), "accounts-"));
  let opened = await open(dir);
  t.after(async () => {
    await opened.db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { auth, email, password } = await enrolled(opened.query);
  const { session } = await auth.signIn(email, password);
  const before = await auth.resolve(session);
  await opened.db.close();

  opened = await open(dir);
  const restarted = createStoredAuth(() => 2_000, () => {}, createPostgresAccountStore(opened.query));
  assert.deepEqual(await restarted.resolve(session), before);
  assert.ok((await restarted.signIn(email, password)).ok);
});

test("two uses of one code at the same moment let only one through", async t => {
  const { query } = await own(t);
  const codes = [];
  const auth = createStoredAuth(() => 1_000, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore(query));
  const email = address();
  await auth.register(email, fresh());
  const confirmed = await Promise.all([auth.confirm(codes[0]), auth.confirm(codes[0])]);
  assert.deepEqual(confirmed.map(r => r.ok).sort(), [false, true]);
  await auth.requestRecovery(email);
  const passwords = [fresh(), fresh()];
  const reset = await Promise.all(passwords.map(value => auth.reset(codes[1], value)));
  assert.deepEqual(reset.map(r => r.ok).sort(), [false, true]);
  const logins = await Promise.all(passwords.map(value => auth.signIn(email, value)));
  assert.deepEqual(logins.map(r => r.ok), reset.map(r => r.ok));
});

test("a sign-in that checked the old password cannot start a session after a reset", async t => {
  const { query } = await own(t);
  const { auth, codes, email, password } = await enrolled(query);
  await auth.requestRecovery(email);
  let held = true;
  const slow = createStoredAuth(() => 1_000, () => {}, createPostgresAccountStore(async (text, values) => {
    if (held && text.includes(".create_session(")) {
      held = false;
      assert.ok((await auth.reset(codes[1], fresh())).ok);
    }
    return query(text, values);
  }));
  assert.deepEqual(await slow.signIn(email, password), { ok: false });
});

test("tries are limited per network address across accounts", async t => {
  const { query } = await own(t);
  const { auth, email, password } = await enrolled(query);
  for (let i = 0; i < limits.addressAttempts; i++) {
    assert.ok(!(await auth.signIn(address(), password, "192.0.2.1")).ok);
  }
  assert.deepEqual(await auth.signIn(email, password, "192.0.2.1"),
    { ok: false, retryAfterMs: limits.windowMs });
  assert.ok((await auth.signIn(email, password, "192.0.2.2")).ok);
});

test("only hashes are stored and only the app role can reach them, through the functions", async t => {
  const { db, query } = await own(t);
  const { auth, codes, email, password } = await enrolled(query);
  const { session } = await auth.signIn(email, password);
  await auth.requestRecovery(email);
  const stored = await asOwner(db, async () => {
    const rows = [];
    for (const table of tables.split(", ")) rows.push(...(await db.query("SELECT * FROM " + table)).rows);
    return JSON.stringify(rows);
  });
  for (const secret of [email, password, session, ...codes]) assert.ok(!stored.includes(secret));
  assert.ok(stored.includes('"kdf_n":32768'));

  for (const table of tables.split(", ")) {
    await assert.rejects(db.query("SELECT * FROM " + table), { code: "42501" });
    await assert.rejects(db.query("DELETE FROM " + table), { code: "42501" });
  }
  await db.exec("SET SESSION AUTHORIZATION outsider");
  await assert.rejects(db.query("SELECT * FROM auth_private.by_email($1, 0)", ["0".repeat(64)]), { code: "42501" });
  await asOwner(db, async () => {});
});

test("only a confirmed account exists as a person, with no membership", async t => {
  const { db, query } = await own(t);
  const codes = [];
  const auth = createStoredAuth(() => 1_000, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore(query));
  const email = address();
  const password = fresh();
  const people = () => asOwner(db, async () =>
    (await db.query("SELECT user_id, principal FROM souqak.identities")).rows);
  await auth.register(email, password);
  assert.deepEqual(await people(), []);
  assert.ok((await auth.confirm(codes[0])).ok);
  const { session } = await auth.signIn(email, password);
  const { accountId } = await auth.resolve(session);
  assert.deepEqual(await people(), [{ user_id: accountId, principal: null }]);
  await asOwner(db, async () =>
    assert.equal((await db.query("SELECT * FROM souqak.memberships")).rows.length, 0));
});

test("the answer does not wait for a slow delivery", async t => {
  const { query } = await own(t);
  const sent = [];
  const work = [];
  // Held until the test releases it, so an answer that waited for it would never come.
  const auth = createStoredAuth(() => 1_000, (_to, _purpose, code) => new Promise((resolve, reject) => {
    sent.push({ code, resolve, reject });
  }), createPostgresAccountStore(query), undefined, task => { work.push(task); });
  const email = address();
  const password = fresh();
  assert.deepEqual(await auth.register(email, password), { ok: true });
  assert.ok(!(await auth.confirm(sent[0].code)).ok, "kept before delivery");
  sent[0].resolve();
  await work[0];
  assert.ok((await auth.confirm(sent[0].code)).ok);

  assert.deepEqual(await auth.requestRecovery(email), await auth.requestRecovery(address()));
  assert.equal(sent.length, 2);
  sent[1].reject(new Error("Inbox unavailable"));
  await work[1];
  assert.ok(!(await auth.reset(sent[1].code, fresh())).ok, "a failed delivery leaves no code");
});

test("expired entries are refused even when pruning never runs, and pruning is occasional", async t => {
  const { query } = await own(t);
  let time = 1_000;
  let pruning = false;
  let prunes = 0;
  const codes = [];
  const auth = createStoredAuth(() => time, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore(async (text, values) => {
      if (text.includes(".prune(")) {
        prunes++;
        if (!pruning) return { rows: [], rowCount: 0 };
      }
      return query(text, values);
    }), (_to, code) => { codes.push(code); });
  const email = address();
  const password = fresh();
  await auth.register(email, password);
  time += 1;
  await auth.register(address(), password);
  assert.equal(prunes, 1);

  time += limits.confirmationMs;
  assert.ok(!(await auth.confirm(codes[0])).ok);
  assert.ok(!(await auth.signIn(email, password)).ok);
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes.at(-1))).ok);

  await auth.requestRecovery(email);
  time += limits.recoveryMs;
  assert.ok(!(await auth.reset(codes.at(-1), fresh())).ok);

  const { session } = await auth.signIn(email, password);
  await auth.requestContactChange(session, password, address());
  time += limits.contactChangeMs;
  assert.ok(!(await auth.confirmContactChange(session, codes.at(-1))).ok);
  time += limits.sessionMs;
  assert.equal(await auth.resolve(session), null);

  for (let i = 0; i < limits.attempts; i++) await auth.signIn(email, fresh());
  assert.ok((await auth.signIn(email, password)).retryAfterMs);
  time += limits.windowMs;
  assert.ok((await auth.signIn(email, password)).ok);
  // And the real statements run cleanly.
  pruning = true;
  time += limits.windowMs;
  assert.ok((await auth.signIn(email, password)).ok);
});

test("a clock that steps back does not stop sign-in or lengthen anything", async t => {
  const { query } = await own(t);
  let time = 10_000_000;
  const { auth, codes, email, password } = await enrolled(query, () => time);
  const old = (await auth.signIn(email, password)).session;
  await auth.requestRecovery(email);
  time += limits.recoveryMs;
  assert.ok(!(await auth.reset(codes[1], fresh())).ok);
  time -= 5_000;
  // The expired code stays expired although the clock is now before its expiry.
  assert.ok(!(await auth.reset(codes[1], fresh())).ok);
  const session = (await auth.signIn(email, password)).session;
  assert.ok(session);
  assert.equal((await auth.resolve(session)).expiresAt, time + limits.sessionMs);
  assert.ok(await auth.resolve(old));
});
