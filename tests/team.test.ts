import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createTeam, teamEngine } from "../lib/server/team.ts";

const metrics = { action: "investor.metrics.read" };
const order = { action: "supplier.order.read", id: "item" };
const basic = { permissions: [metrics.action], manage: false, owner: false };
const manager = { ...basic, manage: true };
const owner = { ...manager, owner: true, permissions: [metrics.action, order.action] };

test("scoped issuance requires its own permission and cannot outlive that permission", () => {
  const issuer = randomUUID(), recipient = randomUUID(), steward = randomUUID(), unscoped = randomUUID();
  const auth = { resolve: (accountId: string) => ({ accountId, expiresAt: 2 }) };
  const scoped = { ...manager, permissions: [...manager.permissions, "vendor.team.invite"] };
  let proof = "";
  const { team } = teamEngine(auth, "shop", [
    { ...scoped, userId: issuer, merchantId: "shop" },
    { ...scoped, owner: true, userId: steward, merchantId: "shop" },
    { ...manager, userId: unscoped, merchantId: "shop" },
  ], () => 1, (_account, code) => { proof = code; return true; });

  assert.equal(team.issueInvitation(unscoped, recipient, basic), false);
  assert.equal(team.issueInvitation(issuer, recipient, { ...basic, permissions: [order.action] }), false);
  assert.ok(team.issueInvitation(issuer, recipient, basic));
  assert.equal(team.issueInvitation(steward, recipient, basic), false);
  assert.equal(team.invite(steward, recipient, basic), false);
  const revoked = proof;
  assert.ok(team.change(steward, issuer, manager));
  assert.ok(team.change(steward, issuer, scoped));
  assert.equal(team.accept(recipient, revoked), false);
  assert.ok(team.issueInvitation(issuer, recipient, basic));
  assert.equal(team.accept(issuer, proof), false);
  assert.ok(team.accept(recipient, proof));
  assert.equal(team.accept(recipient, proof), false);
});

function setup() {
  let now = 1;
  let proof = "";
  const clock = () => now;
  const auth = createAuth(clock, (_, __, code) => { proof = code; });
  function account() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok && auth.confirm(proof).ok);
    function login() {
      const result = auth.signIn(email, password);
      assert.ok(result.ok);
      return result.session;
    }
    const key = login();
    return { key, id: auth.resolve(key)!.accountId, login };
  }
  const a = account(), b = account(), c = account();
  const inbox = new Map<string, string>();
  let fail = false;
  const team = createTeam(auth, "shop", [
    { userId: a.id, merchantId: "shop", ...owner },
    { userId: b.id, merchantId: "shop", ...manager },
  ], clock, (id, code) => {
    inbox.set(id, code);
    if (fail) throw new Error("synthetic failure");
    return true;
  });
  const actor = createActorResolver(auth, () => ({
    memberships: team.memberships(), products: [], requests: [], files: [],
    orders: [{ merchantId: "shop", id: order.id, status: "open" }],
  }));
  return { team, actor, auth, a, b, c, code: (id = c.id) => inbox.get(id)!,
    advance() { now += 3_600_000; }, fail(value: boolean) { fail = value; } };
}

test("only recipient accepts once and J2 rereads grants for both old logins", () => {
  const { team, actor, a, c, code } = setup();
  const other = c.login();
  assert.equal(team.invite(a.key, c.id, basic), true);
  assert.equal(actor.select(c.key, "shop"), null);
  assert.equal(team.accept(a.key, code()), false);
  assert.equal(team.accept("", code()), false);
  assert.equal(team.accept(c.key, randomUUID().replaceAll("-", "").repeat(2)), false);
  assert.equal(team.accept(c.key, code()), true);
  assert.equal(team.accept(c.key, code()), false);
  assert.equal(team.invite(c.key, a.id, basic), false);
  const selectBoth = () => [c.key, other].map(key => {
    const generation = actor.select(key, "shop");
    return (input: unknown) => actor.dispatch(key, generation, input);
  });
  const sessions = selectBoth();
  for (const run of sessions) assert.deepEqual(run(metrics), { orderCount: 1 });
  assert.ok(team.change(a.key, c.id, { ...basic, permissions: [order.action] }));
  for (const run of sessions) {
    assert.equal(run(metrics), null);
    assert.equal(run(order), null);
  }
  const fresh = selectBoth();
  for (const run of fresh) assert.ok(run(order));
  assert.ok(team.remove(a.key, c.id));
  for (const run of fresh) assert.equal(run(order), null);
  assert.equal(team.accept(c.key, code()), false);
  assert.deepEqual(team.audit().map(e => e.action), ["invite", "accept", "change", "remove"]);
  for (const value of [code(), a.key, other]) {
    assert.ok(!JSON.stringify([team.audit(), team.memberships()]).includes(value));
  }
});

test("bound business, explicit authority, grant ceiling and last owner", () => {
  const { team, a, b, c, auth } = setup();
  const before = team.memberships();
  for (const invalid of [owner, { ...manager, owner: true }, { ...basic, permissions: [order.action] },
    { ...basic, membershipVersion: randomUUID() }, { ...basic, merchantId: "other" }, { ...basic, permissions: ["unknown"] }, null]) {
    assert.equal(team.invite(b.key, c.id, invalid), false);
  }
  assert.throws(() => createTeam(auth, "shop", [
    { userId: a.id, merchantId: "elsewhere", ...owner },
  ], () => 1, () => true));
  assert.equal(team.change(b.key, b.id, owner), false);
  assert.equal(team.remove(b.key, a.id), false);
  assert.equal(team.remove(a.key, a.id), false);
  assert.equal(team.change(a.key, a.id, basic), false);
  assert.equal(team.invite(a.key, "invalid", basic), false);
  assert.equal(team.invite(a.key, b.id, basic), false);
  assert.equal(team.invite(a.key, a.id, basic), false);
  auth.signOut(a.key);
  assert.equal(team.invite(a.key, c.id, basic), false);
  assert.deepEqual(team.memberships(), before);
  assert.deepEqual(team.audit(), []);
});

test("the local review exposes only a current owner’s editable ordinary members", () => {
  const { team, a, b, c, auth, code } = setup();
  assert.ok(team.invite(a.key, c.id, basic));
  assert.ok(team.accept(c.key, code()));
  assert.equal(team.ownerReview(b.key), null);
  assert.equal(team.ownerReview(c.key), null);
  const review = team.ownerReview(a.key);
  assert.ok(review);
  assert.deepEqual(review.people.filter(person => person.editable).map(person => person.id), [c.id]);
  assert.deepEqual(review.permissions, owner.permissions);
  assert.ok(auth.signOut(a.key).ok);
  assert.equal(team.ownerReview(a.key), null);
});

test("failed delivery leaves no reservation, usable proof or audit entry", () => {
  const { team, a, c, code, fail } = setup();
  fail(true);
  assert.equal(team.invite(a.key, c.id, basic), false);
  const failed = code();
  assert.ok(failed);
  assert.deepEqual(team.audit(), []);
  fail(false);
  assert.ok(team.invite(a.key, c.id, basic));
  const valid = code();
  assert.equal(team.invite(a.key, c.id, manager), false);
  assert.ok(code() === valid);
  assert.equal(team.accept(c.key, failed), false);
  assert.ok(team.accept(c.key, valid));
  assert.equal(team.change(c.key, c.id, owner), false);
});

test("expiry, cancellation and removed inviter survive reappointment", () => {
  const { team, a, b, c, code, advance } = setup();
  assert.ok(team.invite(b.key, c.id, basic));
  advance();
  assert.equal(team.accept(c.key, code()), false);
  assert.ok(team.invite(b.key, c.id, basic));
  assert.ok(team.cancel(a.key, c.id));
  assert.equal(team.accept(c.key, code()), false);
  assert.ok(team.invite(b.key, c.id, basic));
  const old = code();
  assert.ok(team.remove(a.key, b.id));
  assert.equal(team.accept(c.key, old), false);
  assert.ok(team.invite(a.key, b.id, manager));
  assert.ok(team.accept(b.key, code(b.id)));
  assert.equal(team.accept(c.key, old), false);
});

test("loss of management voids pending grants, even after restoration", () => {
  const { team, a, b, c, code } = setup();
  assert.ok(team.invite(b.key, c.id, basic));
  assert.ok(team.change(a.key, b.id, basic));
  assert.equal(team.invite(b.key, c.id, basic), false);
  assert.equal(team.change(a.key, b.id, basic), false);
  assert.ok(team.change(a.key, b.id, manager));
  assert.equal(team.accept(c.key, code()), false);
  assert.ok(team.invite(a.key, c.id, owner));
  assert.ok(team.accept(c.key, code()));
  assert.ok(team.remove(c.key, a.id));
  assert.equal(team.remove(c.key, c.id), false);
});

for (const transition of ["rejoin", "downgrade and restore", "management only"]) {
  test(transition + " requires fresh selection even without an intervening dispatch", () => {
    const { auth, a, b } = setup();
    const publish = { action: "vendor.catalog.publish", id: "one" };
    const grant = { ...manager, permissions: [metrics.action, publish.action] };
    const text = { ar: "س", en: "sample" };
    const product = {
      merchantId: "shop", id: "one", slug: "one", published: false, activeStore: true,
      name: text, description: text, category: "c", brand: "b", priceHalalas: 1,
      originalHalalas: 1, image: "", rating: 1, store: "shop",
    };
    let invitation = "";
    const local = createTeam(auth, "shop", [
      { userId: a.id, merchantId: "shop", ...grant, owner: true },
      { userId: b.id, merchantId: "shop", ...grant },
    ], () => 1, (_, proof) => { invitation = proof; return true; });
    const actor = createActorResolver(auth, () => ({
      memberships: structuredClone(local.memberships()), products: [product], requests: [], files: [], orders: [],
    }));
    const other = actor.select(a.key, "shop");
    const old = actor.select(b.key, "shop");
    assert.ok(actor.dispatch(b.key, old, metrics));
    if (transition === "rejoin") {
      assert.ok(local.remove(a.key, b.id));
      assert.ok(local.invite(a.key, b.id, grant));
      assert.ok(local.accept(b.key, invitation));
    } else {
      assert.ok(local.change(a.key, b.id, transition === "management only" ? { ...grant, manage: false } : manager));
      assert.ok(local.change(a.key, b.id, grant));
    }
    assert.ok(actor.dispatch(a.key, other, metrics));
    assert.equal(actor.dispatch(b.key, old, publish), null);
    assert.equal(product.published, false);
    const fresh = actor.select(b.key, "shop");
    assert.ok(fresh && fresh !== old);
    assert.ok(actor.dispatch(b.key, fresh, publish));
    assert.equal(product.published, true);
  });
}
