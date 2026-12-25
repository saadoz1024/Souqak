// Souqak's staff answer the requests of the stores for a model's time, on embedded PostgreSQL.
// Run with: node --test tests/staff-bookings.mjs. Two people at the same moment: tests/services-native.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { decideBooking, listBookings, modelTimes, requestBooking, staffBookingRoutes, staffBookings } from "../lib/server/bookings.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
const right = "staff.booking.decide";

test("staff answer the requests for a model", async t => {
  process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "1";
  t.after(() => { delete process.env.SOUQAK_SERVICES; delete process.env.SOUQAK_BOOKING; });
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, count, one } = app;
  const people = {};
  for (const name of ["owner", "other", "judge", "second", "both", "outsider"]) people[name] = await addAccount(app, `${name}@example.test`);
  await approveStore(app, "shop-one", people.owner);
  await approveStore(app, "shop-two", people.other);
  const vendor = await app.member(people.owner, "shop-one"), rival = await app.member(people.other, "shop-two");
  for (const name of ["judge", "second", "both"]) await db.query("INSERT INTO souqak.staff VALUES ($1,true,$2)", [people[name], [right]]);
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'shop-one',true,'{vendor.catalog.read}')", [people.both]);
  const judge = await app.staff(people.judge), second = await app.staff(people.second);
  await db.query(`INSERT INTO souqak.service_providers (id, kind, name, summary, listed, entered_by, checked_by, checked_at, agreed_on, agreement)
    VALUES ('model-a','model','{"ar":"موديل","en":""}','{"ar":"وصف","en":""}',true,'x','x',now(),'2026-12-01','Paper 7')`);
  // Far in the future, so that the test does not depend on the day it runs.
  await db.query(`INSERT INTO souqak.service_times (id, provider_id, starts_at, minutes)
    SELECT 't-' || n, 'model-a', timestamptz '2090-02-01T06:00:00Z' + n * interval '1 day', 90 FROM generate_series(1, 16) n`);
  const wish = async (who, n, more) => good(await requestBooking(who, "model-a", { key: randomUUID(), time: `t-${n}`, session: "ads", ...more }));
  const answer = (who, booking, action, reason, revision = booking.revision) => decideBooking(who, booking.id, { action, revision, ...(reason && { reason }) });
  const free = async n => good(await modelTimes(rival, "model-a", "2090-02")).days[n - 1].times[0].free;
  const mine = async id => good(await listBookings(vendor, { size: "50" })).items.find(item => item.id === id);
  let first;

  await t.test("the longest waiting stands first, with its store and with what the store wrote", async () => {
    first = await wish(vendor, 1, { notes: "White background" });
    const next = await wish(rival, 2);
    // The later one of the two asked first.
    await db.query("UPDATE souqak.service_bookings SET requested_at = requested_at - interval '1 day' WHERE id=$1", [next.id]);
    const seen = good(await staffBookings(judge, {}));
    assert.deepEqual([seen.items.map(item => item.id), seen.total, seen.page], [[next.id, first.id], 2, 1]);
    const { requestedAt, startsAt, ...row } = seen.items[1];
    assert.deepEqual(row, { id: first.id, provider: { id: "model-a", name: { ar: "موديل", en: "" } }, minutes: 90, session: "ads", notes: "White background",
      state: "waiting", revision: "1", decidedAt: null, reason: null, storeId: "shop-one", storeAr: "Shop shop-one", storeEn: "Shop shop-one",
      decidedBy: null, own: false, stopped: false });
    assert.deepEqual([new Date(startsAt).toISOString(), requestedAt === first.requestedAt], ["2090-02-02T06:00:00.000Z", true]);
    assert.deepEqual(good(await staffBookings(await app.staff(people.both), {})).items.map(item => item.own), [false, true], "somebody of the store sees that another one decides");
    assert.equal(good(await staffBookings(judge, { page: "2", size: "1" })).items[0].id, first.id);
    assert.deepEqual(why(await staffBookings(judge, { state: "x", page: "0" })), { state: "invalid", page: "invalid" });
  });

  await t.test("confirmed once: a second click is the same answer, and nobody else changes it", async () => {
    const done = good(await answer(judge, first, "confirm"));
    assert.deepEqual([done.state, done.revision, done.reason, done.decidedAt === null], ["confirmed", "2", null, false]);
    assert.deepEqual(good(await answer(judge, first, "confirm")), done);
    assert.equal(why(await answer(second, first, "confirm")), "stale", "the other one learns that it is answered");
    assert.equal(why(await answer(second, first, "decline", "No")), "stale");
    assert.equal(why(await answer(second, done, "decline", "No")), "closed");
    assert.equal(why(await answer(second, done, "confirm")), "closed");
    assert.deepEqual(await one("SELECT actor, booking_id, revision::int, changes FROM souqak.service_history WHERE action='confirm'"),
      { actor: people.judge, booking_id: first.id, revision: 2, changes: {} });
    assert.deepEqual([await free(1), (await mine(first.id)).state], [false, "confirmed"]);
    assert.equal(await count("souqak.notifications"), 0, "nobody is told: that is not decided");
  });

  await t.test("a confirmed one is cancelled with a reason, which the store reads, and the time is free again", async () => {
    const now = await mine(first.id);
    for (const reason of [undefined, "  "]) assert.deepEqual(why(await answer(second, now, "cancel", reason)), { reason: "required" });
    const done = good(await answer(second, now, "cancel", " The model is ill \r\n sorry "));
    assert.deepEqual([done.state, done.revision, done.reason], ["cancelled", "3", "The model is ill \n sorry"]);
    const read = await mine(first.id);
    assert.equal(read.reason, done.reason);
    for (const secret of [people.second, people.judge]) assert.ok(!JSON.stringify(read).includes(secret), "never who of Souqak answered");
    assert.equal(good(await staffBookings(judge, { state: "cancelled" })).items[0].decidedBy, people.second);
    assert.equal(await free(1), true);
    assert.equal((await wish(rival, 1)).state, "waiting", "another store may have it now");
  });

  await t.test("declined with a reason: from waiting only, and the same store may ask again", async () => {
    const booking = await wish(vendor, 3);
    assert.equal(why(await answer(judge, booking, "cancel", "x")), "closed", "nothing was confirmed yet");
    assert.deepEqual(why(await answer(judge, booking, "decline")), { reason: "required" });
    assert.deepEqual(why(await answer(judge, booking, "confirm", "Fine")), { reason: "not_supported" });
    const done = good(await answer(judge, booking, "decline", "Not this week"));
    assert.deepEqual(good(await answer(judge, booking, "decline", "Not this week")), done, "a second click");
    assert.equal(why(await answer(judge, booking, "decline", "Other words")), "stale");
    assert.equal(why(await answer(judge, done, "confirm")), "closed", "an answer is not turned round");
    assert.notEqual((await wish(vendor, 3)).id, booking.id);
  });

  await t.test("a past time is not confirmed any more, but it is still answered", async () => {
    const booking = await wish(vendor, 4);
    await db.query("UPDATE souqak.service_times SET starts_at='2020-01-01T06:00:00Z' WHERE id='t-4'");
    assert.equal(why(await answer(judge, booking, "confirm")), "expired");
    assert.equal(good(await answer(judge, booking, "decline", "Too late")).state, "declined");
  });

  await t.test("a model that was taken off keeps its requests, and staff answer them", async () => {
    const booking = await wish(vendor, 5);
    await db.query("UPDATE souqak.service_providers SET listed=false");
    assert.equal(why(await requestBooking(vendor, "model-a", { key: randomUUID(), time: "t-6", session: "ads" })), "missing");
    assert.equal(good(await answer(judge, booking, "confirm")).state, "confirmed");
    await db.query("UPDATE souqak.service_providers SET listed=true");
  });

  await t.test("nobody decides for a store they work for", async () => {
    const booking = await wish(vendor, 6);
    assert.equal(why(await answer(await app.staff(people.both), booking, "confirm")), "own");
    assert.equal((await mine(booking.id)).state, "waiting");
    good(await answer(judge, booking, "decline", "Another day"));
  });

  await t.test("five requests without an answer are enough for one store", async () => {
    // Waiting already: the one for the third day. A time that has passed holds nothing.
    assert.equal(await count("souqak.service_bookings", "merchant_id='shop-one' AND state='waiting'"), 1);
    const old = await wish(vendor, 7);
    await db.query("UPDATE souqak.service_times SET starts_at='2020-01-02T06:00:00Z' WHERE id='t-7'");
    const waiting = [];
    for (const n of [6, 8, 9, 10]) waiting.push(await wish(vendor, n));
    const key = randomUUID(), ask = () => requestBooking(vendor, "model-a", { key, time: "t-11", session: "ads" });
    assert.equal(why(await ask()), "too_many");
    assert.equal(await count("souqak.service_bookings", "time_id='t-11'"), 0);
    assert.equal((await wish(rival, 12)).state, "waiting", "another store is not stopped");
    good(await answer(judge, waiting[0], "confirm"));
    assert.equal(good(await ask()).state, "waiting", "an answer makes room");
    assert.equal(good(await ask()).state, "waiting", "a second click is not one more");
    assert.equal(why(await requestBooking(vendor, "model-a", { key: randomUUID(), time: "t-6", session: "ads" })), "too_many");
    good(await answer(judge, old, "decline", "Too late"));
  });

  await t.test("the limit is one setting, and the app cannot change it", async () => {
    const most = n => db.query("UPDATE souqak.booking_settings SET waiting_requests=$1", [n]);
    const ask = n => requestBooking(vendor, "model-a", { key: randomUUID(), time: `t-${n}`, session: "ads" });
    assert.equal(why(await ask(15)), "too_many", "five wait, as the part before left them");
    await most(6);
    assert.deepEqual([good(await ask(15)).state, why(await ask(16))], ["waiting", "too_many"]);
    await most(5);
    await assert.rejects(most(0), { code: "23514" });
    await assert.rejects(db.query("INSERT INTO souqak.booking_settings VALUES (false, 9)"), { code: "23514" }, "one row for everybody");
    for (const sql of ["SELECT * FROM souqak.booking_settings", "UPDATE souqak.booking_settings SET waiting_requests=99"])
      await assert.rejects(vendor.query(sql), { code: "42501" });
  });

  await t.test("a store that Souqak stopped gets no time while it is stopped, and the list says so", async () => {
    const waits = await wish(rival, 13), sure = good(await answer(judge, await wish(rival, 14), "confirm"));
    const marks = async () => Object.fromEntries(good(await staffBookings(judge, { size: "50" })).items.map(item => [item.storeId, item.stopped]));
    const open = active => db.query("UPDATE souqak.stores SET active=$1 WHERE id='shop-two'", [active]);
    assert.deepEqual(await marks(), { "shop-one": false, "shop-two": false });
    await open(false);
    assert.deepEqual(await marks(), { "shop-one": false, "shop-two": true });
    assert.equal(why(await answer(judge, waits, "confirm")), "store_stopped");
    assert.deepEqual(await one("SELECT state, revision::int FROM souqak.service_bookings WHERE id=$1", [waits.id]), { state: "waiting", revision: 1 });
    assert.equal(await count("souqak.service_history", `booking_id='${waits.id}'`), 0, "nothing happened, so nothing is written");
    assert.equal(good(await answer(judge, sure, "cancel", "The store is stopped")).state, "cancelled", "the model has the time back");
    await open(true);
    assert.equal(good(await answer(judge, waits, "confirm")).state, "confirmed", "open again");
  });

  await t.test("the right counts on the server and in the database, and a store never answers", async () => {
    const booking = good(await staffBookings(judge, {})).items.find(item => item.storeId === "shop-two");
    const steps = [who => staffBookings(who, {}), who => answer(who, booking, "confirm")];
    for (const step of steps) {
      assert.equal(why(await step(await app.staff(people.judge, ["staff.provider.write", "staff.provider.check"]))), "denied", "the server, before the database is asked");
      for (const id of [people.outsider, people.owner]) assert.equal(why(await step(await app.staff(id, [right]))), "denied", "the database");
    }
    for (const id of ["nobody", "A b"]) assert.equal(why(await decideBooking(judge, id, { action: "confirm", revision: "1" })), "missing");
    assert.deepEqual(why(await decideBooking(judge, booking.id, {})), { action: "required", revision: "required" });
    assert.deepEqual(why(await decideBooking(judge, booking.id, { action: "pay", revision: "0" })), { action: "invalid", revision: "invalid" });
    await assert.rejects(judge.query("SELECT * FROM souqak.service_bookings"), { code: "42501" });
    // By hand neither: an answer has somebody who gave it, and a reason when the store loses the time.
    for (const set of ["state='confirmed'", "state='declined', decided_by='x', decided_at=now(), reason=NULL", "state='sold', decided_by='x', decided_at=now()"])
      await assert.rejects(db.query(`UPDATE souqak.service_bookings SET ${set} WHERE id=$1`, [booking.id]), { code: "23514" }, set);
  });

  await t.test("with the services closed no name and no time leaves, and the store still reads its own requests", async () => {
    process.env.SOUQAK_SERVICES = "0";
    assert.equal(why(await modelTimes(vendor, "model-a", "2090-02")), "services_closed");
    assert.equal(why(await requestBooking(vendor, "model-a", { key: randomUUID(), time: "t-1", session: "ads" })), "services_closed");
    assert.ok(good(await listBookings(vendor, {})).total > 0);
    process.env.SOUQAK_SERVICES = "1";
  });

  await t.test("the routes, also while the stores are still closed", async () => {
    process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "0";
    const parts = who => ({ origin: "http://127.0.0.1:3000", who: { staff: async () => who } });
    const said = async (body, id, search = "", from = parts(judge)) => {
      const response = await staffBookingRoutes(from, new Request(`http://127.0.0.1:3000/x${search}`, { method: body ? "POST" : "GET",
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) }), id);
      return [response.status, (await response.json().catch(() => null))?.error ?? null];
    };
    const [booking] = good(await staffBookings(judge, {})).items;
    assert.deepEqual([await said(null, undefined, "?state=waiting&page=1&size=6"), await said(null, undefined, "?x=1")], [[200, null], [400, "invalid"]]);
    assert.deepEqual([await said({ action: "confirm" }), await said(null, booking.id)], [[405, "method"], [405, "method"]]);
    assert.deepEqual([await said({ action: "confirm", revision: "7" }, booking.id), await said({ action: "decline", revision: "1", reason: "No", x: 1 }, booking.id)],
      [[409, "stale"], [400, "invalid"]]);
    assert.deepEqual(await said({ action: "decline", revision: booking.revision, reason: "Another day" }, booking.id), [200, null]);
    assert.deepEqual([await said(null, undefined, "", parts(null)), (await said(null, undefined, "", null))[0]], [[401, "signed_out"], 404]);
    process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "1";
  });
});
