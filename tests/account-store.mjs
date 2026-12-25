// Run with: node --test tests/account-store.mjs
// Needs @electric-sql/pglite 0.3.14, like the other embedded database suites.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth, hashPassword, limits } from "../lib/server/auth.ts";
import { createDatabase } from "../lib/server/db.ts";

const tables = "auth_private.accounts, auth_private.sessions, auth_private.budgets, auth_private.recoveries, "
  + "auth_private.openid_links";
const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

// Every migration, then the roles as the app-connection migration describes them. The
// app's login is only a member of sq_app, which holds sq_accounts.
async function migrated() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE sq_guest; CREATE ROLE sq_member; CREATE ROLE sq_publish;
    CREATE ROLE sq_shopper; CREATE ROLE sq_worker; CREATE ROLE sq_payments; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE sq_app NOLOGIN; CREATE ROLE outsider`);
  const migrations = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  await db.exec(`GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    CREATE ROLE app IN ROLE sq_app`);
  const copy = await db.dumpDataDir("none");
  await db.close();
  return copy;
}
const template = await migrated();

async function open(dir, loadDataDir = template) {
  const db = new PGlite({ dataDir: dir, loadDataDir: loadDataDir ?? undefined });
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
  assert.ok((await auth.confirm(codes[0], password)).ok);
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

  // Reopened from disk, not from the template.
  opened = await open(dir, null);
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
  const password = fresh();
  await auth.register(email, password);
  const confirmed = await Promise.all([auth.confirm(codes[0], password), auth.confirm(codes[0], password)]);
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

test("whoever registers an address first cannot keep a password on it", async t => {
  const { db, query } = await own(t);
  const codes = [];
  const auth = createStoredAuth(() => 1_000, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore(query));
  const email = address();
  const [stranger, owner] = [fresh(), fresh()];
  await auth.register(email, stranger);
  await auth.register(email, owner);
  await auth.register(email, stranger);
  assert.equal(codes.length, 3, "every registration sends its own code");

  // The owner of the mailbox takes a code of the stranger for their own.
  for (const code of [codes[0], codes[2]]) assert.deepEqual(await auth.confirm(code, owner), { ok: false });
  // The stranger knows the password but has no code.
  assert.deepEqual(await auth.confirm(fresh(), stranger), { ok: false });
  for (const password of [stranger, owner]) assert.deepEqual(await auth.signIn(email, password), { ok: false });

  assert.deepEqual(await auth.confirm(codes[1], owner), { ok: true });
  assert.ok((await auth.signIn(email, owner)).ok);
  assert.deepEqual(await auth.confirm(codes[0], stranger), { ok: false }, "the address has its account");
  assert.deepEqual(await auth.signIn(email, stranger), { ok: false });
  await asOwner(db, async () =>
    assert.equal((await db.query("SELECT * FROM souqak.identities")).rows.length, 1));
});

test("strangers can neither use up a recovery nor take the owner's code away", async t => {
  const { query } = await own(t);
  let time = 1_000;
  const { auth, codes, email } = await enrolled(query, () => time);
  const ask = from => auth.requestRecovery(email, from);
  assert.deepEqual(await ask("192.0.2.1"), { ok: true });
  for (let i = 0; i < limits.attempts; i++) assert.deepEqual(await ask("192.0.2.66"), { ok: true });
  assert.deepEqual(await ask("192.0.2.66"), { ok: false, retryAfterMs: limits.windowMs });
  assert.deepEqual(await ask("192.0.2.1"), { ok: true }, "the owner may still ask");
  // One code of the registration, then a few for one quarter of an hour. Every one of them works.
  assert.equal(codes.length, 1 + limits.recoveryMails);
  time += limits.recoveryMs - 1;
  assert.ok((await auth.reset(codes[1], fresh())).ok, "the owner's own code, sent first");
  for (const code of codes.slice(1)) assert.ok(!(await auth.reset(code, fresh())).ok, "all have ended");
  time += 1;
  await ask("192.0.2.1");
  assert.equal(codes.length, 2 + limits.recoveryMails);
  assert.ok((await auth.reset(codes.at(-1), fresh())).ok);
});

test("a day of strangers' requests leaves the owner a working link and a readable mailbox", async t => {
  const { query } = await own(t);
  let time = 1_000;
  const { auth, codes, email } = await enrolled(query, () => time);
  // Sixty networks in one minute, more than the old limit for all callers together.
  for (let n = 1; n <= 60; n++) assert.deepEqual(await auth.requestRecovery(email, "198.51.100." + n), { ok: true });
  assert.deepEqual(await auth.requestRecovery(email, "192.0.2.1"), { ok: true }, "the owner may ask");
  // Every ten minutes one of them asks again. At each moment some link in the mailbox works.
  const step = 600_000;
  const { recovering } = createPostgresAccountStore(query);
  for (const end = time + limits.recoveryDayMs; time < end; time += step) {
    await auth.requestRecovery(email, "198.51.100." + (1 + time % 60));
    // The newest one is good for the longest time.
    assert.ok(await recovering(createHash("sha256").update(codes.at(-1)).digest("hex"), time), "no working link at " + time);
  }
  assert.ok(codes.length - 1 <= 20, `${codes.length - 1} mails in a day`);
  await auth.requestRecovery(email, "192.0.2.1");
  assert.ok((await auth.reset(codes.at(-1), fresh(), "192.0.2.1")).ok, "also when the next day begins");
});

test("a new password opens this browser for the owner while strangers use up the tries", async t => {
  const { query } = await own(t);
  const { auth, codes, email, password } = await enrolled(query);
  const old = await auth.signIn(email, password, "192.0.2.1");
  const flood = async () => {
    for (let n = 0; n < limits.accountAttempts; n++)
      await auth.signIn(email, "x", "198.51.100." + (1 + Math.floor(n / limits.attempts)));
  };
  await flood();
  assert.ok((await auth.signIn(email, password, "192.0.2.2")).retryAfterMs, "a new browser is kept out");
  await auth.requestRecovery(email, "192.0.2.2");

  // Holding the link gives nothing until the password was changed.
  const next = fresh();
  for (const refused of [await auth.reset(codes[1], "short", "192.0.2.2"), await auth.reset(fresh(), next, "192.0.2.2")])
    assert.deepEqual(refused, { ok: false });
  assert.ok(await auth.resolve(old.session));
  const changed = await auth.reset(codes[1], next, "192.0.2.2");
  assert.deepEqual(Object.keys(changed), ["ok", "device"]);
  const again = await auth.signIn(email, next, "192.0.2.2", changed.device);
  assert.ok(again.ok, "the owner is in although the tries are used up");
  assert.deepEqual(await auth.reset(codes[1], fresh(), "192.0.2.2"), { ok: false }, "used once, and no second mark");

  // Every session and every browser from before has ended.
  assert.equal(await auth.resolve(old.session), null);
  assert.ok((await auth.signIn(email, next, "192.0.2.1", old.device)).retryAfterMs, "the old mark is worth nothing");
});

test("the mark of a new password holds for its own account only", async t => {
  const { query } = await own(t);
  const { auth, codes, email } = await enrolled(query);
  const other = address(), secret = fresh();
  await auth.register(other, secret);
  await auth.confirm(codes.at(-1), secret);
  await auth.requestRecovery(email);
  const { device } = await auth.reset(codes.at(-1), fresh());
  for (let n = 0; n < limits.accountAttempts; n++)
    await auth.signIn(other, "x", "198.51.100." + (1 + Math.floor(n / limits.attempts)));
  assert.ok((await auth.signIn(other, secret, "192.0.2.2", device)).retryAfterMs);
});

test("the step that uses a code checks its time once more", async t => {
  // The password is checked in between, so a code can expire after it was found.
  const { query } = await own(t);
  const store = createPostgresAccountStore(query);
  const { auth, codes, email } = await enrolled(query);
  const digest = code => createHash("sha256").update(code).digest("hex");
  const credentials = await hashPassword(fresh());
  await auth.register(address(), fresh());
  const waiting = digest(codes[1]);
  assert.equal(await store.confirm(waiting, 1_000 + limits.confirmationMs), false);
  assert.equal(await store.confirm(waiting, 999 + limits.confirmationMs), true);
  await auth.requestRecovery(email);
  const recovery = digest(codes[2]);
  assert.equal(await store.reset(recovery, 1_000 + limits.recoveryMs, credentials), false);
  assert.equal(await store.reset(recovery, 999 + limits.recoveryMs, credentials), true);
});

test("tidying up takes a limited number of rows, and its trouble costs nobody an answer", async t => {
  const { db, query } = await own(t);
  let time = 1_000;
  let broken = false;
  const { auth, email, password } = await enrolled(async (text, values) => {
    if (broken && text.includes(".prune(")) throw Error("canceling statement due to statement timeout");
    return query(text, values);
  }, () => time);
  const log = t.mock.method(console, "error", () => {});
  broken = true;
  time += limits.windowMs;
  assert.ok((await auth.signIn(email, password)).ok);
  assert.equal(log.mock.callCount(), 1);

  const left = () => asOwner(db, async () =>
    Number((await db.query("SELECT count(*) AS n FROM auth_private.budgets WHERE key LIKE 'old:%'")).rows[0].n));
  await asOwner(db, () => db.query("INSERT INTO auth_private.budgets SELECT 'old:' || n, 1, 1 FROM generate_series(1, 5001) n"));
  const store = createPostgresAccountStore(query);
  // The rows with the earliest end go first.
  await store.prune(1);
  assert.equal(await left(), 1);
  await store.prune(1);
  assert.equal(await left(), 0);
});

test("two recovery codes at the same moment change the password once", async t => {
  const { query } = await own(t);
  const { auth, codes, email } = await enrolled(query);
  await auth.requestRecovery(email);
  await auth.requestRecovery(email);
  const reset = await Promise.all(codes.slice(1).map(code => auth.reset(code, fresh())));
  assert.deepEqual(reset.map(r => r.ok).sort(), [false, true]);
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
  assert.ok((await auth.confirm(codes[0], password)).ok);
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
  assert.ok(!(await auth.confirm(sent[0].code, password)).ok, "kept before delivery");
  sent[0].resolve();
  await work[0];
  assert.ok((await auth.confirm(sent[0].code, password)).ok);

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
  assert.ok(!(await auth.confirm(codes[0], password)).ok);
  assert.ok(!(await auth.signIn(email, password)).ok);
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes.at(-1), password)).ok);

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

test("the whole path through the app's connection, as an sq_app login", async t => {
  const { db } = await own(t);
  // The one PGlite connection stands in for a pool. DISCARD ALL drops the login, so restore it.
  const database = createDatabase({
    on() {},
    async end() {},
    async connect() {
      return {
        async query({ text, values }) {
          const result = await db.query(text, values);
          if (text === "DISCARD ALL") await db.exec("SET SESSION AUTHORIZATION app");
          return { rows: result.rows, rowCount: result.affectedRows ?? null, command: text.split(" ")[0] };
        },
        release() {},
        on() {},
        removeListener() {},
      };
    },
  });
  const codes = [];
  const auth = createStoredAuth(Date.now, (_to, _purpose, code) => { codes.push(code); },
    createPostgresAccountStore((text, values) => database.query(null, text, values)));
  const email = address();
  const password = fresh();
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes[0], password)).ok);
  const { session } = await auth.signIn(email, password);
  const { accountId } = await auth.resolve(session);

  // souqak.shopper_id() is request_user() behind a grant the app login holds.
  const who = async person =>
    (await database.query(person, "SELECT souqak.shopper_id() AS id")).rows[0].id;
  assert.equal(await who({ personId: accountId }), accountId);
  assert.equal(await who({ personId: "someone-else" }), null);
  assert.equal(await who(null), null);
  for (const table of tables.split(", ")) {
    await assert.rejects(database.query({ personId: accountId }, "SELECT * FROM " + table), { code: "42501" });
  }
});
