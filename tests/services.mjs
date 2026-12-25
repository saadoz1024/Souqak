// Marketing companies, models and influencers as a vendor sees them, on embedded PostgreSQL.
// Run with: node --test tests/services.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { listServices, readService, services, servicesOverview } from "../lib/server/services.ts";
import { openDatabase } from "./fixtures/service-database.mjs";
import { addAccount, approveStore } from "./fixtures/team-people.mjs";

const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
const both = (ar, en) => ({ ar, en });

test("services for vendors", async t => {
  process.env.SOUQAK_SERVICES = "1";
  t.after(() => { delete process.env.SOUQAK_SERVICES; });
  const app = await openDatabase();
  t.after(() => app.close());
  const { db } = app;
  const owner = await addAccount(app, "owner@example.test");
  await approveStore(app, "shop-one", owner);
  const vendor = await app.member(owner, "shop-one");

  /** By hand, as if somebody of Souqak had entered and checked it: tests/staff-providers.mjs has the real way. */
  async function add(id, kind, name, more = {}) {
    const row = { id, kind, name: both("اسم", name), summary: both("وصف", "Short text"), listed: true, entered_by: "x", checked_by: "x",
      checked_at: "2026-12-02T09:00:00Z", agreed_on: "2026-12-01", agreement: "Paper 7", ...more };
    const names = Object.keys(row);
    await db.query(`INSERT INTO souqak.service_providers (${names}) VALUES (${names.map((_, n) => `$${n + 1}`)})`, Object.values(row));
  }

  await t.test("a new server has no provider, and says so", async () => {
    assert.deepEqual(good(await servicesOverview(vendor)), { counts: { company: 0, model: 0, influencer: 0 }, featured: [] });
    assert.deepEqual(good(await listServices(vendor, "model", {})), { items: [], total: 0, page: 1, size: 10 });
  });

  await add("model-a", "model", "Example Model", { city: both("جدة", "Jeddah"), about: both("نص", "Long text"),
    tags: JSON.stringify([both("أزياء", "Fashion")]), links: { instagram: "https://www.instagram.com/example" },
    gender: "male", experience_years: 5, languages: JSON.stringify([both("العربية", "Arabic")]), featured: true });
  await add("model-b", "model", "Another Model");
  await add("model-hidden", "model", "Hidden Model", { listed: false, featured: true });
  await add("company-a", "company", "Example Company", { featured: true });
  const card = { id: "model-a", kind: "model", name: both("اسم", "Example Model"), summary: both("وصف", "Short text"),
    city: both("جدة", "Jeddah"), featured: true, rating: null, links: { instagram: "https://www.instagram.com/example" } };

  await t.test("the first page counts and shows only listed providers", async () => {
    const seen = good(await servicesOverview(vendor));
    assert.deepEqual(seen.counts, { company: 1, model: 2, influencer: 0 });
    assert.deepEqual(seen.featured.map(one => one.id), ["company-a", "model-a"]);
    assert.deepEqual(seen.featured[1], card);
    for (let n = 0; n < 9; n++) await add(`many-${n}`, "influencer", `Many ${n}`, { featured: true });
    assert.equal(good(await servicesOverview(vendor)).featured.length, 8);
  });

  await t.test("a list has one kind, featured ones first, with search and pages", async () => {
    const ids = async (input, kind = "model") => good(await listServices(vendor, kind, input)).items.map(one => one.id);
    assert.deepEqual(await ids({}), ["model-a", "model-b"]);
    for (const search of ["FASHION", "أزياء", "jeddah", " example "]) assert.deepEqual(await ids({ search }), ["model-a"], search);
    for (const search of ["hidden", "%", "male", "instagram", "Long text"]) assert.deepEqual(await ids({ search }), [], search);
    const second = good(await listServices(vendor, "model", { page: "2", size: "1" }));
    assert.deepEqual([second.items.map(one => one.id), second.total, second.page, second.size], [["model-b"], 2, 2, 1]);
    assert.equal(good(await listServices(vendor, "model", { page: "9" })).total, 2, "a page after the last one keeps the total");
    assert.deepEqual(why(await listServices(vendor, "model", { page: "0", size: "51", search: "x".repeat(101) })),
      { page: "invalid", size: "invalid", search: "too_long" });
    assert.equal(why(await listServices(vendor, "affiliate", {})), "missing");
  });

  await t.test("one provider, with what is not kept given as empty", async () => {
    assert.deepEqual(good(await readService(vendor, "model", "model-a")), { ...card, about: both("نص", "Long text"),
      tags: [both("أزياء", "Fashion")], pictures: [], facts: { gender: "male", experienceYears: 5,
        languages: [both("العربية", "Arabic")], heightCm: null, weightKg: null, eyeColor: null } });
    for (const [kind, id] of [["model", "model-hidden"], ["company", "model-a"], ["model", "nobody"], ["model", "A b"], ["x", "model-a"]])
      assert.equal(why(await readService(vendor, kind, id)), "missing", `${kind} ${id}`);
  });

  await t.test("every step needs the right, on the server and in the database", async () => {
    const steps = [who => servicesOverview(who), who => listServices(who, "model", {}), who => readService(who, "model", "model-a")];
    const without = await app.member(owner, "shop-one", ["vendor.catalog.read"]);
    const stranger = await addAccount(app, "stranger@example.test");
    const liar = await app.member(stranger, "shop-one", ["vendor.service.read"]);
    for (const step of steps) {
      assert.equal(why(await step(without)), "denied", "the server");
      assert.equal(why(await step(liar)), "denied", "the database, when the server believes too much");
    }
    for (const sql of ["SELECT * FROM souqak.service_providers", "UPDATE souqak.service_providers SET listed=true"])
      await assert.rejects(vendor.query(sql), { code: "42501" });
  });

  await t.test("the database refuses a wrong form", async () => {
    for (const more of [{ name: both("", "") }, { name: both(" ", "x") }, { name: { en: "x" } }, { entered_by: null }, { summary: both("x", "x".repeat(201)) }, { links: { site: "https://example.test" } },
      { links: { instagram: "https://example.test/www.instagram.com/x" } }, { links: { tiktok: "javascript:alert(1)" } },
      { links: { youtube: null } }, { tags: "{}" }, { gender: "x" }, { experience_years: -1 }])
      await assert.rejects(add("wrong", "model", "Wrong", more), { code: more.entered_by === null ? "23502" : "23514" }, JSON.stringify(more));
  });

  await t.test("the routes", async () => {
    const parts = { origin: "http://127.0.0.1:3000", who: { member: async () => vendor } };
    const ask = async (search = "", kind, id, method = "GET", from = parts) => {
      const response = await services(from, new Request(`http://127.0.0.1:3000/x${search}`,
        { method, headers: { host: "127.0.0.1:3000" } }), "shop-one", kind, id);
      return [response.status, (await response.json().catch(() => null))?.error];
    };
    assert.deepEqual(await ask(), [200, undefined]);
    assert.deepEqual(await ask("?search=example&page=1&size=6", "model"), [200, undefined]);
    assert.deepEqual(await ask("", "model", "model-a"), [200, undefined]);
    assert.deepEqual([(await ask("?x=1"))[0], (await ask("?x=1", "model"))[0], (await ask("", "model", "nobody"))[0]], [400, 400, 404]);
    assert.equal((await ask("", undefined, undefined, "PUT"))[0], 405);
    assert.equal((await ask("", undefined, undefined, "GET", { ...parts, who: { member: async () => null } }))[0], 401);
    assert.equal((await ask("", undefined, undefined, "GET", null))[0], 404, "without a database");
    process.env.SOUQAK_SERVICES = "0";
    for (const more of [[], ["model"], ["model", "model-a"]]) assert.deepEqual(await ask("", ...more), [503, "services_closed"]);
    process.env.SOUQAK_SERVICES = "1";
  });
});
