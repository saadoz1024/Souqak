import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { createAuth, limits } from "../lib/server/auth.ts";

const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

function fixture(onDelivery = () => {}) {
  let time = 0;
  let proof = "";
  let failed = false;
  const sent: { to: string; code: string }[] = [];
  const auth = createAuth(() => time, (_to, _purpose, code) => { proof = code; },
    (to, code) => {
      sent.push({ to, code });
      onDelivery();
      if (failed) throw new Error("Unavailable");
    });
  function login(email: string, password: string) {
    const result = auth.signIn(email, password);
    assert.ok(result.ok);
    return result.session;
  }
  function owner(email = address()) {
    const password = fresh();
    assert.ok(auth.register(email, password).ok);
    const confirmation = proof;
    assert.ok(auth.confirm(confirmation).ok);
    const session = login(email, password);
    return { email, password, session, confirmation };
  }
  return { auth, sent, login, owner, proof: () => proof,
    fail() { failed = true; }, advance(ms: number) { time += ms; } };
}

test("only the new contact receives proof, then identity survives and all old access expires", () => {
  const { auth, owner, login, sent, proof, advance } = fixture();
  const { email, password, session, confirmation } = owner();
  const other = owner();
  const id = auth.resolve(session)!.accountId;
  const next = address();
  advance(limits.windowMs * 10);
  assert.ok(auth.requestContactChange(session, password, " " + next.toUpperCase() + " ").ok);
  assert.ok(sent.length === 1 && sent[0].to === next);
  const code = sent[0].code;
  const second = login(email, password);
  assert.ok(!auth.signIn(next, password).ok);
  assert.ok(auth.requestRecovery(email).ok);
  const recovery = proof();
  assert.ok(!auth.confirm(code).ok && !auth.reset(code, fresh()).ok);
  assert.ok(!auth.confirmContactChange(session, recovery).ok);
  assert.ok(!auth.confirmContactChange(other.session, code).ok);
  assert.ok(!auth.confirmContactChange(second, code).ok);
  assert.ok(auth.confirmContactChange(session, code).ok);
  assert.ok(!auth.resolve(session) && !auth.resolve(second) && auth.resolve(other.session));
  assert.ok(!auth.signIn(email, password).ok);
  const current = login(next, password);
  const principal = auth.resolve(current)!;
  assert.ok(principal.accountId === id);
  assert.deepEqual(Object.keys(principal).sort(), ["accountId", "expiresAt"]);
  assert.ok(!auth.confirmContactChange(current, code).ok);
  assert.ok(!auth.reset(recovery, fresh()).ok && !auth.confirm(confirmation).ok);
  auth.requestRecovery(email);
  assert.ok(proof() === recovery);
  auth.requestRecovery(next);
  assert.ok(proof() !== recovery && auth.reset(proof(), fresh()).ok);
});

test("requires verified session and current password, with account-scoped attempt limits", () => {
  const { auth, owner, sent, login, advance } = fixture();
  const a = owner(), b = owner(), next = address();
  const pending = address(), password = fresh();
  auth.register(pending, password);
  assert.ok(!auth.signIn(pending, password).ok);
  assert.ok(!auth.requestContactChange(fresh(), password, next).ok);
  assert.ok(!auth.requestContactChange(a.session, a.password, "invalid").ok);
  advance(limits.windowMs);
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!auth.requestContactChange(a.session, b.password, next).ok);
  }
  assert.deepEqual(auth.requestContactChange(login(a.email, a.password), a.password, next),
    { ok: false, retryAfterMs: limits.windowMs });
  assert.equal(sent.length, 0);
  assert.ok(auth.requestContactChange(b.session, b.password, next).ok);
  assert.equal(sent.length, 1);
});

test("duplicate, pending and failed delivery give identical acknowledgments and preserve prior proof", () => {
  const { auth, owner, sent, fail } = fixture();
  const a = owner(), b = owner(), pending = address();
  auth.register(pending, fresh());
  const request = (to: string) => auth.requestContactChange(a.session, a.password, to);
  const ack = request(address());
  assert.deepEqual(ack, { ok: true });
  for (const to of [a.email, b.email, pending]) {
    assert.deepEqual(request(" " + to.toUpperCase() + " "), ack);
  }
  assert.equal(sent.length, 1);
  fail();
  assert.deepEqual(request(address()), ack);
  assert.equal(sent.length, 2);
  assert.ok(!auth.confirmContactChange(a.session, sent[1].code).ok);
  assert.ok(auth.confirmContactChange(a.session, sent[0].code).ok);
});

test("replacement supersedes earlier proof across sessions and expires at the exact deadline", () => {
  const { auth, owner, sent, advance, login } = fixture();
  const a = owner(), second = login(a.email, a.password);
  auth.requestContactChange(a.session, a.password, address());
  auth.requestContactChange(second, a.password, address());
  assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
  advance(limits.contactChangeMs);
  assert.ok(!auth.confirmContactChange(second, sent[1].code).ok);
  assert.ok(auth.resolve(second));
});

test("competing owners cannot overwrite the winner or a subsequent registration", () => {
  const { auth, owner, sent, login } = fixture();
  const a = owner(), b = owner(), next = address();
  auth.requestContactChange(a.session, a.password, next);
  auth.requestContactChange(b.session, b.password, next.toUpperCase());
  assert.ok(auth.confirmContactChange(b.session, sent[1].code).ok);
  assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
  login(next, b.password);
  const reserved = address();
  auth.requestContactChange(a.session, a.password, reserved);
  auth.register(reserved, fresh());
  assert.ok(!auth.confirmContactChange(a.session, sent[2].code).ok);
  login(a.email, a.password);
});

for (const reason of ["logout", "reset", "session expiry"]) {
  test(reason + " invalidates unfinished change", () => {
    const { auth, owner, sent, login, proof, advance } = fixture();
    const a = owner();
    let password = a.password;
    if (reason === "session expiry") advance(limits.sessionMs - 1);
    auth.requestContactChange(a.session, password, address());
    if (reason === "logout") auth.signOut(a.session);
    if (reason === "session expiry") advance(1);
    if (reason === "reset") {
      auth.requestRecovery(a.email);
      password = fresh();
      assert.ok(auth.reset(proof(), password).ok);
    }
    assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
    assert.ok(!auth.confirmContactChange(login(a.email, password), sent[0].code).ok);
  });
}

test("confirmation budget spans sessions and only the newest proof works before expiry", () => {
  const { auth, owner, login, sent, advance } = fixture();
  const a = owner(), second = login(a.email, a.password), next = address();
  auth.requestContactChange(a.session, a.password, next);
  auth.requestContactChange(a.session, a.password, next);
  assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
  for (let i = 1; i < limits.attempts; i++) {
    assert.ok(!auth.confirmContactChange(second, fresh()).ok);
  }
  assert.deepEqual(auth.confirmContactChange(a.session, sent[1].code),
    { ok: false, retryAfterMs: limits.windowMs });
  advance(limits.contactChangeMs - 1);
  assert.ok(auth.confirmContactChange(a.session, sent[1].code).ok);
  login(next, a.password);
});

for (const delay of [0, 1, 2]) {
  test(`replacement delivered ${delay - 1} ms from prior expiry retains identity`, () => {
    const { auth, owner, login, sent, advance } = fixture(() => advance(delay));
    const a = owner(), next = address();
    const id = auth.resolve(a.session)!.accountId;
    auth.requestContactChange(a.session, a.password, address());
    advance(limits.contactChangeMs - 1 - delay);
    auth.requestContactChange(a.session, a.password, next);
    assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
    assert.ok(auth.confirmContactChange(a.session, sent[1].code).ok);
    assert.ok(auth.resolve(login(next, a.password))?.accountId === id);
  });
}

test("delivery cannot extend its own deadline or restore expired proof on failure", () => {
  let delay = 0;
  const { auth, owner, sent, advance, fail } = fixture(() => advance(delay));
  const a = owner();
  const request = () => auth.requestContactChange(a.session, a.password, address());
  delay = limits.contactChangeMs;
  request();
  assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
  delay = 0;
  request();
  advance(limits.contactChangeMs - 1);
  delay = 1;
  fail();
  assert.deepEqual(request(), { ok: true });
  for (const { code } of sent) assert.ok(!auth.confirmContactChange(a.session, code).ok);
});

for (const action of ["logout", "replace", "replace then revoke"]) {
  test(`during delivery: ${action} prevents stale completion`, () => {
    const { auth, owner, login, sent } = fixture(() => {
      if (sent.length !== 1) return;
      if (action === "logout") {
        auth.signOut(a.session);
        return;
      }
      auth.requestContactChange(second, a.password, address());
      if (action === "replace then revoke") auth.signOut(second);
    });
    const a = owner(), second = login(a.email, a.password);
    auth.requestContactChange(a.session, a.password, address());
    assert.ok(!auth.confirmContactChange(a.session, sent[0].code).ok);
    assert.ok(!auth.confirmContactChange(second, sent[0].code).ok);
    if (action === "replace") assert.ok(auth.confirmContactChange(second, sent[1].code).ok);
  });
}
