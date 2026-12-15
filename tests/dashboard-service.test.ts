import assert from "node:assert/strict";
import test from "node:test";
import { createActorResolver } from "../lib/server/actor.ts";
import { createDashboardService } from "../lib/server/dashboard-service.ts";

const input = { action: "vendor.home.read" };
function setup() {
  let active = true;
  const auth = { resolve: (s: string) => active && s === "session" ? { accountId: "one", expiresAt: 1 } : null };
  const memberships = ["a", "b"].map(merchantId => ({
    merchantId, userId: "one", active: true, permissions: ["vendor.catalog.read"], membershipVersion: "first",
  }));
  const actor = createActorResolver(auth, () => ({ memberships, orders: [], products: [], files: [], requests: [] }));
  const generation = actor.select("session", "a");
  assert.ok(generation);
  const events: string[] = [];
  const durable = structuredClone(memberships.slice(0, 1));
  const hooks = { team: (_call: number) => {}, query: (_sql: string): boolean | void => {}, release: () => {} };
  let calls = 0;
  async function readTeam(merchantId: string) {
    events.push("team:" + merchantId);
    const snapshot = structuredClone(durable);
    hooks.team(++calls);
    return { memberships: snapshot };
  }
  const read = createDashboardService(actor, async account => {
    events.push(account);
    return {
      async query(sql: string, values: unknown[]) {
        events.push(sql);
        if (sql.includes("set_config")) assert.deepEqual(values, ["a"]);
        if (sql.includes("WITH allowed")) assert.deepEqual(values.slice(0, 3), ["a", "vendor", "one"]);
        if (hooks.query(sql) === false) return { rows: [] };
        return { rows: [{ id: null }] };
      },
      release(discard: boolean) {
        events.push(discard ? "discard" : "release");
        hooks.release();
      },
    };
  }, readTeam, () => Date.parse("2026-12-12T21:00:00Z"));
  return { actor, generation, memberships, durable, read, events, hooks, revoke: () => { active = false; } };
}

test("only current selection, exact K2 input and server Riyadh date", async () => {
  const { read, generation, events, memberships } = setup();
  assert.equal(await read("guest", generation, input), null);
  assert.equal(await read("session", "wrong", input), null);
  memberships[0].active = false;
  assert.equal(await read("session", generation, input), null);
  memberships[0].active = true;
  assert.deepEqual(events, []);
  for (const key of ["merchantId", "accountId", "query", "asOf", "session", "period"])
    assert.equal(await read("session", generation, { ...input, [key]: "b" }), null);
  const result = await read("session", generation, input);
  assert.equal(result?.asOf, "2026-12-13");
  assert.equal(result?.period, "30d");
  assert.deepEqual(events.slice(-2), ["release", "team:a"]);
});

test("revalidate after acquisition, statement and cleanup", async () => {
  for (const change of ["switch", "reselect", "version", "logout", "duplicate"]) {
    const f = setup();
    f.hooks.release = () => {
      if (change === "switch") f.actor.select("session", "b");
      if (change === "reselect") f.actor.select("session", "a");
      if (change === "version") f.memberships[0].membershipVersion = "second";
      if (change === "logout") f.revoke();
      if (change === "duplicate") f.memberships.push(f.memberships[0]);
    };
    assert.equal(await f.read("session", f.generation, input), null);
  }
  const f = setup();
  f.hooks.query = sql => { if (sql.includes("set_config")) f.revoke(); };
  assert.equal(await f.read("session", f.generation, input), null);
  assert.ok(!f.events.some(s => s.includes("WITH allowed")));
});

test("sanitize failures and discard on failed rollback", async () => {
  const f = setup();
  f.hooks.query = sql => { if (sql.includes("WITH allowed") || sql === "ROLLBACK") throw Error("private"); };
  await assert.rejects(f.read("session", f.generation, input), { message: "Dashboard unavailable" });
  assert.deepEqual(f.events.slice(-2), ["ROLLBACK", "discard"]);
});

test("a trusted team reader is mandatory even for a valid selection", () => {
  const { actor } = setup();
  assert.throws(() => Reflect.apply(createDashboardService, undefined, [actor, async () => {}]),
    { message: "Durable team reader required" });
});

test("standalone unversioned selections cannot authorize dashboard reads", async () => {
  const f = setup();
  Reflect.deleteProperty(f.memberships[0], "membershipVersion");
  const generation = f.actor.select("session", "a");
  assert.ok(generation);
  assert.equal(await f.read("session", generation, input), null);
  assert.deepEqual(f.events, []);
});

test("durable membership must still match before leasing a dashboard connection", async () => {
  for (const change of ["removed", "version", "account", "merchant", "inactive", "duplicate", "empty", "missing"]) {
    const f = setup();
    const member = f.durable[0];
    if (change === "removed") f.durable.pop();
    if (change === "version") member.membershipVersion = "second";
    if (change === "account") member.userId = "two";
    if (change === "merchant") member.merchantId = "b";
    if (change === "inactive") member.active = false;
    if (change === "duplicate") f.durable.push(member);
    if (change === "empty") member.permissions = [];
    if (change === "missing") Reflect.deleteProperty(member, "membershipVersion");
    assert.ok(f.actor.resolveSelection("session", f.generation));
    assert.equal(await f.read("session", f.generation, input), null, change);
    assert.deepEqual(f.events, ["team:a"]);
  }
});

test("stale actor and retained SQL grants cannot survive a durable change during release", async () => {
  for (const change of ["removed", "version"]) {
    const f = setup();
    f.hooks.release = () => {
      if (change === "removed") f.durable.pop();
      else f.durable[0].membershipVersion = "second";
    };
    assert.equal(await f.read("session", f.generation, input), null, change);
    assert.ok(f.actor.resolveSelection("session", f.generation));
    assert.ok(f.events.some(sql => sql.includes("required.tab")));
    assert.deepEqual(f.events.slice(-3), ["ROLLBACK", "release", "team:a"]);
  }
});

test("both awaited team reads revalidate selection and mask repository failures", async () => {
  for (const at of [1, 2]) {
    for (const change of ["logout", "reselect", "failure"]) {
      const f = setup();
      f.hooks.team = call => {
        if (call !== at) return;
        if (change === "failure") throw Error("private");
        if (change === "logout") f.revoke();
        else f.actor.select("session", "a");
      };
      const result = f.read("session", f.generation, input);
      if (change === "failure") await assert.rejects(result, { message: "Dashboard unavailable" });
      else assert.equal(await result, null);
      assert.equal(f.events.includes("release"), at === 2);
      if (at === 1) assert.deepEqual(f.events, ["team:a"]);
    }
  }
});

test("matching membership brackets SQL and cannot replace the final SQL grant check", async () => {
  const f = setup();
  assert.equal((await f.read("session", f.generation, input))?.area, "vendor");
  assert.deepEqual(f.events.slice(0, 2), ["team:a", "one"]);
  assert.deepEqual(f.events.slice(-2), ["release", "team:a"]);
  f.hooks.query = sql => !sql.includes("required.tab");
  assert.equal(await f.read("session", f.generation, input), null);
  assert.deepEqual(f.events.slice(-2), ["ROLLBACK", "release"]);
});
