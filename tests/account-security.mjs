// Run with: node --test tests/account-security.mjs
// Password change, two-step sign-in, sessions and their history on embedded PostgreSQL.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createDatabase } from "../lib/server/db.ts";

const minute = 60_000;
const hex = () => randomBytes(32).toString("hex");

let db;
let database;

// Every migration, then the roles as the app connection migration describes them. The app's
// login is only a member of sq_app, so every call below has exactly the rights of the website.
before(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE sq_guest; CREATE ROLE sq_member; CREATE ROLE sq_publish;
    CREATE ROLE sq_shopper; CREATE ROLE sq_accounts NOLOGIN; CREATE ROLE outsider`);
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of (await readdir(folder)).filter(name => name.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, folder), "utf8"));
  await db.exec(`CREATE ROLE sq_app NOLOGIN;
    GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
    CREATE ROLE app IN ROLE sq_app;
    -- Stands in for the SQL of the pieces with phone and payout.
    CREATE SCHEMA other_piece; GRANT USAGE ON SCHEMA other_piece TO sq_shopper;
    CREATE FUNCTION other_piece.may_change(step text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp AS 'SELECT souqak.password_confirmed(step)';
    SET SESSION AUTHORIZATION app`);
  database = createDatabase(onePlace(db));
});
after(() => db.close());

// PGlite has one connection. A second caller waits until the first has given it back.
function onePlace(source) {
  let free = Promise.resolve();
  return {
    on() {},
    async end() {},
    async connect() {
      const before = free;
      let release;
      free = new Promise(resolve => { release = resolve; });
      await before;
      return {
        async query({ text, values }) {
          const result = await source.query(text, values);
          // DISCARD ALL drops the login as well, so take it again.
          if (text === "DISCARD ALL") await source.exec("SET SESSION AUTHORIZATION app");
          return { rows: result.rows, rowCount: result.affectedRows ?? null, command: text.split(" ")[0] };
        },
        release,
        on() {},
        removeListener() {},
      };
    },
  };
}

async function asOwner(sql, values) {
  await db.exec("SET SESSION AUTHORIZATION postgres");
  try {
    return (await db.query(sql, values)).rows;
  } finally {
    await db.exec("SET SESSION AUTHORIZATION app");
  }
}

const statement = (name, params) =>
  [`SELECT * FROM auth_private.${name}(${params.map((_, i) => "$" + (i + 1)).join(",")})`, params];
const named = id => id ? { personId: id } : null;

/** One function of the migration in its own transaction, for this person or for nobody. */
async function call(id, name, ...params) {
  return (await database.query(named(id), ...statement(name, params))).rows;
}
/** The single value of such a function. */
async function answer(id, name, ...params) {
  return (await call(id, name, ...params))[0]?.[name];
}
async function onDevice(device, id, name, ...params) {
  return database.transaction(named(id), async query => {
    await query("SELECT set_config('souqak.device', $1, true)", [device]);
    return (await query(...statement(name, params))).rows;
  });
}

const password = () => [randomBytes(16), randomBytes(64), 32768, 8, 1];
const sealed = () => randomBytes(48);

/** A confirmed account, as registering and confirming leave it. */
async function person() {
  const [id, email, code, time] = [randomUUID(), hex(), hex(), Date.now()];
  await call(null, "claim", email, id, ...password(), code, time + 60 * minute, time);
  assert.equal(await answer(null, "confirm", code, time), true);
  return { id, email };
}
async function signIn({ id }, { device = "", version = 0, expires = Date.now() + 480 * minute } = {}) {
  const key = hex();
  const [row] = await onDevice(device, null, "create_session", key, id, version, expires);
  assert.equal(row.create_session, true);
  return key;
}
const isOpen = async key => (await call(null, "session", key)).length === 1;
const page = (id, key, time = Date.now()) => answer(id, "security_page", key, time);
const events = async id => (await asOwner(
  "SELECT event, detail, device FROM auth_private.history WHERE account_id = $1 ORDER BY id", [id]))
  .map(line => [line.event, line.detail, line.device].filter(value => value !== null).join(" "));

async function withTwoStep(owner, codes = [hex(), hex()]) {
  const key = await signIn(owner);
  const time = Date.now();
  assert.equal(await answer(owner.id, "begin_two_step", key, sealed(), time + 10 * minute, time), "ok");
  assert.equal(await answer(owner.id, "confirm_two_step", key, 100, codes, time), "ok");
  return { key, codes };
}

test("a password change keeps this session under a new key and ends all others", async () => {
  const owner = await person();
  const [here, there] = [await signIn(owner, { device: "chrome/windows" }), await signIn(owner)];
  const time = Date.now();
  await call(null, "set_recovery", owner.id, 0, hex(), time + minute);
  await call(null, "set_change", owner.id, 0, there, hex(), hex(), time + minute, time);
  await call(null, "throttle", "wrong:signIn:" + owner.email, 10, 15 * minute, time);
  await call(null, "throttle", "wrong:password:" + owner.id, 10, 15 * minute, time);
  await call(null, "throttle", "wrong:code:" + owner.id, 5, 15 * minute, time);
  await answer(owner.id, "begin_two_step", there, sealed(), time + 10 * minute, time);

  const next = hex();
  const changed = password();
  assert.equal(await answer(owner.id, "change_password", here, next, ...changed, time), "ok");
  assert.deepEqual([await isOpen(here), await isOpen(there), await isOpen(next)], [false, false, true]);
  const [account] = await asOwner("SELECT * FROM auth_private.accounts WHERE id = $1", [owner.id]);
  assert.deepEqual(Buffer.from(account.hash), changed[1]);
  assert.deepEqual([account.version, account.recovery_digest, account.change_digest], [1, null, null]);
  assert.deepEqual(await events(owner.id), ["signed_in chrome/windows", "signed_in", "password_changed"]);
  // Tries against the old password are forgotten, tries against the codes are not.
  assert.deepEqual((await asOwner("SELECT key FROM auth_private.budgets WHERE key LIKE '%' || $1 OR key LIKE '%' || $2",
    [owner.id, owner.email])).map(row => row.key), ["wrong:code:" + owner.id]);
  assert.deepEqual(await asOwner("SELECT * FROM auth_private.two_step WHERE account_id = $1", [owner.id]), []);

  // The second click of a double click arrives with the old cookie and changes nothing.
  assert.equal(await answer(owner.id, "change_password", here, hex(), ...password(), time), "signed_out");
  const { passwordChangedAt, sessions } = await page(owner.id, next);
  assert.ok(Math.abs(Date.parse(passwordChangedAt) - Date.now()) < minute, passwordChangedAt);
  assert.deepEqual(sessions.map(item => [item.device, item.current]), [["chrome/windows", true]]);
});

test("a recovery and a change of address leave their own lines", async () => {
  const owner = await person();
  const time = Date.now();
  const [recovery, code] = [hex(), hex()];
  await call(null, "set_recovery", owner.id, 0, recovery, time + minute);
  assert.equal(await answer(null, "reset", recovery, time, ...password()), true);
  const key = await signIn(owner, { version: 1 });
  await call(null, "set_change", owner.id, 0, key, hex(), code, time + minute, time);
  assert.equal(await answer(null, "apply_change", key, code, time), true);
  assert.deepEqual(await events(owner.id), ["password_reset", "signed_in", "email_changed"]);
});

test("with two-step on, the right password alone opens nothing", async () => {
  const owner = await person();
  const { key, codes } = await withTwoStep(owner);
  const time = Date.now();
  const expires = time + 480 * minute;
  const waiting = time + 470 * minute;
  const held = await signIn(owner, { device: "firefox/linux", expires });
  assert.equal(await isOpen(held), false);
  assert.deepEqual(await call(null, "open_session", held), []);
  assert.deepEqual(await call(null, "owner", held, time), []);
  assert.equal(await page(owner.id, held), null);
  assert.equal(await answer(owner.id, "change_password", held, hex(), ...password(), time), "signed_out");
  assert.deepEqual(await call(owner.id, "end_sessions", held, "all", null, time),
    [{ outcome: "signed_out", ended: 0, own: false }]);

  // The step of confirm_two_step was 100, so only a later one counts, and only once.
  const finish = (step, recovery = null, after = waiting, next = hex()) =>
    answer(null, "finish_sign_in", held, next, step, recovery, after, expires);
  assert.equal((await call(null, "held_two_step", held, waiting)).length, 1);
  assert.equal(await finish(100), "wrong");
  assert.equal(await finish(null), "wrong");
  assert.equal(await finish(null, hex()), "wrong");
  assert.equal(await finish(101, null, expires), "signed_out", "the held session has waited too long");
  assert.equal(await isOpen(held), false);
  const opened = hex();
  assert.equal((await onDevice("firefox/linux", null, "finish_sign_in", held, opened, 101, null, waiting, expires))[0]
    .finish_sign_in, "ok");
  assert.deepEqual([await isOpen(held), await isOpen(opened)], [false, true]);
  assert.equal(await finish(102), "signed_out", "a second click finds no held session");

  const again = await signIn(owner);
  assert.equal(await answer(null, "finish_sign_in", again, hex(), 101, null, waiting, expires), "wrong");
  assert.equal(await answer(null, "finish_sign_in", again, hex(), null, codes[0], waiting, expires), "ok");
  const third = await signIn(owner);
  assert.equal(await answer(null, "finish_sign_in", third, hex(), null, codes[0], waiting, expires), "wrong",
    "a recovery code works once");
  assert.deepEqual(await events(owner.id), ["signed_in", "two_step_on", "signed_in firefox/linux",
    "recovery_code_used 1", "signed_in"]);
  const { twoStep, sessions } = await page(owner.id, key);
  assert.deepEqual([twoStep.on, twoStep.recoveryCodesLeft, sessions.length], [true, 1, 3]);
});

test("a session that waits for its code ends with the password", async () => {
  const owner = await person();
  const { key } = await withTwoStep(owner);
  const time = Date.now();
  const held = await signIn(owner);
  const next = hex();
  assert.equal(await answer(owner.id, "change_password", key, next, ...password(), time), "ok");
  assert.deepEqual(await call(null, "held_two_step", held, time), []);
  assert.equal((await page(owner.id, next)).twoStep.on, true, "two-step stays on");
});

test("two-step is set up in time, once, and ends only with a code", async () => {
  const owner = await person();
  const key = await signIn(owner);
  const time = Date.now();
  const state = async (at = time) => (await call(owner.id, "own_two_step", key, at))[0].state;
  const [first, second] = [sealed(), sealed()];
  assert.equal(await state(), "off");
  assert.equal(await answer(owner.id, "confirm_two_step", key, 100, [hex()], time), "off");
  assert.equal(await answer(owner.id, "end_two_step", key, 100, null, time), "off");
  assert.equal(await answer(owner.id, "begin_two_step", key, first, time + 10 * minute, time), "ok");
  assert.equal(await answer(owner.id, "begin_two_step", key, second, time + 10 * minute, time), "ok");
  const [setup] = await call(owner.id, "own_two_step", key, time);
  assert.deepEqual([setup.state, Buffer.from(setup.secret)], ["setup", second]);
  assert.equal(await state(time + 10 * minute), "off");
  assert.equal(await answer(owner.id, "confirm_two_step", key, 100, [hex()], time + 10 * minute), "off");
  assert.ok(await isOpen(await signIn(owner)), "a setup that is not confirmed holds nobody");

  const codes = [hex(), hex()];
  assert.equal(await answer(owner.id, "confirm_two_step", key, 100, codes, time), "ok");
  assert.equal(await answer(owner.id, "confirm_two_step", key, 101, [hex()], time), "on");
  assert.equal(await answer(owner.id, "begin_two_step", key, first, time + 10 * minute, time), "on");
  assert.equal(await state(), "on");
  const renewed = [hex(), hex(), hex()];
  assert.equal(await answer(owner.id, "renew_recovery_codes", key, 100, null, renewed, time), "wrong");
  assert.equal(await answer(owner.id, "renew_recovery_codes", key, 101, null, renewed, time), "ok");
  assert.equal(await answer(owner.id, "end_two_step", key, null, codes[0], time), "wrong", "an old recovery code");
  assert.equal(await answer(owner.id, "end_two_step", key, 101, null, time), "wrong");
  assert.equal((await page(owner.id, key)).twoStep.recoveryCodesLeft, 3);
  assert.equal(await answer(owner.id, "end_two_step", key, null, renewed[2], time), "ok");
  assert.deepEqual((await page(owner.id, key)).twoStep, { on: false, since: null, recoveryCodesLeft: 0 });
  assert.ok(await isOpen(await signIn(owner)));
  assert.deepEqual((await events(owner.id)).filter(event => event !== "signed_in"),
    ["two_step_on", "recovery_codes_renewed", "recovery_code_used 2", "two_step_off"]);
});

test("the database takes no unsealed secret and no readable recovery code", async () => {
  const owner = await person();
  const key = await signIn(owner);
  const time = Date.now();
  await assert.rejects(call(owner.id, "begin_two_step", key, randomBytes(20), time + minute, time), { code: "23514" });
  await answer(owner.id, "begin_two_step", key, sealed(), time + minute, time);
  for (const codes of [["ABCDEFGHJK"], [hex(), null], Array.from({ length: 11 }, hex)])
    await assert.rejects(call(owner.id, "confirm_two_step", key, 1, codes, time), { code: "23514" });
});

test("a person sees and ends only their own sessions", async () => {
  const [owner, stranger] = [await person(), await person()];
  const keys = [];
  for (const device of ["chrome/windows", "safari/ios", "firefox/linux"]) keys.push(await signIn(owner, { device }));
  const other = await signIn(stranger, { device: "edge/windows" });
  const time = Date.now();
  await call(null, "set_change", owner.id, 0, keys[1], hex(), hex(), time + minute, time);

  const { sessions } = await page(owner.id, keys[0]);
  assert.equal(sessions.length, 3);
  assert.deepEqual([sessions[0].device, sessions[0].current], ["chrome/windows", true]);
  assert.deepEqual(Object.keys(sessions[0]).sort(), ["current", "device", "id", "startedAt", "usedAt"]);
  assert.ok(!JSON.stringify(sessions).includes(keys[1]), "the list never holds a key");
  const [{ id: foreign }] = (await page(stranger.id, other)).sessions;
  const target = sessions.find(item => item.device === "safari/ios").id;

  const end = async (which, id = null, key = keys[0]) => (await call(owner.id, "end_sessions", key, which, id, time))[0];
  assert.deepEqual(await end("one", foreign), { outcome: "ok", ended: 0, own: false });
  assert.deepEqual(await end("one", randomUUID()), { outcome: "ok", ended: 0, own: false });
  assert.deepEqual(await end("everything"), { outcome: "ok", ended: 0, own: false });
  assert.equal(await isOpen(other), true);
  assert.deepEqual(await end("one", target), { outcome: "ok", ended: 1, own: false });
  assert.deepEqual(await end("one", target), { outcome: "ok", ended: 0, own: false }, "a second click");
  assert.deepEqual([await isOpen(keys[0]), await isOpen(keys[1]), await isOpen(keys[2])], [true, false, true]);
  assert.deepEqual(await asOwner("SELECT change_digest FROM auth_private.accounts WHERE id = $1", [owner.id]),
    [{ change_digest: null }]);
  assert.deepEqual(await end("others"), { outcome: "ok", ended: 1, own: false });
  assert.deepEqual([await isOpen(keys[0]), await isOpen(keys[2]), await isOpen(other)], [true, false, true]);
  await signIn(owner);
  assert.deepEqual(await end("all"), { outcome: "ok", ended: 2, own: true });
  assert.deepEqual([await isOpen(keys[0]), await isOpen(other)], [false, true]);
  assert.deepEqual((await events(owner.id)).filter(event => event.startsWith("sessions")),
    ["sessions_ended one", "sessions_ended others", "sessions_ended all"]);
});

test("the last use is noted at most every five minutes", async () => {
  const owner = await person();
  const key = await signIn(owner);
  const used = async () => (await asOwner("SELECT used_at FROM auth_private.sessions WHERE key = $1", [key]))[0].used_at;
  const before = await used();
  assert.deepEqual(await call(null, "open_session", key), await call(null, "session", key));
  assert.deepEqual(await used(), before);
  await asOwner("UPDATE auth_private.sessions SET used_at = now() - interval '6 minutes' WHERE key = $1", [key]);
  assert.equal((await call(null, "open_session", key))[0].account_id, owner.id);
  assert.ok(await used() >= before);
});

// Every function that needs a signed-in person, with otherwise good input.
const steps = key => {
  const time = Date.now();
  return [
    ["security_page", key, time],
    ["change_password", key, hex(), ...password(), time],
    ["begin_two_step", key, sealed(), time + minute, time],
    ["own_two_step", key, time],
    ["confirm_two_step", key, 200, [hex()], time],
    ["end_two_step", key, 200, null, time],
    ["renew_recovery_codes", key, 200, null, [hex()], time],
    ["end_sessions", key, "all", null, time],
    ["confirm_step", key, "payout", time],
  ];
};
const everything = () => asOwner(`SELECT
  (SELECT jsonb_agg(a ORDER BY a.id) FROM auth_private.accounts a) AS accounts,
  (SELECT jsonb_agg(s ORDER BY s.key) FROM auth_private.sessions s) AS sessions,
  (SELECT jsonb_agg(t ORDER BY t.account_id) FROM auth_private.two_step t) AS two_step,
  (SELECT jsonb_agg(h ORDER BY h.id) FROM auth_private.history h) AS history`);

test("nobody uses another person's session, an ended one or none", async () => {
  const [owner, stranger] = [await person(), await person()];
  const { key } = await withTwoStep(owner);
  const own = await signIn(stranger);
  const ended = await signIn(owner, { expires: Date.now() - 1 }).then(() => hex());
  const before = await everything();
  const cases = [
    ["another person", stranger.id, key], ["nobody named", null, key], ["an unknown session", owner.id, hex()],
    ["a session with no row", owner.id, ended], ["the other way round", owner.id, own], ["no session", owner.id, null],
  ];
  for (const [title, id, session] of cases) {
    for (const [name, ...params] of steps(session)) {
      const [row] = await call(id, name, ...params);
      const outcome = row.outcome ?? row.state ?? row[name];
      assert.equal(outcome, name === "security_page" ? null : "signed_out", `${name} for ${title}`);
    }
  }
  assert.deepEqual(await everything(), before);
});

test("an expired session is refused", async () => {
  const owner = await person();
  const key = await signIn(owner, { expires: Date.now() - 1 });
  for (const [name, ...params] of steps(key)) {
    const [row] = await call(owner.id, name, ...params);
    assert.ok([null, "signed_out"].includes(row.outcome ?? row.state ?? row[name]), name);
  }
});

test("each step needs its permission in the database", async () => {
  const owner = await person();
  const { key } = await withTwoStep(owner);
  const names = "name IN ('shopper.security.read','shopper.password.change','shopper.password.confirm',"
    + "'shopper.two-step.change','shopper.session.end')";
  const kept = await asOwner(`DELETE FROM souqak.permissions WHERE ${names} RETURNING name, kind`);
  assert.equal(kept.length, 5);
  try {
    const before = await everything();
    for (const [name, ...params] of steps(key))
      await assert.rejects(call(owner.id, name, ...params), { code: "42501" }, name);
    assert.deepEqual(await everything(), before);
  } finally {
    for (const { name, kind } of kept) await asOwner("INSERT INTO souqak.permissions VALUES ($1, $2)", [name, kind]);
  }
  assert.ok(await page(owner.id, key));
});

test("the app's login reads no table and runs no helper", async () => {
  const owner = await person();
  const key = await signIn(owner);
  const refused = { code: "42501" };
  for (const table of ["history", "two_step", "sessions", "accounts", "budgets"]) {
    for (const sql of [`SELECT * FROM auth_private.${table}`, `DELETE FROM auth_private.${table}`])
      await assert.rejects(database.query(named(owner.id), sql), refused, sql);
  }
  await assert.rejects(call(owner.id, "caller", key, "shopper.security.read", 0, false), refused);
  await assert.rejects(call(owner.id, "use_code", owner.id, 1, null), refused);
  await assert.rejects(database.query(named(owner.id), "SELECT souqak.password_confirmed('payout')"), refused);
  await db.exec("SET SESSION AUTHORIZATION outsider");
  try {
    await assert.rejects(db.query("SELECT auth_private.security_page($1, 0)", [key]), refused);
  } finally {
    await db.exec("SET SESSION AUTHORIZATION app");
  }
});

test("a confirmed password counts for one step, one person and one transaction", async () => {
  const [owner, stranger] = [await person(), await person()];
  const key = await signIn(owner);
  const may = async (query, step) =>
    (await query("SELECT other_piece.may_change($1) AS yes", [step])).rows[0].yes;
  await database.transaction(named(owner.id), async query => {
    assert.equal(await may(query, "payout"), false);
    assert.equal((await query(...statement("confirm_step", [key, "payout", Date.now()]))).rows[0].confirm_step, "ok");
    assert.equal(await may(query, "payout"), true);
    assert.equal(await may(query, "phone"), false);
    await query("SELECT set_config('souqak.person_id', $1, true)", [stranger.id]);
    assert.equal(await may(query, "payout"), false);
  });
  await database.transaction(named(owner.id), async query => assert.equal(await may(query, "payout"), false));
  // A restored copy may give the number of an old transaction again.
  await database.transaction(named(owner.id), async query => {
    await query("SELECT pg_current_xact_id()");
    assert.equal(await may(query, "payout"), false);
  });
  await assert.rejects(call(owner.id, "confirm_step", key, null, Date.now()), { code: "22023" });
  assert.deepEqual(await events(owner.id), ["signed_in", "password_confirmed payout"]);
});

test("the lines of one transaction are handed to the notices, and a failure leaves nothing", async () => {
  const owner = await person();
  const key = await signIn(owner);
  const [next, time] = [hex(), Date.now()];
  const before = await everything();
  await assert.rejects(database.transaction(named(owner.id), async query => {
    await query(...statement("change_password", [key, next, ...password(), time]));
    const { rows } = await query(...statement("written_now", []));
    assert.deepEqual(rows.map(row => [row.account_id, row.event, row.new_device]), [[owner.id, "password_changed", false]]);
    throw Error("The notice failed");
  }), /The notice failed/);
  assert.deepEqual(await everything(), before);
  assert.deepEqual(await call(null, "written_now"), []);
});

test("only a sign-in from a browser and system not seen before is new", async () => {
  const owner = await person();
  const fresh = device => database.transaction(null, async query => {
    await query("SELECT set_config('souqak.device', $1, true)", [device]);
    await query(...statement("create_session", [hex(), owner.id, 0, Date.now() + minute]));
    return (await query(...statement("written_now", []))).rows.map(row => row.new_device);
  });
  assert.deepEqual(await fresh("chrome/windows"), [false], "the first sign-in ever");
  assert.deepEqual(await fresh("chrome/windows"), [false]);
  assert.deepEqual(await fresh("safari/ios"), [true]);
  assert.deepEqual(await fresh(""), [true]);
  assert.deepEqual(await fresh(""), [false]);
  await assert.rejects(fresh("Mozilla/5.0 (a whole browser text)"), { code: "23514" });
});

test("blocked tries leave one line for each window, and only for a real account", async () => {
  const owner = await person();
  const window = 15 * minute;
  const tryOnce = (kind, who, time) => answer(null, "throttle", `wrong:${kind}:${who}`, 3, window, time);
  const spent = (kind, who) => call(null, "tries_spent", kind, who, 3);
  const time = Date.now();
  for (const [kind, who] of [["signIn", owner.email], ["code", owner.id], ["signIn", hex()]]) {
    for (let i = 0; i < 3; i++) {
      assert.equal(await tryOnce(kind, who, time), null);
      await spent(kind, who);
    }
    assert.equal(await tryOnce(kind, who, time), window);
    await spent(kind, who);
  }
  assert.deepEqual(await events(owner.id), ["tries_blocked signIn", "tries_blocked code"]);
  for (let i = 0; i < 3; i++) await tryOnce("code", owner.id, time + window);
  await spent("code", owner.id);
  assert.deepEqual((await events(owner.id)).length, 3);

  // A right answer gives its own try back and no more than that.
  const key = "wrong:code:" + randomUUID();
  for (let i = 0; i < 3; i++) await call(null, "throttle", key, 3, window, time);
  await call(null, "give_back", [key]);
  assert.equal(await answer(null, "throttle", key, 3, window, time), null);
  assert.equal(await answer(null, "throttle", key, 3, window, time), window);
  for (let i = 0; i < 9; i++) await call(null, "give_back", [key]);
  for (let i = 0; i < 3; i++) assert.equal(await answer(null, "throttle", key, 3, window, time), null);
  assert.equal(await answer(null, "throttle", key, 3, window, time), window, "the count never goes below zero");
});
