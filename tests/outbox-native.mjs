// Two senders at the same moment, each with its own connection. The embedded database has one connection
// and cannot show this. Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/outbox-native.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { createOutbox } from "../lib/server/outbox.ts";
import { startServer } from "./fixtures/native-server.mjs";

test("four senders at once send each of 99 notices once", { timeout: 90_000 }, async t => {
  const { admin, connection } = await startServer(t);
  await admin(`CREATE ROLE souqak_worker LOGIN PASSWORD '${connection.password}' IN ROLE sq_worker`);
  await admin(`INSERT INTO souqak.identities (user_id) SELECT 'buyer' || n FROM generate_series(1, 99) n`);
  await admin(`UPDATE souqak.shopper_profiles SET phone = '+9665' || lpad(substr(account_id, 6), 8, '0')
    WHERE account_id LIKE 'buyer%'`);
  await admin("UPDATE souqak.notification_kinds SET sms = true, push = false");
  await admin(`SELECT souqak.notify('account.password.changed', user_id, person => user_id)
    FROM souqak.identities WHERE user_id LIKE 'buyer%'`);
  const pools = Array.from({ length: 4 }, () => new pg.Pool({ ...connection, user: "souqak_worker", max: 1 }));
  const phones = [];
  const sms = { send: async phone => { phones.push(phone); } };
  let rounds;
  try {
    await Promise.all(pools.map(pool => pool.query("SELECT 1"))); // So that all four start together.
    rounds = await Promise.all(pools.map(pool =>
      createOutbox({ query: (sql, values) => pool.query(sql, values), mail: null, sms, smsPerDay: 10 }).sendDue({ most: 1000 })));
  } finally {
    await Promise.all(pools.map(pool => pool.end())); // Before the server stops.
  }
  assert.ok(rounds.every(round => round.sent > 0), "all four worked");
  assert.equal(phones.length, 99);
  assert.equal(new Set(phones).size, 99);
  assert.deepEqual(await admin("SELECT state, count(*)::int FROM souqak.simulated_outbox WHERE channel='sms' GROUP BY state"),
    [{ state: "sent", count: 99 }]);
});
