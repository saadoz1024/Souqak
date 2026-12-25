// Two people at the same moment, on a real PostgreSQL 17: the same time of a model, the answer to a request, the times that
// staff enter or take off, the limit of five, and the commission of one store.
// Synthetic data only.
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/services-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { readAffiliates, saveAffiliateRate } from "../lib/server/affiliates.ts";
import { decideBooking, requestBooking } from "../lib/server/bookings.ts";
import { addTimes, removeTime } from "../lib/server/providers.ts";
import { startServer } from "./fixtures/native-server.mjs";

const permissions = ["vendor.affiliate.read", "vendor.affiliate.write", "vendor.booking.request"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const rounds = 20;

test("booking and commission, two at the same moment", { timeout: 120_000 }, async t => {
  process.env.SOUQAK_BOOKING = process.env.SOUQAK_SERVICES = process.env.SOUQAK_AFFILIATES = "1";
  t.after(() => { delete process.env.SOUQAK_BOOKING; delete process.env.SOUQAK_SERVICES; delete process.env.SOUQAK_AFFILIATES; });
  const { a, b, db, admin } = await startServer(t);
  await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ('one',true,'vendor','One'), ('two',true,'vendor','Two'), ('three',true,'vendor','Three')");
  // Whoever answers for Souqak does not work for the store that asks, so the store "three" has another person.
  const c = { id: "person-c" };
  await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [c.id]);
  for (const [who, store] of [[a, "one"], [b, "one"], [b, "two"], [c, "three"]])
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [who.id, store, permissions]);
  const member = (person, store) => ({ accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values) });
  const granted = ["staff.provider.write", "staff.booking.decide"];
  for (const who of [a, b]) await admin("INSERT INTO souqak.staff VALUES ($1,true,$2)", [who.id, granted]);
  const staff = person => ({ accountId: person.id, granted, query: (sql, values) => db.query({ personId: person.id }, sql, values) });
  await admin(`INSERT INTO souqak.service_providers (id, kind, name, summary, listed, entered_by, checked_by, checked_at, agreed_on, agreement)
    VALUES ('model-a','model','{"ar":"م","en":"M"}','{"ar":"م","en":"M"}',true,'x','x',now(),'2026-12-01','Paper 7')`);
  await admin(`INSERT INTO souqak.service_times (id, provider_id, starts_at, minutes)
    SELECT 't-' || n, 'model-a', now() + n * interval '1 day', 60 FROM generate_series(1, ${5 * rounds}) n`);
  /** So that the limit of five does not stop the next round. */
  const answered = () => admin("UPDATE souqak.service_bookings SET state='declined', decided_by='x', decided_at=now(), reason='x' WHERE state='waiting'");
  /** Both start together, each one first in half of the rounds. */
  const together = (round, ...steps) => Promise.all((round % 2 ? steps : steps.toReversed()).map(step => step()));
  const codes = answers => answers.map(answer => answer.ok ? "ok" : answer.code).sort();
  const form = n => ({ key: randomUUID(), time: `t-${n}`, session: "ads" });

  await t.test(`two stores ask for the same time, ${rounds} times: one gets it`, async () => {
    for (let n = 1; n <= rounds; n++)
      assert.deepEqual(codes(await together(n, () => requestBooking(member(a, "one"), "model-a", form(n)),
        () => requestBooking(member(b, "two"), "model-a", form(n)))), ["ok", "taken"], String(await answered()));
    const stores = await admin("SELECT DISTINCT merchant_id FROM souqak.service_bookings");
    t.diagnostic(`${stores.length} stores were first at least once`);
  });

  await t.test(`two people of one store ask for the same time, ${rounds} times: one gets it`, async () => {
    for (let n = rounds + 1; n <= 2 * rounds; n++)
      assert.deepEqual(codes(await together(n, () => requestBooking(member(a, "one"), "model-a", form(n)),
        () => requestBooking(member(b, "one"), "model-a", form(n)))), ["ok", "taken"], String(await answered()));
  });

  await t.test(`a double click, ${rounds} times: one request, and both clicks get it`, async () => {
    for (let n = 2 * rounds + 1; n <= 3 * rounds; n++) {
      const click = form(n), who = member(a, "one");
      const [one, two] = await together(n, () => requestBooking(who, "model-a", click), () => requestBooking(who, "model-a", click));
      assert.equal(good(one).id, good(two).id);
      await answered();
    }
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.service_bookings"))[0].n, 3 * rounds);
  });

  await t.test(`two of one store, with four requests waiting: only one more goes in, ${rounds / 4} times`, async () => {
    for (let n = 0; n < rounds / 4; n++) {
      const at = 3 * rounds + 6 * n;
      for (let k = 1; k <= 4; k++) good(await requestBooking(member(a, "one"), "model-a", form(at + k)));
      assert.deepEqual(codes(await together(n, () => requestBooking(member(a, "one"), "model-a", form(at + 5)),
        () => requestBooking(member(b, "one"), "model-a", form(at + 6)))), ["ok", "too_many"]);
      await answered();
    }
  });

  await t.test(`two of the staff answer the same request, ${rounds / 4} times: one answer stands`, async () => {
    for (let n = 1; n <= rounds / 4; n++) {
      const { id, revision } = good(await requestBooking(member(c, "three"), "model-a", form(4 * rounds + 10 + n)));
      assert.deepEqual(codes(await together(n, () => decideBooking(staff(a), id, { action: "confirm", revision }),
        () => decideBooking(staff(b), id, { action: "decline", revision, reason: "No" }))), ["ok", "stale"]);
    }
  });

  await t.test(`two of the staff enter times that overlap, ${rounds} times: one goes in`, async () => {
    for (let n = 1; n <= rounds; n++) {
      const enter = (who, time) => addTimes(staff(who), "model-a", [{ date: `2090-01-${String(n).padStart(2, "0")}`, time, minutes: 60 }]);
      assert.deepEqual(codes(await together(n, () => enter(a, "09:00"), () => enter(b, "09:30"))), ["ok", "taken"]);
    }
  });

  await t.test("one takes a time off while another enters the very same time: both go through, 3 times", async () => {
    const waiting = async n => { while ((await admin("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted"))[0].n < n) await delay(5); };
    for (let n = 1; n <= 3; n++) {
      const same = [{ date: `2090-02-0${n}`, time: "09:00", minutes: 60 }];
      good(await addTimes(staff(a), "model-a", same));
      const [{ id }] = await admin("SELECT id FROM souqak.service_times ORDER BY starts_at DESC LIMIT 1");
      // Somebody else has the model just now, so both wait: the one who enters is first, and the other one already holds the old time.
      await admin("BEGIN");
      await admin("SELECT FROM souqak.service_providers WHERE id='model-a' FOR UPDATE");
      const enter = addTimes(staff(b), "model-a", same);
      await waiting(1);
      const take = removeTime(staff(a), "model-a", id);
      await waiting(2);
      await admin("COMMIT");
      assert.deepEqual([good(await enter), good(await take)], [{ added: 1 }, { removed: true }]);
    }
  });

  await t.test(`two people save another commission, ${rounds} times: one wins, the other sees a conflict`, async () => {
    for (let n = 1; n <= rounds; n++) {
      // The first round is the store's first commission, when there is no row yet.
      const { revision } = good(await readAffiliates(member(a, "one")));
      const answers = await together(n, () => saveAffiliateRate(member(a, "one"), 5 + n % 2, revision),
        () => saveAffiliateRate(member(b, "one"), 10 + n % 2, revision));
      assert.deepEqual(codes(answers), ["ok", "stale"]);
      const now = good(await readAffiliates(member(a, "one")));
      assert.deepEqual([now.rate, now.revision], [answers.find(answer => answer.ok).value.rate, String(n)]);
    }
  });
});
