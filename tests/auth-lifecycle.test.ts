import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { limits } from "../lib/server/auth.ts";
import { createAuth } from "./auth-under-test.ts";

const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

function fixture() {
  let time = 0;
  const email = address();
  const password = fresh();
  let confirmed = false;
  const inbox: string[] = [];
  const auth = createAuth(() => time, (recipient, purpose, code) => {
    assert.ok(recipient === email);
    assert.ok(purpose === (confirmed ? "recovery" : "confirmation"));
    inbox.push(code);
  });
  async function register() {
    assert.ok((await auth.register(email, password)).ok);
    return inbox.at(-1)!;
  }
  async function verify() {
    assert.ok((await auth.confirm((await register()), password)).ok);
    confirmed = true;
  }
  async function login(value = password) {
    const result = (await auth.signIn(email, value));
    assert.ok(result.ok);
    return result.session;
  }
  return { auth, email, password, inbox, register, verify, login,
    advance(ms: number) { time += ms; } };
}

test("a second registration waits beside the first, and each code confirms its own password", async () => {
  const { auth, email, password, register, inbox, login } = fixture();
  const code = (await register());
  const other = fresh();
  assert.ok((await auth.register(email.toUpperCase(), other)).ok);
  assert.ok(!(await auth.signIn(email, password)).ok);
  assert.ok((await auth.requestRecovery(email)).ok);
  assert.equal(inbox.length, 2);
  assert.ok(!(await auth.confirm(fresh(), password)).ok);
  assert.ok((await auth.confirm(code, password)).ok);
  assert.ok(!(await auth.confirm(code, password)).ok);
  assert.ok(!(await auth.confirm(inbox[1]!, other)).ok, "the address is confirmed");
  assert.ok((await auth.register(email, other)).ok);
  assert.equal(inbox.length, 2);
  assert.ok(!(await auth.signIn(email, other)).ok);
  assert.deepEqual(Object.keys((await auth.resolve((await login())))!).sort(), ["accountId", "expiresAt"]);
});

test("confirmation expires exactly at deadline and registration can restart", async () => {
  const { auth, password, register, advance, inbox, login } = fixture();
  const code = (await register());
  advance(limits.confirmationMs);
  assert.ok(!(await auth.confirm(code, password)).ok);
  (await register());
  assert.ok(!(await auth.confirm(code, password)).ok);
  advance(limits.confirmationMs - 1);
  assert.ok((await auth.confirm(inbox[1]!, password)).ok);
  (await login());
});

test("logout reaches both tabs while a separate login survives until expiry", async () => {
  const { auth, verify, login, advance } = fixture();
  (await verify());
  const first = (await login());
  const second = (await login());
  const tab = async () => (await auth.resolve(first));
  assert.ok((await tab())?.accountId === (await auth.resolve(second))?.accountId);
  assert.ok((await auth.signOut(first)).ok);
  assert.ok(!(await tab()) && !(await auth.resolve(first)));
  assert.ok((await auth.signOut(first)).ok);
  advance(limits.sessionMs - 1);
  assert.ok((await auth.resolve(second)));
  advance(1);
  assert.ok(!(await auth.resolve(second)));
});

test("recovery is private, scoped, expiring and single use, and a new code leaves the earlier one alone", async () => {
  const { auth, verify, login, advance, email, password, inbox } = fixture();
  (await verify());
  const one = (await login());
  const two = (await login());
  const next = fresh();
  assert.ok((await auth.requestRecovery(address())).ok);
  assert.equal(inbox.length, 1);
  assert.ok((await auth.requestRecovery(email)).ok);
  assert.ok(!(await auth.reset(fresh(), next)).ok);
  assert.ok(!(await auth.confirm(inbox[1]!, password)).ok);
  advance(limits.recoveryMs);
  assert.ok(!(await auth.reset(inbox[1]!, next)).ok);
  assert.ok((await auth.requestRecovery(email)).ok && (await auth.requestRecovery(email)).ok);
  assert.ok((await auth.resolve(one)) && (await auth.resolve(two)));
  advance(limits.recoveryMs - 1);
  assert.ok((await auth.reset(inbox[2]!, next)).ok);
  for (const used of [inbox[2]!, inbox[3]!]) assert.ok(!(await auth.reset(used, password)).ok);
  assert.ok(!(await auth.resolve(one)) && !(await auth.resolve(two)));
  assert.ok(!(await auth.signIn(email, password)).ok);
  (await login(next));
});

test("operation budgets are independent and blocked retries do not extend them", async () => {
  const { auth, email, password, verify, advance, login, inbox } = fixture();
  (await verify());
  advance(limits.windowMs);
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!(await auth.signIn(email, fresh())).ok);
    assert.ok((await auth.requestRecovery(email)).ok);
    assert.ok(!(await auth.reset(fresh(), fresh())).ok);
    assert.ok(!(await auth.reset(inbox.at(-1)!, "")).ok);
    assert.ok(!(await auth.confirm(fresh(), password)).ok);
    assert.ok((await auth.register(email, password)).ok);
  }
  advance(limits.windowMs - 1);
  for (const result of [(await auth.signIn(email, password)), (await auth.requestRecovery(email)),
    (await auth.register(email, password)), (await auth.confirm(fresh(), password)), (await auth.reset(fresh(), fresh())), (await auth.reset(inbox.at(-1)!, fresh()))]) {
    assert.ok(!result.ok && result.retryAfterMs === 1);
  }
  assert.equal(inbox.length, limits.recoveryMails + 1);
  advance(1);
  (await login());
});

test("invalid inputs and isolated stores fail closed", async () => {
  const { auth, verify, login, email } = fixture();
  assert.ok(!(await auth.register(fresh(), fresh())).ok);
  assert.ok(!(await auth.register(email, "")).ok);
  (await verify());
  assert.ok(!(await fixture().auth.resolve((await login()))));
});

test("logout revokes immediately and repeatedly after unrelated sign-outs", async () => {
  const { auth, verify, login } = fixture();
  (await verify());
  const session = (await login());
  for (let i = 0; i < limits.attempts * 4; i++) assert.ok((await auth.signOut(fresh())).ok);
  assert.ok((await auth.signOut(session)).ok);
  assert.ok(!(await auth.resolve(session)));
  assert.ok((await auth.signOut(session)).ok && !(await auth.resolve(session)));
});

test("reset revokes only the affected account within one store", async () => {
  let latest = "";
  const auth = createAuth(() => 0, (_recipient, _purpose, code) => { latest = code; });
  async function enroll() {
    const email = address();
    const password = fresh();
    assert.ok((await auth.register(email, password)).ok && (await auth.confirm(latest, password)).ok);
    const result = (await auth.signIn(email, password));
    assert.ok(result.ok);
    return { email, session: result.session };
  }
  const first = (await enroll());
  const second = (await enroll());
  assert.ok((await auth.requestRecovery(first.email)).ok);
  assert.ok((await auth.reset(latest, fresh())).ok);
  assert.ok(!(await auth.resolve(first.session)) && (await auth.resolve(second.session)));
});

test("normalized account limits leave another account and operation available", async () => {
  let time = 0;
  let proof = "";
  const auth = createAuth(() => time, (_, __, code) => { proof = code; });
  const first = address();
  const second = address();
  const password = fresh();
  for (const email of [first, second]) {
    assert.ok((await auth.register(email, password)).ok && (await auth.confirm(proof, password)).ok);
  }
  time += limits.windowMs;
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!(await auth.signIn(first, "")).ok);
    assert.ok((await auth.register(first, password)).ok);
    assert.ok((await auth.requestRecovery(first)).ok);
    assert.ok(!(await auth.reset(proof, "")).ok);
  }
  const alias = " " + first.toUpperCase() + " ";
  for (const result of [(await auth.signIn(alias, password)), (await auth.register(alias, password)),
    (await auth.requestRecovery(alias)), (await auth.reset(proof, fresh()))]) {
    assert.ok(!result.ok && result.retryAfterMs === limits.windowMs);
  }
  const original = proof;
  assert.ok((await auth.signIn(second, password)).ok);
  assert.ok((await auth.register(second, password)).ok);
  assert.ok((await auth.requestRecovery(second)).ok);
  assert.ok((await auth.reset(proof, fresh())).ok);
  time += limits.windowMs;
  assert.ok((await auth.reset(original, fresh())).ok);
});

test("unrecognized proof budgets cannot block valid confirmation or recovery", async () => {
  const { auth, verify, email, inbox } = fixture();
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!(await auth.confirm(fresh(), fresh())).ok);
    assert.ok(!(await auth.reset(fresh(), fresh())).ok);
  }
  (await verify());
  assert.ok((await auth.requestRecovery(email)).ok);
  assert.ok((await auth.reset(inbox.at(-1)!, fresh())).ok);
});

function unreliableInbox() {
  const codes: string[] = [];
  let offline = false;
  const auth = createAuth(() => 0, (_, __, code) => {
    codes.push(code);
    if (offline) throw new Error("Test inbox unavailable");
  });
  return { auth, codes, setOffline(value: boolean) { offline = value; } };
}

test("failed confirmation delivery acknowledges privately and allows immediate retry", async () => {
  const { auth, codes, setOffline } = unreliableInbox();
  const email = address();
  const password = fresh();
  setOffline(true);
  assert.deepEqual((await auth.register(email, password)), { ok: true });
  assert.equal(codes.length, 1);
  assert.ok(!(await auth.confirm(codes[0]!, password)).ok);
  setOffline(false);
  assert.ok((await auth.register(email, password)).ok);
  assert.ok((await auth.confirm(codes[1]!, password)).ok);
  assert.ok((await auth.signIn(email, password)).ok);
});

test("failed recovery is indistinguishable from unknown and preserves the previous proof", async () => {
  const { auth, codes, setOffline } = unreliableInbox();
  const email = address();
  const password = fresh();
  assert.ok((await auth.register(email, password)).ok && (await auth.confirm(codes[0]!, password)).ok);
  assert.ok((await auth.requestRecovery(email)).ok);
  setOffline(true);
  assert.deepEqual((await auth.requestRecovery(email)), (await auth.requestRecovery(address())));
  assert.equal(codes.length, 3);
  assert.ok(!(await auth.reset(codes[2]!, fresh())).ok);
  assert.ok((await auth.reset(codes[1]!, fresh())).ok);
  assert.ok(!(await auth.reset(codes[1]!, fresh())).ok);
});
