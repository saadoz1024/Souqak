// Two members of one store ask for the same money at the same moment. The embedded database has one
// connection and cannot show this. Synthetic data only.
//
// Starts its own disposable PostgreSQL 17, so it runs on GitHub's machine and not on the demo PC:
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/money-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { nameOwners } from "./fixtures/team-people.mjs";
import { startServer } from "./fixtures/native-server.mjs";

test("two withdrawals of the same money", { timeout: 120_000 }, async t => {
  const { a, db, admin } = await startServer(t);
  const one = async (sql, values) => (await admin(sql, values))[0];
  // The owner of shop-a on two devices. The password step has its own tests.
  await admin(`CREATE OR REPLACE FUNCTION souqak.password_confirmed(step text) RETURNS boolean
    LANGUAGE sql STABLE AS 'SELECT true'`);
  const rights = ["vendor.money.read", "vendor.money.withdraw"];
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[] WHERE user_id=$2", [rights, a.id]);
  await nameOwners(admin, { "shop-a": [a.id] });
  await admin(`INSERT INTO money.destinations VALUES ('shop-a','Main','Example Bank','4821',1)`);
  await admin(`WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
      VALUES ('test','withdrawal_cancelled','shop-a',gen_random_uuid(),1000,now(),'test') RETURNING id)
    INSERT INTO money.entries SELECT id, l.account, l.amount FROM made,
      (VALUES ('store',1000),('bank',-1000)) l(account, amount)`);

  const owner = { personId: a.id, businessId: "shop-a" };
  const withdraw = async (query, amount) =>
    (await query("SELECT souqak.money_withdraw($1,$2) AS answer", [randomUUID(), amount])).rows[0].answer.outcome;
  const balance = async () => Number((await one(
    "SELECT money.available('shop-a') AS available")).available);

  await t.test("the second one waits for the first and reads what it took", async () => {
    let finish, done;
    const mayEnd = new Promise(resolve => { finish = resolve; });
    const worked = new Promise((resolve, reject) => {
      done = db.transaction(owner, async query => {
        resolve(await withdraw(query, 700));
        await mayEnd;
      });
      done.catch(reject);
    });
    assert.equal(await worked, "ok");
    let settled = false;
    const waiting = db.transaction(owner, query => withdraw(query, 700)).finally(() => { settled = true; });
    waiting.catch(() => {});
    let blocked = false;
    try {
      for (let tries = 0; tries < 80 && !blocked && !settled; tries++) {
        blocked = (await one(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE usename='souqak_app' AND wait_event_type='Lock'`)).n > 0;
        if (!blocked) await delay(20);
      }
    } finally {
      finish();
    }
    await done;
    assert.equal(await waiting, "too_much");
    assert.ok(blocked, "the second one must wait for the first");
    assert.equal(await balance(), 300);
  });

  await t.test("25 times at once: never more than there is", async () => {
    for (let round = 0; round < 25; round++) {
      // Put back what is there to 1000.
      await admin(`WITH made AS (INSERT INTO money.events (key,kind,merchant_id,withdrawal_id,gross_minor,occurred_at,actor)
          SELECT 'round-' || $1, 'withdrawal_cancelled','shop-a',gen_random_uuid(), 1000 - money.available('shop-a'),
            now(),'test' WHERE money.available('shop-a') < 1000 RETURNING id, gross_minor)
        INSERT INTO money.entries SELECT id, l.account, l.sign * gross_minor FROM made,
          (VALUES ('store',1),('bank',-1)) l(account, sign)`, [round]);
      const answers = await Promise.all([1, 2].map(() => db.transaction(owner, query => withdraw(query, 600))));
      assert.deepEqual(answers.sort(), ["ok", "too_much"], "round " + round);
      assert.equal(await balance(), 400);
    }
  });
});
