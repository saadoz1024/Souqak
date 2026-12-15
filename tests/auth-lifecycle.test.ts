import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createAuth, limits } from "../lib/server/auth.ts";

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
  function register() {
    assert.ok(auth.register(email, password).ok);
    return inbox.at(-1)!;
  }
  function verify() {
    assert.ok(auth.confirm(register()).ok);
    confirmed = true;
  }
  function login(value = password) {
    const result = auth.signIn(email, value);
    assert.ok(result.ok);
    return result.session;
  }
  return { auth, email, password, inbox, register, verify, login,
    advance(ms: number) { time += ms; } };
}

test("duplicates preserve the original credentials and require confirmation", () => {
  const { auth, email, password, register, inbox, login } = fixture();
  const code = register();
  const other = fresh();
  assert.ok(auth.register(email.toUpperCase(), other).ok);
  assert.ok(!auth.signIn(email, password).ok);
  assert.ok(auth.requestRecovery(email).ok);
  assert.ok(!auth.confirm(fresh()).ok);
  assert.ok(auth.confirm(code).ok);
  assert.ok(!auth.confirm(code).ok);
  assert.ok(auth.register(email, other).ok);
  assert.equal(inbox.length, 1);
  assert.ok(!auth.signIn(email, other).ok);
  assert.deepEqual(Object.keys(auth.resolve(login())!).sort(), ["accountId", "expiresAt"]);
});

test("confirmation expires exactly at deadline and registration can restart", () => {
  const { auth, register, advance, inbox, login } = fixture();
  const code = register();
  advance(limits.confirmationMs);
  assert.ok(!auth.confirm(code).ok);
  register();
  assert.ok(!auth.confirm(code).ok);
  advance(limits.confirmationMs - 1);
  assert.ok(auth.confirm(inbox[1]!).ok);
  login();
});

test("logout reaches both tabs while a separate login survives until expiry", () => {
  const { auth, verify, login, advance } = fixture();
  verify();
  const first = login();
  const second = login();
  const tab = () => auth.resolve(first);
  assert.ok(tab()?.accountId === auth.resolve(second)?.accountId);
  assert.ok(auth.signOut(first).ok);
  assert.ok(!tab() && !auth.resolve(first));
  assert.ok(auth.signOut(first).ok);
  advance(limits.sessionMs - 1);
  assert.ok(auth.resolve(second));
  advance(1);
  assert.ok(!auth.resolve(second));
});

test("recovery is private, scoped, expiring, replaceable and single use", () => {
  const { auth, verify, login, advance, email, password, inbox } = fixture();
  verify();
  const one = login();
  const two = login();
  const next = fresh();
  assert.ok(auth.requestRecovery(address()).ok);
  assert.equal(inbox.length, 1);
  assert.ok(auth.requestRecovery(email).ok);
  assert.ok(!auth.reset(fresh(), next).ok);
  assert.ok(!auth.confirm(inbox[1]!).ok);
  advance(limits.recoveryMs);
  assert.ok(!auth.reset(inbox[1]!, next).ok);
  assert.ok(auth.requestRecovery(email).ok && auth.requestRecovery(email).ok);
  assert.ok(!auth.reset(inbox[2]!, next).ok);
  assert.ok(auth.resolve(one) && auth.resolve(two));
  advance(limits.recoveryMs - 1);
  assert.ok(auth.reset(inbox[3]!, next).ok);
  assert.ok(!auth.reset(inbox[3]!, password).ok);
  assert.ok(!auth.resolve(one) && !auth.resolve(two));
  assert.ok(!auth.signIn(email, password).ok);
  login(next);
});

test("operation budgets are independent and blocked retries do not extend them", () => {
  const { auth, email, password, verify, advance, login, inbox } = fixture();
  verify();
  advance(limits.windowMs);
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!auth.signIn(email, fresh()).ok);
    assert.ok(auth.requestRecovery(email).ok);
    assert.ok(!auth.reset(fresh(), fresh()).ok);
    assert.ok(!auth.reset(inbox.at(-1)!, "").ok);
    assert.ok(!auth.confirm(fresh()).ok);
    assert.ok(auth.register(email, password).ok);
  }
  advance(limits.windowMs - 1);
  for (const result of [auth.signIn(email, password), auth.requestRecovery(email),
    auth.register(email, password), auth.confirm(fresh()), auth.reset(fresh(), fresh()), auth.reset(inbox.at(-1)!, fresh())]) {
    assert.ok(!result.ok && result.retryAfterMs === 1);
  }
  assert.equal(inbox.length, limits.attempts + 1);
  advance(1);
  login();
});

test("invalid inputs and isolated stores fail closed", () => {
  const { auth, verify, login, email } = fixture();
  assert.ok(!auth.register(fresh(), fresh()).ok);
  assert.ok(!auth.register(email, "").ok);
  verify();
  assert.ok(!fixture().auth.resolve(login()));
});

test("logout revokes immediately and repeatedly after unrelated sign-outs", () => {
  const { auth, verify, login } = fixture();
  verify();
  const session = login();
  for (let i = 0; i < limits.attempts * 4; i++) assert.ok(auth.signOut(fresh()).ok);
  assert.ok(auth.signOut(session).ok);
  assert.ok(!auth.resolve(session));
  assert.ok(auth.signOut(session).ok && !auth.resolve(session));
});

test("reset revokes only the affected account within one store", () => {
  let latest = "";
  const auth = createAuth(() => 0, (_recipient, _purpose, code) => { latest = code; });
  function enroll() {
    const email = address();
    const password = fresh();
    assert.ok(auth.register(email, password).ok && auth.confirm(latest).ok);
    const result = auth.signIn(email, password);
    assert.ok(result.ok);
    return { email, session: result.session };
  }
  const first = enroll();
  const second = enroll();
  assert.ok(auth.requestRecovery(first.email).ok);
  assert.ok(auth.reset(latest, fresh()).ok);
  assert.ok(!auth.resolve(first.session) && auth.resolve(second.session));
});

test("normalized account limits leave another account and operation available", () => {
  let time = 0;
  let proof = "";
  const auth = createAuth(() => time, (_, __, code) => { proof = code; });
  const first = address();
  const second = address();
  const password = fresh();
  for (const email of [first, second]) {
    assert.ok(auth.register(email, password).ok && auth.confirm(proof).ok);
  }
  time += limits.windowMs;
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!auth.signIn(first, "").ok);
    assert.ok(auth.register(first, password).ok);
    assert.ok(auth.requestRecovery(first).ok);
    assert.ok(!auth.reset(proof, "").ok);
  }
  const alias = " " + first.toUpperCase() + " ";
  for (const result of [auth.signIn(alias, password), auth.register(alias, password),
    auth.requestRecovery(alias), auth.reset(proof, fresh())]) {
    assert.ok(!result.ok && result.retryAfterMs === limits.windowMs);
  }
  const original = proof;
  assert.ok(auth.signIn(second, password).ok);
  assert.ok(auth.register(second, password).ok);
  assert.ok(auth.requestRecovery(second).ok);
  assert.ok(auth.reset(proof, fresh()).ok);
  time += limits.windowMs;
  assert.ok(auth.reset(original, fresh()).ok);
});

test("unrecognized proof budgets cannot block valid confirmation or recovery", () => {
  const { auth, verify, email, inbox } = fixture();
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!auth.confirm(fresh()).ok);
    assert.ok(!auth.reset(fresh(), fresh()).ok);
  }
  verify();
  assert.ok(auth.requestRecovery(email).ok);
  assert.ok(auth.reset(inbox.at(-1)!, fresh()).ok);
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

test("failed confirmation delivery acknowledges privately and allows immediate retry", () => {
  const { auth, codes, setOffline } = unreliableInbox();
  const email = address();
  const password = fresh();
  setOffline(true);
  assert.deepEqual(auth.register(email, fresh()), { ok: true });
  assert.equal(codes.length, 1);
  assert.ok(!auth.confirm(codes[0]!).ok);
  setOffline(false);
  assert.ok(auth.register(email, password).ok);
  assert.ok(auth.confirm(codes[1]!).ok);
  assert.ok(auth.signIn(email, password).ok);
});

test("failed recovery is indistinguishable from unknown and preserves the previous proof", () => {
  const { auth, codes, setOffline } = unreliableInbox();
  const email = address();
  assert.ok(auth.register(email, fresh()).ok && auth.confirm(codes[0]!).ok);
  assert.ok(auth.requestRecovery(email).ok);
  setOffline(true);
  assert.deepEqual(auth.requestRecovery(email), auth.requestRecovery(address()));
  assert.equal(codes.length, 3);
  assert.ok(!auth.reset(codes[2]!, fresh()).ok);
  assert.ok(auth.reset(codes[1]!, fresh()).ok);
  assert.ok(!auth.reset(codes[1]!, fresh()).ok);
});
