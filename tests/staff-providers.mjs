// Souqak's staff enter the marketing companies, models and influencers, say who may be seen, and keep a model's times.
// On embedded PostgreSQL. Run with: node --test tests/staff-providers.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { modelTimes, requestBooking } from "../lib/server/bookings.ts";
import { addTimes, checkProvider, listProviders, readProvider, removeTime, saveProvider, staffProviders, staffProviderTimes,
  staffTimes } from "../lib/server/providers.ts";
import { listServices, readService, servicesOverview } from "../lib/server/services.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
const both = (ar, en) => ({ ar, en });
const write = "staff.provider.write", look = "staff.provider.check";
const came = ["vendor.affiliate.read", "vendor.affiliate.write", "vendor.booking.read", "vendor.booking.request", "vendor.service.read"];

test("staff and the providers of services", async t => {
  process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "1";
  t.after(() => { delete process.env.SOUQAK_SERVICES; delete process.env.SOUQAK_BOOKING; });
  // The two first stores opened before there were services, so their owners know nothing of these rights.
  const app = await openDatabase({ until: "2027-01-06-services.sql" });
  t.after(() => app.close());
  const { db, count, one } = app;
  const people = {};
  for (const name of ["owner", "helper", "maker", "writer", "checker", "outsider"]) people[name] = await addAccount(app, `${name}@example.test`);
  await approveStore(app, "shop-old", people.owner);
  await approveStore(app, "mill-old", people.maker, "supplier");
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'shop-old',true,'{vendor.catalog.read}')", [people.helper]);
  const rights = async () => Object.fromEntries((await db.query("SELECT user_id, permissions FROM souqak.memberships")).rows
    .map(row => [Object.keys(people).find(name => people[name] === row.user_id), came.filter(name => row.permissions.includes(name))]));
  const team = async () => (await db.query("SELECT payload FROM team_private.state WHERE merchant_id='shop-old'")).rows[0].payload;
  assert.deepEqual((await rights()).owner, []);
  const events = (await team()).events;
  await app.finish();

  await t.test("the owner of an older store receives the five new rights, and nobody else", async () => {
    assert.deepEqual(await rights(), { owner: came, helper: [], maker: [] });
    const now = await team();
    assert.deepEqual(came.filter(name => !now.members[0][1].permissions.includes(name)), [], "the team record too");
    assert.deepEqual(now.events, events, "the owner is not told about a change that nobody made");
    // The same lines again change nothing.
    const file = await readFile(new URL("../db/migrations/2027-01-10-23-services-staff.sql", import.meta.url), "utf8");
    const part = file.slice(file.indexOf("LOCK TABLE"), file.indexOf("REVOKE ALL ON FUNCTION souqak.sort_name"));
    const held = async () => (await db.query("SELECT * FROM team_private.people ORDER BY 1, 2")).rows, before = await held();
    await db.exec(`BEGIN; ${part} COMMIT;`);
    assert.deepEqual([await held(), await team()], [before, now]);
  });

  const worker = async (name, list) => { await db.query("INSERT INTO souqak.staff VALUES ($1,true,$2)", [people[name], list]); return app.staff(people[name]); };
  const writer = await worker("writer", [write]), checker = await worker("checker", [look]), vendor = await app.member(people.owner, "shop-old");
  const form = { name: both("عارض", "Example Model"), summary: both("وصف قصير", ""), about: both("نص طويل", "Long text"), city: null,
    tags: [both("أزياء", "")], links: { instagram: "https://www.instagram.com/example", youtube: "https://www.youtube.com/@example" }, gender: "male",
    experienceYears: 5, languages: [], featured: false, agreedOn: null, agreement: null };
  const agreed = { ...form, agreedOn: "2026-12-01", agreement: "Paper 7" };
  const first = { key: randomUUID(), kind: "model", ...form };
  const seen = async (kind = "model") => good(await listServices(vendor, kind, {})).items.map(item => item.id);
  let model;

  await t.test("a new one waits, and a second click finds it", async () => {
    model = good(await saveProvider(writer, null, first));
    assert.deepEqual({ ...model, enteredAt: "" }, { ...form, id: first.key, kind: "model", revision: "1", state: "waiting", enteredBy: people.writer,
      enteredAt: "", changedBy: null, changedAt: null, checkedBy: null, checkedAt: null });
    assert.deepEqual(good(await saveProvider(writer, null, first)), model);
    assert.equal(why(await saveProvider(writer, null, { ...first, featured: true })), "reused");
    assert.equal(why(await saveProvider(writer, null, { ...first, kind: "influencer" })), "reused");
    assert.equal(why(await saveProvider(await app.staff(people.writer, [write, look]), "nobody", { revision: "1", ...form })), "missing");
    assert.deepEqual([await count("souqak.service_providers"), await count("souqak.service_history")], [1, 1]);
    assert.deepEqual(await seen(), [], "no store sees who was not checked");
    // An empty box and an absent one are the same.
    const { about, city, tags, links, gender, experienceYears, languages, featured, agreedOn, agreement, ...short } = form;
    const small = good(await saveProvider(writer, null, { key: randomUUID(), kind: "company", ...short, name: both("شركة", ""), about: both("", " "), city: both("", ""),
      links: { instagram: "", tiktok: null } }));
    assert.deepEqual([small.about, small.city, small.tags, small.links, small.featured], [null, null, [], {}, false]);
  });

  await t.test("a person must have agreed first, and a company need not", async () => {
    assert.equal(why(await checkProvider(checker, model.id, "list", "1")), "not_ready");
    await assert.rejects(db.query("UPDATE souqak.service_providers SET listed=true, checked_by='x', checked_at=now() WHERE id=$1", [model.id]), { code: "23514" });
    const company = good(await listProviders(checker, { kind: "company" })).items[0];
    assert.equal(good(await checkProvider(checker, company.id, "list", "1")).state, "listed");
    assert.deepEqual(await seen("company"), [company.id]);
    await assert.rejects(db.query("UPDATE souqak.service_providers SET checked_by=NULL WHERE id=$1", [company.id]), { code: "23514" });
    model = good(await saveProvider(writer, model.id, { revision: "1", ...agreed }));
    assert.deepEqual([model.state, model.revision, model.changedBy, model.agreedOn], ["waiting", "2", people.writer, "2026-12-01"]);
    model = good(await checkProvider(checker, model.id, "list", "2"));
    assert.deepEqual([model.state, model.revision, model.enteredBy, model.checkedBy], ["listed", "3", people.writer, people.checker]);
    const shown = good(await readService(vendor, "model", model.id));
    assert.equal(shown.name.ar, "عارض");
    for (const secret of ["Paper 7", people.writer, people.checker, "2026-12-01"]) assert.ok(!JSON.stringify(shown).includes(secret), "a store never reads this");
  });

  await t.test("a change takes the check away, and an old page changes nothing", async () => {
    assert.equal(why(await saveProvider(writer, model.id, { revision: "2", ...agreed, featured: true })), "stale");
    assert.equal(why(await checkProvider(checker, model.id, "take_off", "2", "Too late")), "stale");
    assert.deepEqual(good(await saveProvider(writer, model.id, { revision: "3", ...agreed })), model, "the same words again are no change");
    assert.deepEqual(await seen(), [model.id]);
    model = good(await saveProvider(writer, model.id, { revision: "3", ...agreed, summary: both("وصف آخر", "Other words"), featured: true }));
    assert.deepEqual([model.state, model.revision, model.checkedBy, model.checkedAt], ["waiting", "4", null, null]);
    assert.deepEqual(await seen(), [], "nobody has checked the new words");
    assert.deepEqual((await one("SELECT changes FROM souqak.service_history WHERE provider_id=$1 AND action='edit' ORDER BY id DESC LIMIT 1", [model.id])).changes,
      { fields: ["featured", "summary"] });
    assert.equal(await count("souqak.service_history", "changes::text ~ '(Example|Other words|Paper|عارض)'"), 0, "names of fields, never the words");
  });

  await t.test("taking off says why, and only what is there can be taken off", async () => {
    assert.equal(why(await checkProvider(checker, model.id, "take_off", "4", "Not shown yet")), "closed");
    model = good(await checkProvider(checker, model.id, "list", "4"));
    assert.equal(why(await checkProvider(checker, model.id, "list", "5")), "closed");
    for (const reason of [undefined, "", "  "]) assert.deepEqual(why(await checkProvider(checker, model.id, "take_off", "5", reason)), { reason: "required" });
    assert.deepEqual(why(await checkProvider(checker, model.id, "list", "5", "Why?")), { reason: "not_supported" });
    model = good(await checkProvider(checker, model.id, "take_off", "5", "Asked to leave"));
    assert.deepEqual([model.state, model.checkedBy, await seen()], ["off", people.checker, []]);
    assert.deepEqual(await one("SELECT actor, revision::int, changes FROM souqak.service_history WHERE action='take_off'"),
      { actor: people.checker, revision: 6, changes: { reason: "Asked to leave" } });
    model = good(await checkProvider(checker, model.id, "list", "6"));
  });

  await t.test("one language is enough, and the list is sorted by the name there is", async () => {
    const ids = [];
    for (const name of [both("ي", ""), both("", "Zebra"), both("ب", ""), both("", "apple")]) {
      const { id } = good(await saveProvider(writer, null, { key: randomUUID(), kind: "influencer", ...agreed, name }));
      good(await checkProvider(checker, id, "list", "1"));
      ids.push(id);
    }
    assert.deepEqual(await seen("influencer"), [ids[3], ids[1], ids[2], ids[0]]);
    for (const id of ids) await db.query("UPDATE souqak.service_providers SET featured=true WHERE id=$1", [id]);
    assert.deepEqual(good(await servicesOverview(vendor)).featured.map(item => item.id).filter(id => ids.includes(id)), [ids[3], ids[1], ids[2], ids[0]]);
    assert.deepEqual(good(await listServices(vendor, "influencer", { search: "zebra" })).items[0].name, both("", "Zebra"), "the empty language stays empty");
  });

  await t.test("the staff's list: kind, state, search, pages and counts", async () => {
    const all = good(await listProviders(writer, {}));
    assert.deepEqual([all.total, all.counts, all.page], [6, { waiting: 0, listed: 6, off: 0 }, 1]);
    const page = good(await listProviders(writer, { kind: "influencer", page: "2", size: "3" }));
    assert.deepEqual([page.items.length, page.total, page.size], [1, 4, 3]);
    assert.deepEqual(good(await listProviders(checker, { search: " EXAMPLE " })).items.map(item => item.id), [model.id]);
    assert.deepEqual([good(await listProviders(checker, { state: "off" })).total, good(await listProviders(checker, { search: "%" })).total], [0, 0]);
    assert.deepEqual(why(await listProviders(writer, { kind: "x", state: "x", page: "0", search: "x".repeat(101) })),
      { kind: "invalid", state: "invalid", page: "invalid", search: "too_long" });
    assert.deepEqual(good(await readProvider(checker, model.id)), model);
    for (const id of ["nobody", "A b"]) assert.equal(why(await readProvider(writer, id)), "missing");
  });

  await t.test("every wrong field is named", async () => {
    const tomorrow = new Date(Date.now() + 30 * 3_600_000).toISOString().slice(0, 10);
    assert.deepEqual(why(await saveProvider(writer, null, { ...form, name: both(" ", ""), summary: both("x".repeat(201), "x"), gender: "x", experienceYears: 81,
      featured: "yes", links: { instagram: "https://example.test/www.instagram.com/x", site: "x" }, tags: [both("أ", ""), both("أ", "")],
      languages: Array(21).fill(both("أ", "")), agreedOn: tomorrow, price: 5, revision: "1" })),
    { key: "required", kind: "required", name: "required", "summary.ar": "too_long", gender: "invalid", experienceYears: "invalid", featured: "invalid",
      "links.instagram": "invalid", "links.site": "not_supported", tags: "duplicate", languages: "too_many", agreedOn: "invalid", price: "not_supported",
      revision: "not_supported" });
    assert.deepEqual(why(await saveProvider(writer, model.id, { ...form, agreement: "Paper 7", key: "x", kind: "model" })),
      { agreedOn: "required", key: "not_supported", kind: "not_supported", revision: "required" });
    assert.deepEqual(why(await saveProvider(writer, model.id, { ...form, agreedOn: "2026-02-30", revision: "0" })), { agreedOn: "invalid", revision: "invalid" });
    assert.deepEqual(why(await saveProvider(writer, model.id, { ...form, agreedOn: "2026-12-01", revision: "7" })), { agreement: "required" });
  });

  // Far in the future, so that the test does not depend on the day it runs.
  const at = (date, time, minutes = 60) => ({ date, time, minutes });
  const month = async (who = writer, which = "2090-02") => good(await staffTimes(who, model.id, which)).times;
  await t.test("times are entered as Riyadh has them, all of them or none", async () => {
    const wanted = [at("2090-02-01", "00:00"), at("2090-02-18", "09:00"), at("2090-02-18", "10:00", 30)];
    assert.deepEqual(good(await addTimes(writer, model.id, wanted)), { added: 3 }, "one may start when the other ends");
    assert.deepEqual(good(await addTimes(writer, model.id, wanted)), { added: 0 }, "a second click");
    const [midnight] = await month(checker);
    assert.deepEqual([new Date(midnight.startsAt).toISOString(), midnight.date, midnight.time, midnight.minutes, midnight.held],
      ["2090-01-31T21:00:00.000Z", "2090-02-01", "00:00", 60, null]);
    assert.deepEqual(await month(writer, "2090-01"), []);
    for (const clash of [at("2090-02-18", "09:59"), at("2090-02-18", "08:30", 31), at("2090-02-18", "09:00", 30), at("2090-02-18", "08:00", 300)])
      assert.equal(why(await addTimes(writer, model.id, [at("2090-02-20", "09:00"), clash])), "taken", clash.time);
    assert.equal(why(await addTimes(writer, model.id, [at("2090-02-21", "09:00"), at("2090-02-21", "09:30")])), "taken", "against each other");
    assert.equal(why(await addTimes(writer, model.id, [at("2090-02-20", "09:00"), at("2026-01-01", "09:00")])), "expired");
    assert.equal((await month()).length, 3, "nothing of a refused list was saved");
    assert.deepEqual(why(await addTimes(writer, model.id, [at("2090-02-30", "24:00", 14)])),
      { "times.0.date": "invalid", "times.0.time": "invalid", "times.0.minutes": "invalid" });
    assert.deepEqual([why(await addTimes(writer, model.id, [])), why(await addTimes(writer, model.id, undefined))], [{ times: "required" }, { times: "required" }]);
    const company = good(await listProviders(writer, { kind: "company" })).items[0].id;
    for (const id of [company, "nobody", "A b"]) {
      assert.equal(why(await addTimes(writer, id, [at("2090-02-20", "09:00")])), "missing", "only a model has times");
      assert.equal(why(await staffTimes(writer, id, "2090-02")), "missing");
    }
    assert.deepEqual([why(await staffTimes(writer, model.id, "2090-13")), why(await staffTimes(writer, model.id))], [{ month: "invalid" }, { month: "required" }]);
    assert.deepEqual((await db.query("SELECT changes FROM souqak.service_history WHERE action='add_times'")).rows, [{ changes: { times: 3 } }]);
  });

  await t.test("a time that a request holds stays, any other one can be taken off", async () => {
    const [midnight, nine, ten] = await month();
    good(await requestBooking(vendor, model.id, { key: randomUUID(), time: nine.id, session: "ads" }));
    assert.deepEqual((await month()).map(item => item.held), [null, "waiting", null]);
    assert.equal(why(await removeTime(writer, model.id, nine.id)), "taken");
    for (let click = 0; click < 2; click++) assert.deepEqual(good(await removeTime(writer, model.id, ten.id)), { removed: true });
    assert.equal(await count("souqak.service_history", "action='remove_time'"), 1);
    assert.deepEqual((await one("SELECT changes FROM souqak.service_history WHERE action='remove_time'")).changes, { time: ten.id }, "which one");
    assert.deepEqual((await month()).map(item => item.id), [midnight.id, nine.id]);
    assert.deepEqual(good(await modelTimes(vendor, model.id, "2090-02")).days.flatMap(day => day.times.map(item => [item.id, item.minutes, item.free])),
      [[midnight.id, 60, true], [nine.id, 60, false]]);
    assert.equal(why(await requestBooking(vendor, model.id, { key: randomUUID(), time: ten.id, session: "ads" })), "missing", "a page that was open before");
    assert.deepEqual(good(await addTimes(writer, model.id, [at("2090-02-18", "10:00", 45)])), { added: 1 }, "the place is free again");
    assert.equal(why(await removeTime(writer, "nobody", midnight.id)), "missing");
    assert.equal(why(await removeTime(writer, model.id, "nothing")), "missing");
    assert.deepEqual(why(await removeTime(writer, model.id, "A b")), { time: "invalid" });
  });

  await t.test("a store that Souqak stopped reads nobody any more", async () => {
    await db.query("UPDATE souqak.stores SET active=false WHERE id='shop-old'");
    for (const step of [() => servicesOverview(vendor), () => listServices(vendor, "model", {}), () => readService(vendor, "model", model.id),
      () => modelTimes(vendor, model.id, "2090-02")]) assert.equal(why(await step()), "denied");
    await db.query("UPDATE souqak.stores SET active=true WHERE id='shop-old'");
    assert.deepEqual(await seen(), [model.id]);
  });

  await t.test("one right writes and another one checks, on the server and in the database", async () => {
    const reads = [who => listProviders(who, {}), who => readProvider(who, model.id), who => staffTimes(who, model.id, "2090-02")];
    const steps = { [write]: [who => saveProvider(who, null, { key: randomUUID(), kind: "company", ...form }), who => saveProvider(who, model.id, { revision: "7", ...form }),
      who => addTimes(who, model.id, [at("2090-03-01", "09:00")]), who => removeTime(who, model.id, "any")], [look]: [who => checkProvider(who, model.id, "take_off", "7", "x")] };
    const liar = await app.staff(people.outsider, [write, look]);
    // The database would let these two in, so it is the server that refuses.
    const without = { [write]: await app.staff(people.writer, ["staff.booking.decide"]), [look]: await app.staff(people.checker, ["staff.booking.decide"]) };
    for (const [name, list] of [[write, [...reads, ...steps[write]]], [look, steps[look]]]) for (const step of list) {
      assert.equal(why(await step(without[name])), "denied", "the server");
      assert.equal(why(await step(liar)), "denied", "the database, when the server believes too much");
    }
    for (const step of reads) for (const who of [writer, checker]) good(await step(who));
    for (const [held, other] of [[write, look], [look, write]]) for (const step of steps[other]) {
      const person = held === write ? people.writer : people.checker;
      assert.equal(why(await step(await app.staff(person))), "denied", `${held}, the server`);
      assert.equal(why(await step(await app.staff(person, [write, look]))), "denied", `${held}, the database`);
    }
    for (const table of ["service_providers", "service_times", "service_history"])
      await assert.rejects(writer.query(`SELECT * FROM souqak.${table}`), { code: "42501" });
  });

  await t.test("the routes, also while the stores are still closed", async () => {
    process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "0";
    const both = await app.staff(people.writer);
    const parts = (who = both) => ({ origin: "http://127.0.0.1:3000", who: { staff: async () => who } });
    const request = (body, search = "") => new Request(`http://127.0.0.1:3000/x${search}`, { method: body ? "POST" : "GET",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    const said = async answer => { const response = await answer, read = await response.json().catch(() => null); return [response.status, read?.error ?? null, read?.fields ?? null]; };
    const all = (body, search, from = parts()) => said(staffProviders(from, request(body, search)));
    const its = (body, search, from = parts()) => said(staffProviders(from, request(body, search), model.id));
    const times = (body, search) => said(staffProviderTimes(parts(), request(body, search), model.id));
    const fine = [200, null, null], fresh = { key: randomUUID(), kind: "company", ...form };
    assert.deepEqual([await all(null, "?kind=model&state=listed&search=x&page=1&size=6"), await all(fresh), await its()], [fine, fine, fine]);
    assert.deepEqual([(await all(null, "?x=1"))[0], (await its({ action: "save", x: 1 }))[0], (await its(null, "?x=1"))[0]], [400, 400, 400]);
    assert.deepEqual([await its({}), await its({ action: "pay" })], [[400, "invalid", { action: "required" }], [400, "invalid", { action: "invalid" }]]);
    assert.deepEqual(await its({ action: "list", revision: "7", name: "x" }), [400, "invalid", { name: "not_supported" }]);
    assert.deepEqual([(await its({ action: "list", revision: "7" }))[0], (await its({ action: "save", revision: "1", ...agreed }))[1]], [403, "stale"]);
    assert.deepEqual(await its({ action: "take_off", revision: "7", reason: "Asked to leave" }, "", parts(await app.staff(people.checker))), fine);
    assert.deepEqual([await times(null, "?month=2090-02"), await times({ times: [at("2090-04-01", "09:00")] })], [fine, fine]);
    assert.deepEqual([await times({ remove: "nothing" }), (await times({ remove: "nothing", times: [] }))[2]], [[404, "missing", null], { remove: "not_supported" }]);
    assert.deepEqual([(await all(null, "", parts(null)))[0], (await all(null, "", null))[0]], [401, 404]);
    process.env.SOUQAK_SERVICES = process.env.SOUQAK_BOOKING = "1";
  });
});
