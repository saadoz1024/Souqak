import assert from "node:assert/strict";
import { test } from "node:test";
import { createFactoryAccessChecks } from "../app/(dash)/[area]/home/factory-access-checks.ts";

type Decision = "allowed" | "failed" | "ended";

function fixture() {
  const decisions: PromiseWithResolvers<Decision>[] = [];
  const updates: string[] = [];
  let closed = false;
  const checks = createFactoryAccessChecks({
    verify: () => {
      const decision = Promise.withResolvers<Decision>();
      decisions.push(decision);
      return decision.promise;
    },
    update: access => updates.push(access),
    ended: () => { closed = true; },
    isClosed: () => closed,
  });
  return { ...checks, decisions, updates, close: () => { closed = true; } };
}

test("ordinary Factory callers share one in-flight decision", async () => {
  const { recheck, decisions, updates } = fixture();
  const poll = recheck();
  assert.equal(recheck(true), poll);
  assert.equal(decisions.length, 1);
  decisions[0].resolve("allowed");
  assert.equal(await poll, true);
  assert.deepEqual(updates, ["checking", "ready"]);
});

test("latest Vendor move waits for a fresh decision and stays masked on an earlier allow", async () => {
  const { recheck, decisions, updates } = fixture();
  const back = recheck(true, true);
  const forward = recheck(true, true);
  assert.notEqual(back, forward);
  assert.equal(recheck(true, true), forward);
  assert.equal(recheck(), back);
  assert.equal(decisions.length, 1);
  decisions[0].resolve("allowed");
  assert.equal(await back, false);
  assert.equal(decisions.length, 2);
  assert.deepEqual(updates, ["checking", "checking", "checking"]);
  const poll = recheck();
  assert.equal(decisions.length, 2);
  decisions[1].resolve("allowed");
  assert.deepEqual(await Promise.all([forward, poll]), [true, true]);
  assert.deepEqual(updates, ["checking", "checking", "checking", "ready"]);
});

test("earlier and current transient failures stay distinct and allow later poll recovery", async () => {
  const { recheck, decisions, updates } = fixture();
  const back = recheck(true, true);
  const forward = recheck(true, true);
  decisions[0].reject(new Error("earlier synthetic failure"));
  assert.equal(await back, false);
  assert.deepEqual(updates, ["checking", "checking"]);
  assert.equal(decisions.length, 2);
  decisions[1].resolve("failed");
  assert.equal(await forward, false);
  assert.deepEqual(updates, ["checking", "checking", "failed"]);
  const recovery = recheck();
  decisions[2].resolve("allowed");
  assert.equal(await recovery, true);
  assert.deepEqual(updates, ["checking", "checking", "failed", "ready"]);
});

for (const earlier of [true, false]) {
  test(`a terminal ${earlier ? "earlier" : "fresh"} decision closes the queue`, async () => {
    const { recheck, decisions, updates } = fixture();
    const back = recheck(true, true);
    const forward = recheck(true, true);
    decisions[0].resolve(earlier ? "ended" : "allowed");
    assert.equal(await back, false);
    if (!earlier) decisions[1].resolve("ended");
    assert.equal(await forward, false);
    assert.equal(await recheck(true, true), false);
    assert.equal(decisions.length, earlier ? 1 : 2);
    assert.deepEqual(updates, ["checking", "checking"]);
  });
}

test("Vendor expiry prevents queued work from dispatching", async () => {
  const { recheck, decisions, updates, close } = fixture();
  const back = recheck(true, true);
  const forward = recheck(true, true);
  close();
  decisions[0].resolve("allowed");
  assert.deepEqual(await Promise.all([back, forward]), [false, false]);
  assert.equal(await recheck(), false);
  assert.equal(decisions.length, 1);
  assert.deepEqual(updates, ["checking", "checking"]);
});

test("lifecycle invalidation drops queued work and the old response cannot publish", async () => {
  const { recheck, invalidate, decisions, updates } = fixture();
  const back = recheck(true, true);
  const forward = recheck(true, true);
  invalidate();
  assert.equal(await forward, false);
  const returned = recheck();
  decisions[0].resolve("allowed");
  assert.equal(await back, false);
  assert.equal(decisions.length, 2);
  assert.deepEqual(updates, ["checking", "checking"]);
  decisions[1].resolve("allowed");
  assert.equal(await returned, true);
  assert.deepEqual(updates, ["checking", "checking", "ready"]);
});
