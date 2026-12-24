// Two people of the team decide at the same moment, on a real PostgreSQL 17. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/staff-applications-native.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { startServer } from "./fixtures/native-server.mjs";
import { addTeam } from "./fixtures/staff-people.mjs";

const rounds = 10;

test("deciding at the same moment", { timeout: 120_000 }, async t => {
  const { db, admin } = await startServer(t), people = {};
  const team = await addTeam({ database: db, people, as: (_user, sql, values) => admin(sql, values),
    async addPerson(name) {
      const accountId = name.toLowerCase();
      await admin("INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [accountId]);
      return people[name] = { accountId };
    } });
  const count = async (one, action) => (await team.lines(one.id, action)).length;

  await t.test(`two people accept, ${rounds} times: one store, and the other one is told`, async () => {
    for (let round = 0; round < rounds; round++) {
      const one = await team.apply("race-" + round);
      const answers = await Promise.all(["teamOne", "teamTwo"].map(name => team.decide(name, one, "approve")));
      assert.deepEqual(answers.map(answer => answer.ok ? "ok" : answer.code).sort(), ["ok", "stale"]);
      assert.deepEqual([await team.stores(one.link), await count(one, "approve")], [1, 1]);
    }
  });
  await t.test(`the same person twice, ${rounds} times: both are answered, one store`, async () => {
    for (let round = 0; round < rounds; round++) {
      const one = await team.apply("double-" + round);
      const answers = await Promise.all([1, 2].map(() => team.decide("teamOne", one, "approve")));
      assert.deepEqual(answers.map(answer => answer.ok), [true, true]);
      assert.deepEqual([await team.stores(one.link), await count(one, "approve")], [1, 1]);
    }
  });
  await t.test(`one accepts while the other refuses, ${rounds} times: only one of them counts`, async () => {
    for (let round = 0; round < rounds; round++) {
      const one = await team.apply("mixed-" + round);
      const [yes, no] = await Promise.all([team.decide("teamOne", one, "approve"), team.decide("teamTwo", one, "refuse", "no")]);
      assert.notEqual(yes.ok, no.ok);
      assert.deepEqual([await team.stores(one.link), await count(one, "approve"), await count(one, "refuse")], yes.ok ? [1, 1, 0] : [0, 0, 1]);
    }
  });
});
