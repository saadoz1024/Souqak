// The public profile of suppliers and factories, on embedded PostgreSQL. Run with: node --test tests/business-profile.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { saveApplication, sendApplication, startApplication } from "../lib/server/applications.ts";
import { businessProfile, listPartners, listProfile, partners, readPartner, readProfile, saveProfile,
  unlistProfile } from "../lib/server/business-profile.ts";
import { decideApplication, openApplication } from "../lib/server/staff.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

const answers = {
  person: { fullName: "Sara Example", phone: "+966500000000", language: "en" },
  activities: ["home"],
  address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "house", fullAddress: "Example street 1" },
};
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };
const both = (ar, en) => ({ ar, en });
const supplierFields = { name: both("مورد", "Cedar Supply"), city: both("الرياض", "Riyadh"),
  category: both("أكواب", "Cups"), minimumHalalas: 50000, products: [both("كوب", "Mug")] };
const factoryFields = { name: both("مصنع", "Maple Works"), city: both("جدة", "Jeddah"),
  capabilities: [both("خياطة", "Sewing")], leadDays: 14, minimumUnits: 100 };

test("suppliers and factories in the directory", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, one, count } = app;
  await app.addPerson("reviewer");
  await db.exec("INSERT INTO souqak.staff VALUES ('reviewer',true,'{staff.application.read,staff.application.review}')");
  const reviewer = await app.staff("reviewer");

  async function upload(person) {
    const keys = [randomUUID(), randomUUID()], id = `f-${randomUUID()}`;
    const content = { mediaType: "application/pdf", width: 1, height: 1, name: "a.pdf", bytes: 1000, sha256: "a".repeat(64) };
    const ask = async (call, values) => (await person.query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    assert.equal((await ask("begin_upload($1,$2,NULL,'application-document',NULL,1000)", keys)).outcome, "ok");
    assert.equal((await ask("finish_upload($1,$2,NULL,'application-document',NULL,$3,$4::jsonb)",
      [...keys, id, JSON.stringify(content)])).outcome, "ok");
    return id;
  }
  /** A business that Souqak approved, through the same steps as the pages. Its owner answers. */
  async function approved(link, kind, name = link) {
    await app.addPerson(link);
    const person = app.person(link);
    let mine = good(await startApplication(person, kind));
    const steps = { ...answers, store: { name, link, description: "x" }, documents: [await upload(person)] };
    for (const [step, value] of Object.entries(steps)) mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    const { id } = good(await sendApplication(person, mine.id, mine.revision));
    assert.equal(await count("directory.drafts", `merchant_id='${link}'`), 0, "nothing before the approval");
    good(await decideApplication(reviewer, id, good(await openApplication(reviewer, id)).application.revision, "approve"));
    return app.member(link, link);
  }
  const supplier = await approved("maker-one", "supplier", "Cedar Supply");
  const factory = await approved("plant-one", "factory", "مصنع");
  const vendor = await approved("shop-one", "vendor");
  const found = async (who, side, input = {}) => good(await listPartners(who, side, input));
  const names = async (who, side, input) => (await found(who, side, input)).items.map(item => item.name.en);

  await t.test("approval makes a private draft for a supplier and a factory, none for a vendor", async () => {
    const mine = good(await readProfile(supplier, "supplier"));
    assert.deepEqual({ ...mine, publicId: "" }, { kind: "supplier", publicId: "", revision: "1", listed: false, stopped: false,
      fields: { name: both("", "Cedar Supply") }, missing: ["name", "city", "category", "minimumHalalas"] });
    assert.match(mine.publicId, /^[0-9a-f-]{36}$/);
    const other = good(await readProfile(factory, "factory"));
    assert.deepEqual([other.fields, other.missing],
      [{ name: both("مصنع", "") }, ["name", "city", "capabilities", "leadDays", "minimumUnits"]]);
    assert.equal(await count("directory.drafts"), 2);
    assert.equal(await count("directory.profiles"), 0);
    assert.deepEqual([(await found(vendor, "supplier")).total, (await found(supplier, "factory")).total], [0, 0]);
  });

  await t.test("nothing is listed while a required field is missing or before the owner agrees", async () => {
    const early = await listProfile(supplier, "supplier", "1");
    assert.deepEqual([why(early), early.missing], ["not_ready", ["name", "city", "category", "minimumHalalas"]]);
    let mine = good(await saveProfile(supplier, "supplier", "1", { ...supplierFields, city: undefined }));
    assert.deepEqual([mine.missing, mine.revision], [["city"], "2"]);
    assert.equal(why(await listProfile(supplier, "supplier", "2")), "not_ready");
    mine = good(await saveProfile(supplier, "supplier", "2", { city: supplierFields.city }));
    assert.deepEqual([mine.missing, mine.listed, mine.fields], [[], false, supplierFields], "the other fields stay");
    assert.equal((await found(vendor, "supplier")).total, 0, "complete, but no yes yet");
    assert.equal(why(await readPartner(vendor, "supplier", mine.publicId)), "missing");
  });

  await t.test("after the yes others see exactly the profile, without the store's id or an invented rating", async () => {
    const { publicId } = good(await readProfile(supplier, "supplier"));
    assert.equal(good(await listProfile(supplier, "supplier", "3")).listed, true);
    assert.equal(good(await listProfile(supplier, "supplier", "3")).listed, true, "a second click");
    assert.equal(await count("souqak.setting_history", "subject='profile' AND action='list' AND actor='maker-one'"), 1);
    const seen = { ...supplierFields, id: publicId, rating: null };
    assert.deepEqual(await found(vendor, "supplier"), { items: [seen], total: 1, page: 1, size: 10 });
    assert.deepEqual(good(await readPartner(vendor, "supplier", publicId)), seen);
    assert.doesNotMatch(JSON.stringify(seen), /maker-one/);
    // The older readers find it too: the quote page asks by the public id.
    assert.ok((await one("SELECT sourcing.supplier_view('maker-one') AS v")).v.name.en === "Cedar Supply");
  });

  await t.test("a change hides it until the owner agrees again, to the version they saw", async () => {
    let mine = good(await saveProfile(supplier, "supplier", "3", supplierFields));
    assert.deepEqual([mine.revision, mine.listed], ["3", true], "the same fields are no change");
    mine = good(await saveProfile(supplier, "supplier", "3", { minimumHalalas: 70000 }));
    assert.deepEqual([mine.revision, mine.listed], ["4", false]);
    assert.equal(good(await saveProfile(supplier, "supplier", "3", { minimumHalalas: 70000 })).revision, "4", "a second click");
    assert.equal((await found(vendor, "supplier")).total, 0);
    const stale = await listProfile(supplier, "supplier", "3");
    assert.deepEqual([why(stale), stale.revision], ["stale", "4"]);
    assert.equal(why(await saveProfile(supplier, "supplier", "3", { city: both("جدة", "Jeddah") })), "stale");
    good(await listProfile(supplier, "supplier", "4"));
    assert.equal((await found(vendor, "supplier")).items[0].minimumHalalas, 70000);
    assert.equal(good(await saveProfile(supplier, "supplier", "4", { category: null })).missing[0], "category");
    good(await saveProfile(supplier, "supplier", "5", { category: supplierFields.category }));
    good(await listProfile(supplier, "supplier", "6"));
  });

  await t.test("the owner takes the yes back at once, and Souqak can stop a profile", async () => {
    assert.equal(good(await unlistProfile(supplier, "supplier")).listed, false);
    assert.equal(good(await unlistProfile(supplier, "supplier")).listed, false);
    assert.equal(await count("souqak.setting_history", "subject='profile' AND action='unlist'"), 1);
    assert.equal((await found(vendor, "supplier")).total, 0);
    good(await listProfile(supplier, "supplier", "6"));
    await db.exec("UPDATE directory.profiles SET active=false WHERE merchant_id='maker-one'");
    const mine = good(await readProfile(supplier, "supplier"));
    assert.deepEqual([mine.listed, mine.stopped], [false, true]);
    assert.equal(why(await listProfile(supplier, "supplier", "6")), "closed");
    assert.equal((await found(vendor, "supplier")).total, 0);
    await db.exec("UPDATE directory.profiles SET active=true WHERE merchant_id='maker-one'");
    // A stopped business is not found either, and its owner changes nothing.
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='maker-one'");
    assert.equal((await found(vendor, "supplier")).total, 0);
    for (const answer of [await saveProfile(supplier, "supplier", "6", { products: [] }), await listProfile(supplier, "supplier", "6")])
      assert.equal(why(answer), "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='maker-one'");
    assert.equal((await found(vendor, "supplier")).total, 1);
  });

  await t.test("a supplier finds factories, by the words that people see and page by page", async () => {
    let mine = good(await saveProfile(factory, "factory", "1", factoryFields));
    mine = good(await listProfile(factory, "factory", mine.revision));
    assert.deepEqual((await found(supplier, "factory")).items, [{ ...factoryFields, products: [], id: mine.publicId }]);
    assert.deepEqual(await names(supplier, "factory", { search: "sewing" }), ["Maple Works"]);
    assert.deepEqual(await names(supplier, "factory", { search: "خياطة" }), ["Maple Works"]);
    for (const search of ["leadDays", mine.publicId.slice(0, 8), "%", "nothing"])
      assert.deepEqual(await names(supplier, "factory", { search }), [], search);
    const second = await approved("maker-two", "supplier");
    good(await saveProfile(second, "supplier", "1", { ...supplierFields, name: both("ألف", "Alder") }));
    good(await listProfile(second, "supplier", "2"));
    assert.deepEqual(await names(vendor, "supplier"), ["Alder", "Cedar Supply"]);
    assert.deepEqual([await names(vendor, "supplier", { size: "1", page: "2" }), (await found(vendor, "supplier", { size: "1" })).total],
      [["Cedar Supply"], 2]);
    assert.equal(why(await readPartner(vendor, "supplier", mine.publicId)), "missing", "a factory is no supplier");
  });

  await t.test("wrong fields are named and nothing is saved", async () => {
    const before = good(await readProfile(supplier, "supplier"));
    const bad = async input => why(await saveProfile(supplier, "supplier", before.revision, input));
    assert.deepEqual(await bad({ rating: 5 }), { rating: "not_supported" });
    assert.deepEqual(await bad({ leadDays: 3 }), { leadDays: "not_supported" }, "a field of factories");
    assert.deepEqual(await bad({ name: both("", " "), city: "Riyadh", minimumHalalas: 1.5 }),
      { name: "invalid", city: "invalid", minimumHalalas: "invalid" });
    assert.deepEqual(await bad({ name: { ...both("a", "b"), id: "x" }, category: both("a", "x".repeat(101)) }),
      { name: "invalid", category: "too_long" });
    assert.deepEqual(await bad({ products: [both("كوب", "")] }), { products: "invalid" });
    // Text that nobody can see, and marks that turn a name around.
    for (const text of ["\u200B", "\u2060 \uFEFF", "Cedar\u202Eylppus", "\u2066Cedar", "Ce\u0000dar"]) {
      assert.deepEqual(await bad({ name: both("مورد", text), city: both(text, "Riyadh") }), { name: "invalid", city: "invalid" },
        JSON.stringify(text));
      assert.deepEqual(await bad({ products: [both("كوب", text)] }), { products: "invalid" }, JSON.stringify(text));
    }
    assert.deepEqual(await bad({ products: Array(21).fill(both("a", "b")) }), { products: "too_large" });
    assert.deepEqual([await bad({}), await bad(undefined), await bad([])],
      [{ profile: "required" }, { profile: "required" }, { profile: "invalid" }]);
    assert.deepEqual(why(await saveProfile(supplier, "supplier", undefined, { products: [] })), { revision: "required" });
    assert.deepEqual(why(await listPartners(vendor, "supplier", { page: "0", size: "51", search: "x".repeat(101) })),
      { page: "invalid", size: "invalid", search: "too_long" });
    assert.deepEqual(good(await readProfile(supplier, "supplier")), before);
    // The database refuses a wrong form by itself.
    for (const fields of ['{"rating":5}', '{"name":"x"}', '{"minimumHalalas":-1}', '{"leadDays":3}', "[]"])
      await assert.rejects(db.query("UPDATE directory.drafts SET fields=$1 WHERE merchant_id='maker-one'", [fields]), { code: "23514" });
  });

  await t.test("every step needs its own right, on the server and in the database", async () => {
    const steps = {
      "supplier.profile.read": who => readProfile(who, "supplier"),
      "supplier.profile.write": who => saveProfile(who, "supplier", "6", { products: [both("ا", "b")] }),
      "supplier.profile.list": who => listProfile(who, "supplier", "6"),
      "supplier.factory.read": who => listPartners(who, "factory", {}),
    };
    const all = Object.keys(steps);
    const before = good(await readProfile(supplier, "supplier"));
    for (const [right, step] of Object.entries(steps)) {
      const others = all.filter(name => name !== right);
      assert.equal(why(await step(await app.member("maker-one", "maker-one", others))), "denied", `server: ${right}`);
      // The server believes the right is there, the database knows better.
      await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='maker-one'", [others]);
      assert.equal(why(await step(await app.member("maker-one", "maker-one", all))), "denied", `database: ${right}`);
      if (right === "supplier.profile.list")
        assert.equal(why(await unlistProfile(await app.member("maker-one", "maker-one", all), "supplier")), "denied");
    }
    await db.query("UPDATE souqak.memberships SET permissions=$1 WHERE user_id='maker-one'", [supplier.memberships[0].permissions]);
    assert.deepEqual(good(await readProfile(supplier, "supplier")), before);
    assert.equal(why(await readPartner(await app.member("shop-one", "shop-one", []), "supplier", before.publicId)), "denied");
  });

  await t.test("nobody reaches the profile of another business, and nobody reads the tables", async () => {
    // The owner of one supplier names the store of another, with every right in the request.
    const all = supplier.memberships[0].permissions;
    const thief = await app.member("maker-two", "maker-one", all);
    for (const answer of [await readProfile(thief, "supplier"), await saveProfile(thief, "supplier", "6", { products: [] }),
      await listProfile(thief, "supplier", "6"), await unlistProfile(thief, "supplier"), await listPartners(thief, "factory", {})])
      assert.equal(why(answer), "denied");
    assert.equal(why(await readProfile(supplier, "factory")), "denied", "a supplier at the address of factories");
    assert.equal(why(await listPartners(factory, "supplier", {})), "denied", "a factory does not look for suppliers");
    assert.equal(why(await listPartners(vendor, "factory", {})), "denied", "a vendor does not look for factories");
    for (const sql of ["SELECT * FROM directory.drafts", "SELECT * FROM directory.profiles", "SELECT * FROM directory.listed_profiles",
      "SELECT directory.draft_view('maker-one')", "UPDATE directory.profiles SET listed=true"])
      await assert.rejects(supplier.query(sql), { code: "42501" }, sql);
  });

  await t.test("the addresses", async () => {
    const origin = "http://127.0.0.1:3000";
    const parts = who => ({ origin, who: { member: async (_, store) => who?.merchantId === store ? who : null } });
    const request = (body, search = "") => new Request(`${origin}/x${search}`, { method: body ? "POST" : "GET",
      headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    const own = async (who, body, side = "supplier") => {
      const answer = await businessProfile(parts(who), request(body), side, "maker-one");
      return [answer.status, await answer.json(), answer.headers.get("cache-control")];
    };
    assert.deepEqual(await own(supplier), [200, { result: good(await readProfile(supplier, "supplier")) }, "no-store"]);
    assert.equal((await own(null))[0], 401);
    assert.equal((await own(supplier, { action: "list", revision: "5" }))[0], 409);
    assert.equal((await own(supplier, { action: "erase" }))[0], 400);
    assert.equal((await own(supplier, { action: "unlist", revision: "6" }))[0], 400);
    assert.equal((await own(supplier, { action: "list", revision: "6", profile: {} }))[0], 400);
    assert.equal((await own(supplier, { action: "save", revision: "6", profile: { products: [] } }))[0], 200);
    assert.equal((await own(supplier, undefined, "factory"))[0], 403);
    const look = async (search, id) => (await partners(parts(vendor), request(undefined, search), "supplier", "shop-one", id)).status;
    assert.deepEqual([await look("?search=alder&page=1"), await look("?kind=factory"), await look("", "nobody"), await look("", "A b")],
      [200, 400, 404, 404]);
    assert.equal((await partners(null, request(), "supplier", "shop-one")).status, 404, "without a database");
  });
});

test("the migration keeps an old profile, but hides it until the owner agrees, and drops its rating", async t => {
  const app = await openDatabase({ until: "2027-01-01-business-profile.sql" });
  t.after(() => app.close());
  const { db, one } = app;
  await db.exec(`INSERT INTO souqak.stores (id, active, kind, label) VALUES ('old-maker',true,'supplier','Old'), ('old-plant',true,'factory','Plant')`);
  await db.query("INSERT INTO directory.profiles (merchant_id,kind,profile,active) VALUES ('old-maker','supplier',$1,true)",
    [{ ...supplierFields, id: "cedar", rating: 4 }]);
  await db.exec("UPDATE directory.profiles SET listed=true, approved_revision=revision");
  await app.finish();
  const draft = async id => one("SELECT public_id, fields FROM directory.drafts WHERE merchant_id=$1", [id]);
  assert.deepEqual(await draft("old-maker"), { public_id: "cedar", fields: supplierFields });
  assert.deepEqual((await draft("old-plant")).fields, { name: both("", "Plant") });
  assert.deepEqual((await one("SELECT listed FROM directory.profiles")), { listed: false });

  await app.addPerson("owner");
  await db.query("INSERT INTO souqak.memberships (user_id,merchant_id,active,permissions) VALUES ('owner','old-maker',true,$1)",
    [["supplier.profile.read", "supplier.profile.list"]]);
  const owner = await app.member("owner", "old-maker");
  const mine = good(await readProfile(owner, "supplier"));
  assert.deepEqual([mine.listed, mine.missing, mine.publicId], [false, [], "cedar"]);
  assert.equal(good(await listProfile(owner, "supplier", mine.revision)).listed, true);
  assert.deepEqual((await one("SELECT listed, item->'rating' AS rating FROM directory.profiles")), { listed: true, rating: null });
});
