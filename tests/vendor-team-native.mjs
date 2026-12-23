// Two people change the team of a store at the same moment, on a real PostgreSQL 17. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/vendor-team-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { acceptInvitation, addPerson, changePerson, listTeam } from "../lib/server/vendor-team.ts";
import { startServer } from "./fixtures/native-server.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const rounds = 20;

test("the team of a store, two at the same moment", { timeout: 180_000 }, async t => {
  const { db, admin } = await startServer(t);
  const app = { db: { query: admin } };
  const ids = {};
  for (const name of ["owner", "one", "two"]) ids[name] = await addAccount(app, `${name}@example.test`);
  await approveStore(app, "team-shop", ids.owner);
  const [{ permissions }] = await admin("SELECT permissions FROM souqak.memberships WHERE merchant_id='team-shop'");
  const person = name => ({ accountId: ids[name], query: (sql, values) => db.query({ personId: ids[name] }, sql, values) });
  // The server believes every right is there, so that the database alone decides.
  const member = name => ({ accountId: ids[name], merchantId: "team-shop",
    memberships: [{ userId: ids[name], merchantId: "team-shop", active: true, permissions }],
    query: (sql, values) => db.query({ personId: ids[name], businessId: "team-shop" }, sql, values) });
  const owner = member("owner");
  const see = async name => good(await listTeam(owner, { search: `${name}@` })).people[0];
  const add = async (name, role) => good(await addPerson(owner, { key: randomUUID(), name, email: `${name}@example.test`, role, status: "active" })).person;
  const remove = async name => { const { id, revision } = await see(name); good(await changePerson(owner, id, { action: "remove", revision })); };
  const held = async name => (await admin("SELECT active, permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='team-shop'", [ids[name]]))[0];
  /** Both start together, each one first in half of the rounds. */
  const together = async (round, ...steps) => {
    const answers = await Promise.all((round % 2 ? steps : steps.toReversed()).map(step => step()));
    return round % 2 ? answers : answers.toReversed();
  };
  /** The three places agree, and the record counts its events. */
  const whole = async () => assert.deepEqual(await admin(`SELECT p.account_id FROM team_private.people p
      JOIN team_private.state s USING (merchant_id)
      LEFT JOIN souqak.memberships m ON m.user_id=p.account_id AND m.merchant_id=p.merchant_id AND m.active
      WHERE p.account_id IS NOT NULL AND ((p.state='active') <> (m.user_id IS NOT NULL)
        OR (p.state='active') <> EXISTS (SELECT FROM jsonb_array_elements(s.payload->'members') AS e(x) WHERE x->>0=p.account_id)
        OR jsonb_array_length(s.payload->'events') <> s.revision)`), []);

  await t.test(`cancelling against accepting, ${rounds} times: never a right without a place`, async () => {
    let joined = 0;
    for (let round = 1; round <= rounds; round++) {
      const { id, revision } = await add("one", "orders");
      const [cancelled, accepted] = await together(round, () => changePerson(owner, id, { action: "remove", revision }),
        () => acceptInvitation(person("one"), id));
      if (accepted.ok) {
        joined++;
        assert.equal(cancelled.code, "stale", "the owner sees that the person has joined");
        assert.equal((await held("one")).active, true);
        await remove("one");
      } else assert.deepEqual([accepted.code, cancelled.ok], ["missing", true]);
      assert.notEqual((await held("one"))?.active, true);
      await whole();
    }
    t.diagnostic(`${joined} times the person was first`);
  });

  await t.test(`accepting twice, ${rounds} times: one place, one event`, async () => {
    for (let round = 1; round <= rounds; round++) {
      const { id } = await add("one", "orders");
      const events = async () => (await admin("SELECT revision::int AS n FROM team_private.state WHERE merchant_id='team-shop'"))[0].n;
      const before = await events();
      const answers = await together(round, () => acceptInvitation(person("one"), id), () => acceptInvitation(person("one"), id));
      assert.deepEqual(answers.map(good), Array(2).fill({ store: "team-shop", status: "active" }));
      assert.equal(await events(), before + 1);
      await whole();
      await remove("one");
    }
  });

  await t.test(`two managers stop each other, ${rounds} times: exactly one of them does`, async () => {
    for (const name of ["one", "two"]) good(await acceptInvitation(person(name), (await add(name, "manager")).id));
    for (let round = 1; round <= rounds; round++) {
      const [one, two] = [await see("one"), await see("two")];
      const answers = await together(round, () => changePerson(member("one"), two.id, { action: "stop", revision: two.revision }),
        () => changePerson(member("two"), one.id, { action: "stop", revision: one.revision }));
      assert.deepEqual(answers.map(({ ok }) => ok).sort(), [false, true]);
      assert.equal(answers.find(({ ok }) => !ok).code, "denied", "the right was gone before the turn came");
      await whole();
      for (const name of ["one", "two"]) {
        const { id, revision, status } = await see(name);
        if (status === "inactive") good(await changePerson(owner, id, { action: "start", revision }));
      }
    }
  });

  await t.test(`a manager saves a setting while the owner stops them, ${rounds} times: neither waits for the other`, async () => {
    // What every change of a store does first.
    const save = who => who.query("SELECT souqak.may_change_store('team-shop','vendor.store.write') AS yes");
    await admin("GRANT EXECUTE ON FUNCTION souqak.may_change_store(text,text) TO sq_app");
    for (let round = 1; round <= rounds; round++) {
      const { id, revision } = await see("one");
      const [saved, stopped] = await together(round, () => save(member("one")),
        () => changePerson(owner, id, { action: "stop", revision }));
      assert.equal(typeof saved.rows[0].yes, "boolean");
      good(await changePerson(owner, id, { action: "start", revision: good(stopped).person.revision }));
    }
    await admin("REVOKE EXECUTE ON FUNCTION souqak.may_change_store(text,text) FROM sq_app");
  });

  await t.test(`the giver loses a right while the person accepts, ${rounds} times: nobody ends with more than was held`, async () => {
    await remove("two");
    let late = 0;
    for (let round = 1; round <= rounds; round++) {
      const giver = await see("one");
      const { person: invited } = good(await addPerson(member("one"), { key: randomUUID(), name: "two", email: "two@example.test", role: "orders", status: "active" }));
      const [taken, accepted] = await together(round,
        () => changePerson(owner, giver.id, { action: "rights", revision: giver.revision, permissions: ["vendor.team.invite"] }),
        () => acceptInvitation(person("two"), invited.id));
      good(taken);
      if (accepted.ok) assert.equal((await held("two")).active, true); // Given while it was still held.
      else { late++; assert.equal(accepted.code, "expired"); assert.notEqual((await held("two"))?.active, true); }
      await whole();
      await remove("two");
      good(await changePerson(owner, giver.id, { action: "edit", revision: (await see("one")).revision, name: "one", role: "assistant" }));
      good(await changePerson(owner, giver.id, { action: "edit", revision: (await see("one")).revision, name: "one", role: "manager" }));
    }
    t.diagnostic(`${late} times the right was gone first`);
  });

  await t.test(`the same address twice, ${rounds} times: one place`, async () => {
    for (let round = 1; round <= rounds; round++) {
      const email = `r${round}@example.test`, form = { name: "r", email, role: "support", status: "active" };
      const answers = await together(round, () => addPerson(owner, { ...form, key: randomUUID() }), () => addPerson(member("one"), { ...form, key: randomUUID() }));
      assert.deepEqual(answers.map(({ ok }) => ok).sort(), [false, true]);
      assert.equal(answers.find(({ ok }) => !ok).code, "taken");
    }
  });
});
