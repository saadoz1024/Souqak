import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { limits } from "../lib/server/auth.ts";
import { after, createAuth } from "./auth-under-test.ts";

const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

function fixture(onDelivery: () => unknown = () => {}) {
  let time = 0;
  let proof = "";
  let failed = false;
  const sent: { to: string; code: string }[] = [];
  const auth = createAuth(() => time, (_to, _purpose, code) => { proof = code; },
    (to, code) => {
      sent.push({ to, code });
      const pending = onDelivery();
      if (failed) throw new Error("Unavailable");
      return pending;
    });
  async function login(email: string, password: string) {
    const result = (await auth.signIn(email, password));
    assert.ok(result.ok);
    return result.session;
  }
  async function owner(email = address()) {
    const password = fresh();
    assert.ok((await auth.register(email, password)).ok);
    const confirmation = proof;
    assert.ok((await auth.confirm(confirmation, password)).ok);
    const session = (await login(email, password));
    return { email, password, session, confirmation };
  }
  return { auth, sent, login, owner, proof: () => proof,
    fail() { failed = true; }, advance(ms: number) { time += ms; } };
}

test("only the new contact receives proof, then identity survives and all old access expires", async () => {
  const { auth, owner, login, sent, proof, advance } = fixture();
  const { email, password, session, confirmation } = (await owner());
  const other = (await owner());
  const id = (await auth.resolve(session))!.accountId;
  const next = address();
  advance(limits.windowMs * 10);
  assert.ok((await auth.requestContactChange(session, password, " " + next.toUpperCase() + " ")).ok);
  assert.ok(sent.length === 1 && sent[0].to === next);
  const code = sent[0].code;
  const second = (await login(email, password));
  assert.ok(!(await auth.signIn(next, password)).ok);
  assert.ok((await auth.requestRecovery(email)).ok);
  const recovery = proof();
  assert.ok(!(await auth.confirm(code, password)).ok && !(await auth.reset(code, fresh())).ok);
  assert.ok(!(await auth.confirmContactChange(session, recovery)).ok);
  assert.ok(!(await auth.confirmContactChange(other.session, code)).ok);
  assert.ok(!(await auth.confirmContactChange(second, code)).ok);
  assert.ok((await auth.confirmContactChange(session, code)).ok);
  assert.ok(!(await auth.resolve(session)) && !(await auth.resolve(second)) && (await auth.resolve(other.session)));
  assert.ok(!(await auth.signIn(email, password)).ok);
  const current = (await login(next, password));
  const principal = (await auth.resolve(current))!;
  assert.ok(principal.accountId === id);
  assert.deepEqual(Object.keys(principal).sort(), ["accountId", "expiresAt"]);
  assert.ok(!(await auth.confirmContactChange(current, code)).ok);
  assert.ok(!(await auth.reset(recovery, fresh())).ok && !(await auth.confirm(confirmation, password)).ok);
  (await auth.requestRecovery(email));
  assert.ok(proof() === recovery);
  (await auth.requestRecovery(next));
  assert.ok(proof() !== recovery && (await auth.reset(proof(), fresh())).ok);
});

test("requires verified session and current password, with account-scoped attempt limits", async () => {
  const { auth, owner, sent, login, advance } = fixture();
  const a = (await owner()), b = (await owner()), next = address();
  const pending = address(), password = fresh();
  (await auth.register(pending, password));
  assert.ok(!(await auth.signIn(pending, password)).ok);
  assert.ok(!(await auth.requestContactChange(fresh(), password, next)).ok);
  assert.ok(!(await auth.requestContactChange(a.session, a.password, "invalid")).ok);
  advance(limits.windowMs);
  for (let i = 0; i < limits.attempts; i++) {
    assert.ok(!(await auth.requestContactChange(a.session, b.password, next)).ok);
  }
  assert.deepEqual((await auth.requestContactChange((await login(a.email, a.password)), a.password, next)),
    { ok: false, retryAfterMs: limits.windowMs });
  assert.equal(sent.length, 0);
  assert.ok((await auth.requestContactChange(b.session, b.password, next)).ok);
  assert.equal(sent.length, 1);
});

test("duplicate and failed delivery give identical acknowledgments and preserve prior proof", async () => {
  const { auth, owner, sent, fail } = fixture();
  const a = (await owner()), b = (await owner());
  const request = async (to: string) => (await auth.requestContactChange(a.session, a.password, to));
  const ack = (await request(address()));
  assert.deepEqual(ack, { ok: true });
  for (const to of [a.email, b.email]) {
    assert.deepEqual((await request(" " + to.toUpperCase() + " ")), ack);
  }
  assert.equal(sent.length, 1);
  fail();
  assert.deepEqual((await request(address())), ack);
  assert.equal(sent.length, 2);
  assert.ok(!(await auth.confirmContactChange(a.session, sent[1].code)).ok);
  assert.ok((await auth.confirmContactChange(a.session, sent[0].code)).ok);
});

test("replacement supersedes earlier proof across sessions and expires at the exact deadline", async () => {
  const { auth, owner, sent, advance, login } = fixture();
  const a = (await owner()), second = (await login(a.email, a.password));
  (await auth.requestContactChange(a.session, a.password, address()));
  (await auth.requestContactChange(second, a.password, address()));
  assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
  advance(limits.contactChangeMs);
  assert.ok(!(await auth.confirmContactChange(second, sent[1].code)).ok);
  assert.ok((await auth.resolve(second)));
});

test("competing owners cannot overwrite the winner or a confirmed registration", async () => {
  const { auth, owner, sent, login, proof } = fixture();
  const a = (await owner()), b = (await owner()), next = address();
  (await auth.requestContactChange(a.session, a.password, next));
  (await auth.requestContactChange(b.session, b.password, next.toUpperCase()));
  assert.ok((await auth.confirmContactChange(b.session, sent[1].code)).ok);
  assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
  (await login(next, b.password));
  const reserved = address();
  (await auth.requestContactChange(a.session, a.password, reserved));
  const password = fresh();
  (await auth.register(reserved, password));
  assert.ok((await auth.confirm(proof(), password)).ok);
  // Freed again, the address still does not go to the earlier request.
  const winner = (await login(reserved, password));
  (await auth.requestContactChange(winner, password, address()));
  assert.ok((await auth.confirmContactChange(winner, sent[3].code)).ok);
  assert.ok(!(await auth.confirmContactChange(a.session, sent[2].code)).ok);
  (await login(a.email, a.password));
});

test("a registration that nobody confirmed neither blocks nor ends a change to its address", async () => {
  const { auth, owner, sent, login, proof } = fixture();
  const a = (await owner()), next = address(), stranger = fresh();
  (await auth.register(next, stranger));
  (await auth.requestContactChange(a.session, a.password, next));
  assert.equal(sent.length, 1);
  (await auth.register(next, stranger));
  const code = proof();
  assert.ok((await auth.confirmContactChange(a.session, sent[0].code)).ok);
  assert.ok(!(await auth.confirm(code, stranger)).ok);
  assert.ok(!(await auth.signIn(next, stranger)).ok);
  (await login(next, a.password));
});

for (const reason of ["logout", "reset", "session expiry"]) {
  test(reason + " invalidates unfinished change", async () => {
    const { auth, owner, sent, login, proof, advance } = fixture();
    const a = (await owner());
    let password = a.password;
    if (reason === "session expiry") advance(limits.sessionMs - 1);
    (await auth.requestContactChange(a.session, password, address()));
    if (reason === "logout") (await auth.signOut(a.session));
    if (reason === "session expiry") advance(1);
    if (reason === "reset") {
      (await auth.requestRecovery(a.email));
      password = fresh();
      assert.ok((await auth.reset(proof(), password)).ok);
    }
    assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
    assert.ok(!(await auth.confirmContactChange((await login(a.email, password)), sent[0].code)).ok);
  });
}

test("confirmation budget spans sessions and only the newest proof works before expiry", async () => {
  const { auth, owner, login, sent, advance } = fixture();
  const a = (await owner()), second = (await login(a.email, a.password)), next = address();
  (await auth.requestContactChange(a.session, a.password, next));
  (await auth.requestContactChange(a.session, a.password, next));
  assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
  for (let i = 1; i < limits.attempts; i++) {
    assert.ok(!(await auth.confirmContactChange(second, fresh())).ok);
  }
  assert.deepEqual((await auth.confirmContactChange(a.session, sent[1].code)),
    { ok: false, retryAfterMs: limits.windowMs });
  advance(limits.contactChangeMs - 1);
  assert.ok((await auth.confirmContactChange(a.session, sent[1].code)).ok);
  (await login(next, a.password));
});

for (const delay of [0, 1, 2]) {
  test(`replacement delivered ${delay - 1} ms from prior expiry retains identity`, async () => {
    const { auth, owner, login, sent, advance } = fixture(() => advance(delay));
    const a = (await owner()), next = address();
    const id = (await auth.resolve(a.session))!.accountId;
    (await auth.requestContactChange(a.session, a.password, address()));
    advance(limits.contactChangeMs - 1 - delay);
    (await auth.requestContactChange(a.session, a.password, next));
    assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
    assert.ok((await auth.confirmContactChange(a.session, sent[1].code)).ok);
    assert.ok((await auth.resolve((await login(next, a.password))))?.accountId === id);
  });
}

test("delivery cannot extend its own deadline or restore expired proof on failure", async () => {
  let delay = 0;
  const { auth, owner, sent, advance, fail } = fixture(() => advance(delay));
  const a = (await owner());
  const request = async () => (await auth.requestContactChange(a.session, a.password, address()));
  delay = limits.contactChangeMs;
  (await request());
  assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
  delay = 0;
  (await request());
  advance(limits.contactChangeMs - 1);
  delay = 1;
  fail();
  assert.deepEqual((await request()), { ok: true });
  for (const { code } of sent) assert.ok(!(await auth.confirmContactChange(a.session, code)).ok);
});

for (const action of ["logout", "replace", "replace then revoke"]) {
  test(`during delivery: ${action} prevents stale completion`, async () => {
    const { auth, owner, login, sent } = fixture(() => {
      if (sent.length !== 1) return;
      if (action === "logout") return auth.signOut(a.session);
      return after(auth.requestContactChange(second, a.password, address()),
        () => action === "replace then revoke" && auth.signOut(second));
    });
    const a = (await owner()), second = (await login(a.email, a.password));
    (await auth.requestContactChange(a.session, a.password, address()));
    assert.ok(!(await auth.confirmContactChange(a.session, sent[0].code)).ok);
    assert.ok(!(await auth.confirmContactChange(second, sent[0].code)).ok);
    if (action === "replace") assert.ok((await auth.confirmContactChange(second, sent[1].code)).ok);
  });
}
