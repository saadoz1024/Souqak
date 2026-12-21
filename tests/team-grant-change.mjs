import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createActorResolver } from "../lib/server/actor.ts";
import { createAuth } from "../lib/server/auth.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";

test("durable grant changes invalidate only the affected member's selection", {
  skip: process.env.SOUQAK_TEST_TEAM_GRANT_CHANGE !== "1",
}, async t => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(await readFile(new URL("../db/migrations/2026-12-13-team-state.sql", import.meta.url), "utf8"));
  const pool = { connect: async () => ({
    async query(sql, values) {
      const { rows, affectedRows } = await db.query(sql, values);
      return { rows, rowCount: affectedRows };
    },
    release() {},
  }) };

  const merchantId = "fixture-shop";
  let now = 1;
  const clock = () => now;
  let confirmation;
  const auth = createAuth(clock, (_email, _purpose, proof) => { confirmation = proof; });
  function signIn(name) {
    const email = `${name}@example.invalid`;
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(confirmation).ok);
    const login = auth.signIn(email, password);
    assert.ok(login.ok);
    return { session: login.session, id: auth.resolve(login.session).accountId };
  }

  const owner = signIn("owner");
  const manager = signIn("manager");
  const member = signIn("member");
  const metrics = { action: "investor.metrics.read" };
  const order = { action: "supplier.order.read", id: "fixture-order" };
  const limited = { permissions: [metrics.action], manage: false, owner: false };
  const original = { ...limited, permissions: [metrics.action, order.action] };
  const extraPermission = "vendor.catalog.read";
  const outsideGrant = { ...limited, permissions: [metrics.action, extraPermission] };
  const seed = (account, grant) => ({ ...grant, userId: account.id, merchantId });
  const open = () => createTeamRepository(pool, auth, merchantId, clock, () => false);
  const writer = open();
  assert.ok(await writer.initialize([
    seed(owner, { permissions: [...original.permissions, extraPermission], manage: true, owner: true }),
    seed(manager, { ...original, manage: true }),
    seed(member, original),
  ]));

  const reader = open();
  const before = await reader.read();
  let current = before;
  const actor = createActorResolver(auth, () => ({
    memberships: current.memberships, products: [], requests: [], files: [],
    orders: [{ merchantId, id: order.id, status: "open" }],
  }));
  const oldSelection = actor.select(member.session, merchantId);
  const managerSelection = actor.select(manager.session, merchantId);
  assert.ok(oldSelection && managerSelection);
  assert.ok(actor.dispatch(member.session, oldSelection, order));

  assert.equal(await writer.change(before.revision, manager.session, member.id, outsideGrant), false);
  current = await reader.read();
  assert.deepEqual(current, before);
  assert.ok(actor.dispatch(member.session, oldSelection, order));

  now++;
  assert.equal(await writer.change(before.revision, manager.session, member.id, limited), true);
  current = await reader.read();
  const updated = current.memberships.find(entry => entry.userId === member.id);
  const initial = before.memberships.find(entry => entry.userId === member.id);
  assert.ok(initial?.membershipVersion && updated?.membershipVersion);
  assert.notEqual(updated.membershipVersion, initial.membershipVersion);
  assert.deepEqual(current, {
    revision: "1",
    memberships: before.memberships.map(entry => entry.userId === member.id
      ? { ...entry, permissions: limited.permissions, membershipVersion: updated.membershipVersion }
      : entry),
    audit: [{ action: "change", merchantId, actor: manager.id, target: member.id, at: now }],
  });
  assert.equal(actor.resolveSelection(member.session, oldSelection), null);
  assert.equal(actor.dispatch(member.session, oldSelection, metrics), null);
  assert.ok(actor.dispatch(manager.session, managerSelection, order));
  const limitedSelection = actor.select(member.session, merchantId);
  assert.ok(limitedSelection);
  assert.deepEqual(actor.dispatch(member.session, limitedSelection, metrics), { orderCount: 1 });
  assert.equal(actor.dispatch(member.session, limitedSelection, order), null);

  assert.equal(await writer.change(before.revision, manager.session, member.id, original), false);
  assert.deepEqual(await reader.read(), current);
  now++;
  assert.equal(await writer.change(current.revision, manager.session, member.id, original), true);
  current = await reader.read();
  assert.equal(actor.resolveSelection(member.session, oldSelection), null);
  assert.equal(actor.resolveSelection(member.session, limitedSelection), null);
  const restoredSelection = actor.select(member.session, merchantId);
  assert.ok(restoredSelection && actor.dispatch(member.session, restoredSelection, order));
});
