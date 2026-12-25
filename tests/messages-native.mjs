// Two messages at the same moment. The embedded database has one connection and cannot show this.
// Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/messages-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { startServer } from "./fixtures/native-server.mjs";

// `a` works at shop-a, `b` shops there.
test("messages at the same moment", { timeout: 120_000 }, async t => {
  const { a, b, db, admin } = await startServer(t);
  await admin(`UPDATE souqak.memberships SET permissions = permissions
    || ARRAY['business.message.read','business.message.send'] WHERE user_id = $1`, [a.id]);
  const buyer = { personId: b.id };
  const store = { personId: a.id, businessId: "shop-a" };
  const ask = (identity, call, values) => db.transaction(identity, async query =>
    (await query(`SELECT messaging.${call} AS answer`, values)).rows[0].answer);
  const start = (key, text) => ask(buyer, "start_conversation('product','shop-a-cup',$1,$2,'{}')", [key, text]);
  const send = (identity, id, key, text) => ask(identity, "send_message($1,$2,$3,'{}')", [id, key, text]);
  const count = async table => (await admin(`SELECT count(*)::int AS n FROM ${table}`))[0].n;
  let conversation;

  await t.test("two first messages at once make one conversation with both", async () => {
    const answers = await Promise.all([start(randomUUID(), "one"), start(randomUUID(), "two")]);
    assert.deepEqual(answers.map(x => x.outcome), ["ok", "ok"]);
    assert.equal(answers[0].conversation, answers[1].conversation);
    assert.deepEqual(answers.map(x => x.message.number).sort(), [1, 2]);
    assert.deepEqual([await count("messaging.conversations"), await count("messaging.messages")], [1, 2]);
    conversation = answers[0].conversation;
  });

  await t.test("the same key on two connections sends once", async () => {
    for (let round = 0; round < 10; round++) {
      const key = randomUUID();
      const answers = await Promise.all([1, 2].map(() => send(buyer, conversation, key, "once " + round)));
      assert.deepEqual(answers.map(x => x.outcome), ["ok", "ok"]);
      assert.deepEqual(answers.map(x => x.repeated).sort(), [false, true]);
    }
    assert.equal(await count("messaging.messages"), 12);
  });

  await t.test("20 messages at once leave no gap, and both counters agree with them", async () => {
    const answers = await Promise.all(Array.from({ length: 20 },
      (_, i) => send(i % 2 ? store : buyer, conversation, randomUUID(), "burst " + i)));
    assert.deepEqual(answers.map(x => x.message.number).sort((x, y) => x - y),
      Array.from({ length: 20 }, (_, i) => 13 + i));
    const [wrong] = await admin(`SELECT count(*)::int AS n FROM messaging.messages m WHERE m.asked <>
      (SELECT count(*) FROM messaging.messages x WHERE x.conversation_id = m.conversation_id
        AND x.number <= m.number AND x.by_asker)`);
    assert.equal(wrong.n, 0);
    assert.equal((await ask(store, "count_unread()", [])).messages, 22);
  });

  await t.test("a removal and a send at once: the send is saved before it, or refused", async () => {
    for (let round = 0; round < 10; round++) {
      await admin("UPDATE souqak.memberships SET active = true WHERE user_id = $1", [a.id]);
      const [answer] = await Promise.all([send(store, conversation, randomUUID(), "late " + round),
        admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1", [a.id])]);
      assert.ok(["ok", "denied"].includes(answer.outcome), answer.outcome);
      assert.equal((await send(store, conversation, randomUUID(), "after")).outcome, "denied");
    }
  });
});
