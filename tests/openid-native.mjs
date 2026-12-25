// Signing in with a company while something else happens to the same account, state or address. The embedded database
// has one connection and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/openid-native.mjs
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createPostgresOpenIdStore } from "../lib/server/openid.ts";
import { startServer } from "./fixtures/native-server.mjs";

const key = () => randomBytes(32).toString("hex");
const time = Date.now(), later = time + 600_000;
const password = () => ({ salt: randomBytes(16), hash: randomBytes(64), n: 32768, r: 8, p: 1 });

test("a company's answer and something else at the same moment", { timeout: 120_000 }, async t => {
  const { db, admin } = await startServer(t);
  const stores = query => ({ company: createPostgresOpenIdStore(query), account: createPostgresAccountStore(query) });
  const plain = stores((sql, values) => db.query(null, sql, values));

  const answer = more => ({ company: "google", subject: key(), emailKey: key(), open: true, next: "/", device: "chrome/windows", time,
    id: randomUUID(), salt: randomBytes(16), hash: randomBytes(64), session: key(), sessionEnds: later, ticket: key(), ticketEnds: later, ...more });
  const links = async subject => (await admin("SELECT account_id FROM auth_private.openid_links WHERE subject = $1", [subject])).map(row => row.account_id);
  const opened = async session => (await plain.account.session(session))?.accountId;

  /** A person of the company with an account, and a code from the mailbox that sets a new password. */
  async function known() {
    const first = answer(), code = key();
    assert.deepEqual(await plain.company.signIn(first), { outcome: "done", accountId: first.id });
    await plain.account.setRecovery(first.id, 0, { digest: code, expiresAt: later });
    return { ...first, reset: store => store.account.reset(code, time, password()) };
  }

  /** The account of this person is about to move to another address: its own session has asked, and the code is known. */
  async function moving({ id }, target = key()) {
    const session = key(), code = key();
    assert.equal(await plain.account.createSession(session, id, 0, later), true);
    await plain.account.setChange(id, 0, { sessionKey: session, target, digest: code, expiresAt: later }, time);
    return { target, move: store => store.account.applyChange(session, code, time) };
  }

  /** The first one does its work and is not saved yet. The others must wait, one after the other. Then the first is saved. */
  async function race(first, ...others) {
    let save, begun;
    const saved = new Promise(done => { save = done; }), ready = new Promise(done => { begun = done; });
    const held = db.transaction(null, async query => {
      const value = await first(stores(query));
      begun();
      await saved;
      return value;
    });
    await Promise.race([ready, held]);
    const waiting = [];
    let blocked = 0;
    for (const other of others) {
      waiting.push(other(plain));
      for (let n = 0; n < 150 && blocked < waiting.length; n++) {
        blocked = (await admin("SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'souqak_app' AND wait_event_type = 'Lock'"))[0].n;
        if (blocked < waiting.length) await delay(20);
      }
    }
    save();
    const all = await Promise.all([held, ...waiting]);
    assert.equal(blocked, others.length, "somebody did not wait, so this shows nothing");
    return all;
  }

  await t.test("a new password from the mailbox stops a company sign-in that raced it", async () => {
    const person = await known(), again = answer({ subject: person.subject, emailKey: person.emailKey });
    const [reset, found] = await race(person.reset, store => store.company.signIn(again));
    assert.equal(reset, true);
    assert.deepEqual(found, { outcome: "join" }, "the older way in is over, so the new password is asked");
    assert.deepEqual([await opened(again.session), await links(person.subject)], [undefined, []]);
  });

  await t.test("and one that came first is ended by it", async () => {
    const person = await known(), again = answer({ subject: person.subject });
    const [found, reset] = await race(store => store.company.signIn(again), person.reset);
    assert.deepEqual([found.outcome, reset], ["done", true]);
    assert.deepEqual([await opened(again.session), await links(person.subject)], [undefined, []]);
  });

  await t.test("a new password from the mailbox stops joining with the old one", async () => {
    // The password was right a moment ago, and its session is open. The company is joined only afterwards.
    const person = await known(), asked = answer({ company: "apple", emailKey: person.emailKey }), session = key();
    assert.deepEqual(await plain.company.signIn(asked), { outcome: "join" });
    assert.equal(await plain.account.createSession(session, person.id, 0, later), true);
    const [reset, joined] = await race(person.reset, store => store.company.join(asked.ticket, session, later, time));
    assert.equal(reset, true);
    assert.equal(joined, "missing");
    assert.deepEqual([await opened(session), await links(asked.subject)], [undefined, []]);
  });

  await t.test("a new address stops a company sign-in that raced it", async () => {
    // The company says the old address or already the new one: a stranger's, or one whose password is asked.
    for (const [said, outcome] of [["emailKey", "closed"], ["target", "join"]]) {
      const person = await known(), { target, move } = await moving(person);
      const again = answer({ subject: person.subject, emailKey: { ...person, target }[said], open: false });
      assert.deepEqual(await race(move, store => store.company.signIn(again)), [true, { outcome }]);
      assert.deepEqual([await opened(again.session), await links(person.subject)], [undefined, []]);
    }
  });

  await t.test("and one that came first is ended by it", async () => {
    const person = await known(), again = answer({ subject: person.subject }), { move } = await moving(person);
    const [found, moved] = await race(store => store.company.signIn(again), move);
    assert.deepEqual([found.outcome, moved], ["done", true]);
    assert.deepEqual([await opened(again.session), await links(person.subject)], [undefined, []]);
  });

  await t.test("a new address stops joining with the password", async () => {
    const person = await known(), asked = answer({ company: "apple", emailKey: person.emailKey }), session = key();
    assert.deepEqual(await plain.company.signIn(asked), { outcome: "join" });
    assert.equal(await plain.account.createSession(session, person.id, 0, later), true);
    const { move } = await moving(person);
    assert.deepEqual(await race(move, store => store.company.join(asked.ticket, session, later, time)), [true, "missing"]);
    assert.deepEqual([await opened(session), await links(asked.subject)], [undefined, []]);
  });

  await t.test("a new password, a new address and a company sign-in at once never wait for each other in a circle", async () => {
    // Had the sign-in waited for the account first, it would then wait for the address, which the change holds while
    // it waits for the account.
    const person = await known(), { target, move } = await moving(person), again = answer({ subject: person.subject, emailKey: target });
    assert.deepEqual(await race(person.reset, store => store.company.signIn(again), move),
      [true, { outcome: "done", accountId: again.id }, false]);
  });

  await t.test("one person's first two sign-ins at once make one account", async () => {
    const one = answer(), two = answer({ subject: one.subject, emailKey: one.emailKey });
    const found = await race(store => store.company.signIn(one), store => store.company.signIn(two));
    assert.deepEqual(found, [{ outcome: "done", accountId: one.id }, { outcome: "done", accountId: one.id }]);
    assert.equal((await admin("SELECT count(*)::int AS n FROM auth_private.accounts WHERE email_key = $1", [one.emailKey]))[0].n, 1);
  });

  await t.test("Google and Apple bring the same new address at once: the second one asks for the first one's password", async () => {
    const google = answer(), apple = answer({ company: "apple", emailKey: google.emailKey });
    const [first, second] = await race(store => store.company.signIn(google), store => store.company.signIn(apple));
    assert.deepEqual([first.outcome, second.outcome], ["done", "join"]);
    assert.deepEqual(await links(apple.subject), []);
  });

  await t.test("a registration confirmed at the same moment keeps its address, whoever comes first", async () => {
    for (const companyFirst of [false, true]) {
      const person = answer(), id = randomUUID(), code = key();
      await plain.account.claim(person.emailKey, id, password(), { digest: code, expiresAt: later }, time);
      const company = store => store.company.signIn(person), confirm = store => store.account.confirm(code, time);
      if (companyFirst) assert.deepEqual(await race(company, confirm), [{ outcome: "done", accountId: person.id }, false]);
      else assert.deepEqual(await race(confirm, company), [true, { outcome: "join" }]);
      assert.equal((await admin("SELECT count(*)::int AS n FROM auth_private.accounts WHERE email_key = $1 AND confirm_digest IS NULL", [person.emailKey]))[0].n, 1);
    }
  });

  await t.test("a state counts once, and a ticket joins once", async () => {
    const state = key();
    await plain.company.ask(state, "google", "/basket", later, time);
    const take = store => store.company.take(state, "google", time);
    assert.deepEqual(await race(take, take), ["/basket", undefined]);
    const person = await known(), asked = answer({ company: "apple", emailKey: person.emailKey }), sessions = [key(), key()];
    await plain.company.signIn(asked);
    for (const session of sessions) await plain.account.createSession(session, person.id, 0, later);
    const join = session => store => store.company.join(asked.ticket, session, later, time);
    assert.deepEqual(await race(join(sessions[0]), join(sessions[1])), ["done", "missing"]);
    assert.deepEqual(await links(asked.subject), [person.id]);
  });
});
