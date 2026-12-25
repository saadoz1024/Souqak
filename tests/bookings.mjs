// A vendor asks for a time with a model, on embedded PostgreSQL. Run with: node --test tests/bookings.mjs
// Two stores at the same moment: tests/services-native.mjs. The answers of Souqak's staff: tests/staff-bookings.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { bookings, listBookings, modelBooking, modelTimes, requestBooking } from "../lib/server/bookings.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };

test("booking a model", async t => {
  process.env.SOUQAK_BOOKING = process.env.SOUQAK_SERVICES = "1";
  t.after(() => { delete process.env.SOUQAK_BOOKING; delete process.env.SOUQAK_SERVICES; });
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, count } = app;
  const owner = await addAccount(app, "owner@example.test"), other = await addAccount(app, "other@example.test");
  await approveStore(app, "shop-one", owner);
  await approveStore(app, "shop-two", other);
  const vendor = await app.member(owner, "shop-one"), second = await app.member(other, "shop-two");
  const name = { ar: "موديل", en: "Example Model" };
  for (const [id, kind, listed] of [["model-a", "model", true], ["model-b", "model", true], ["model-hidden", "model", false], ["company-a", "company", true]])
    await db.query(`INSERT INTO souqak.service_providers (id,kind,name,summary,listed,entered_by,checked_by,checked_at,agreed_on,agreement)
      VALUES ($1,$2,$3,$3,$4,'x','x',now(),'2026-12-01','Paper 7')`, [id, kind, name, listed]);
  // Far in the future, so that the test does not depend on the day it runs. 21:00 UTC is already the next day in Riyadh.
  const times = { early: ["model-a", "2090-01-31T20:59:00Z"], midnight: ["model-a", "2090-01-31T21:00:00Z"], morning: ["model-a", "2090-02-18T06:00:00Z"],
    noon: ["model-a", "2090-02-18T09:00:00Z"], last: ["model-a", "2090-02-28T20:59:00Z"], next: ["model-a", "2090-02-28T21:00:00Z"],
    past: ["model-a", "2020-02-18T06:00:00Z"], strange: ["model-b", "2090-02-18T06:00:00Z"], hidden: ["model-hidden", "2090-02-18T06:00:00Z"],
    company: ["company-a", "2090-02-18T06:00:00Z"] };
  for (const [id, [model, at]] of Object.entries(times)) await db.query("INSERT INTO souqak.service_times (id,provider_id,starts_at,minutes) VALUES ($1,$2,$3,60)", [id, model, at]);
  const form = more => ({ key: randomUUID(), time: "morning", session: "products", ...more });

  await t.test("a month in Riyadh, with its days in order and without past times", async () => {
    const seen = good(await modelTimes(vendor, "model-a", "2090-02"));
    assert.deepEqual([seen.month, seen.timeZone], ["2090-02", "Asia/Riyadh"]);
    assert.deepEqual(seen.days.map(day => [day.date, day.times.map(one => [one.id, one.time, one.free])]), [
      ["2090-02-01", [["midnight", "00:00", true]]], ["2090-02-18", [["morning", "09:00", true], ["noon", "12:00", true]]],
      ["2090-02-28", [["last", "23:59", true]]]]);
    assert.equal(new Date(seen.days[1].times[0].startsAt).toISOString(), "2090-02-18T06:00:00.000Z");
    assert.equal(seen.days[1].times[0].minutes, 60);
    assert.deepEqual(good(await modelTimes(vendor, "model-a", "2020-02")).days, []);
    for (const month of ["2090-13", "2090-2", "", "x"]) assert.deepEqual(why(await modelTimes(vendor, "model-a", month)), { month: "invalid" });
    assert.deepEqual(why(await modelTimes(vendor, "model-a", undefined)), { month: "required" });
    for (const id of ["model-hidden", "company-a", "nobody", undefined]) assert.equal(why(await modelTimes(vendor, id, "2090-02")), "missing", String(id));
  });

  const first = form({ notes: "  White background \r\n please " });
  await t.test("a request waits, and a second click asks for nothing new", async () => {
    const booking = good(await requestBooking(vendor, "model-a", first));
    assert.deepEqual({ ...booking, id: "", startsAt: "", requestedAt: "" }, { id: "", provider: { id: "model-a", name }, startsAt: "",
      minutes: 60, session: "products", notes: "White background \n please", state: "waiting", requestedAt: "", revision: "1", decidedAt: null, reason: null });
    assert.deepEqual(good(await requestBooking(vendor, "model-a", first)), booking);
    assert.equal(await count("souqak.service_bookings"), 1);
    assert.equal(await count("souqak.setting_history", `subject='booking' AND actor='${owner}' AND changes::text NOT LIKE '%background%'`), 1);
    assert.equal(why(await requestBooking(vendor, "model-a", { ...first, session: "ads" })), "reused");
    // The time that was asked for stays in the list, not free.
    assert.deepEqual(good(await modelTimes(second, "model-a", "2090-02")).days[1].times.map(one => one.free), [false, true]);
  });

  await t.test("a time belongs to one request only, for the same store too", async () => {
    for (const who of [vendor, second]) assert.equal(why(await requestBooking(who, "model-a", form())), "taken");
    assert.equal(await count("souqak.service_bookings"), 1);
    // The key of another store means nothing here.
    assert.equal(good(await requestBooking(second, "model-a", form({ key: first.key, time: "noon" }))).notes, null);
  });

  await t.test("a past time, a time of somebody else and a hidden model cannot be asked for", async () => {
    for (const [model, time] of [["model-a", "past"], ["model-a", "strange"], ["model-a", "nothing"], ["model-hidden", "hidden"], ["company-a", "company"], ["A b", "last"]])
      assert.equal(why(await requestBooking(vendor, model, form({ time }))), "missing", `${model} ${time}`);
    assert.deepEqual(why(await requestBooking(vendor, "model-a", {})), { key: "required", time: "required", session: "required" });
    assert.deepEqual(why(await requestBooking(vendor, "model-a", { key: "1", time: "A b", session: "party", notes: "x".repeat(1001), price: 5 })),
      { key: "invalid", time: "invalid", session: "invalid", notes: "too_long", price: "not_supported" });
    assert.equal(await count("souqak.service_bookings"), 2);
  });

  await t.test("a store sees its own requests only, the newest first", async () => {
    good(await requestBooking(vendor, "model-a", form({ time: "last" })));
    const seen = good(await listBookings(vendor, {}));
    assert.deepEqual([seen.items.map(one => one.notes), seen.total], [[null, "White background \n please"], 2]);
    const page = good(await listBookings(vendor, { page: "2", size: "1" }));
    assert.deepEqual([page.items.length, page.items[0].notes, page.total], [1, "White background \n please", 2]);
    assert.equal(good(await listBookings(second, {})).total, 1);
    assert.deepEqual(why(await listBookings(vendor, { page: "0" })), { page: "invalid" });
  });

  await t.test("a store never confirms, in the database either", async () => {
    const { id } = good(await listBookings(vendor, {})).items[0];
    for (const step of ["confirm", "cancel"])
      assert.deepEqual((await vendor.query("SELECT service_private.decide_booking($1,1,$2,'x') AS answer", [id, step])).rows[0].answer, { outcome: "denied" });
    await assert.rejects(db.query("UPDATE souqak.service_bookings SET state='confirmed'"), { code: "23514" });
    assert.equal(await count("souqak.notifications"), 0, "nobody is told");
  });

  await t.test("every step needs its own right, on the server and in the database", async () => {
    const steps = { "vendor.service.read": who => modelTimes(who, "model-a", "2090-02"),
      "vendor.booking.request": who => requestBooking(who, "model-a", form({ time: "next" })), "vendor.booking.read": who => listBookings(who, {}) };
    const all = Object.keys(steps);
    const liar = await app.member(other, "shop-one", all);
    for (const [right, step] of Object.entries(steps)) {
      const others = all.filter(name => name !== right);
      assert.equal(why(await step(await app.member(owner, "shop-one", others))), "denied", `${right}, the server`);
      assert.equal(why(await step(liar)), "denied", `${right}, another store`);
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2", [others, owner]);
      assert.equal(why(await step(vendor)), "denied", `${right}, the database`);
    }
    await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id=$2", [all, owner]);
    for (const table of ["service_times", "service_bookings"])
      await assert.rejects(vendor.query(`SELECT * FROM souqak.${table}`), { code: "42501" });
    await db.query("UPDATE souqak.stores SET active=false WHERE id='shop-one'");
    assert.equal(why(await steps["vendor.booking.request"](vendor)), "denied", "a store that Souqak stopped asks for nothing");
    await db.query("UPDATE souqak.stores SET active=true WHERE id='shop-one'");
  });

  await t.test("the routes", async () => {
    const parts = { origin: "http://127.0.0.1:3000", who: { member: async () => vendor } };
    const request = (body, search = "") => new Request(`http://127.0.0.1:3000/x${search}`, { method: body ? "POST" : "GET",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    const said = async answer => { const response = await answer; return [response.status, (await response.json().catch(() => null))?.error]; };
    const model = (part, body, search, kind = "model") => said(modelBooking(parts, request(body, search), "shop-one", kind, "model-a", part));
    const own = (body, search) => said(bookings(parts, request(body, search), "shop-one"));
    assert.deepEqual(await model("times", null, "?month=2090-02"), [200, undefined]);
    assert.deepEqual(await model("times", null, "?month=2090-02", "influencer"), [404, "missing"]);
    assert.deepEqual([(await model("times", form()))[0], (await model("bookings"))[0]], [405, 405]);
    assert.deepEqual(await model("bookings", form()), [409, "taken"]);
    assert.deepEqual(await model("bookings", form({ time: "next" })), [200, undefined]);
    assert.deepEqual(await own(null, "?page=1&size=6"), [200, undefined]);
    assert.deepEqual(await own({ action: "confirm" }), [405, "method"]);
    assert.equal((await bookings(null, request(), "shop-one")).status, 404, "without a database");
    process.env.SOUQAK_BOOKING = "0";
    for (const answer of [model("times", null, "?month=2090-02"), model("bookings", form()), own()])
      assert.deepEqual(await answer, [503, "booking_closed"]);
    process.env.SOUQAK_BOOKING = "1";
  });
});
