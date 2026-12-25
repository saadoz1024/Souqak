// Embedded PostgreSQL. Run with: node --test tests/applications.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readApplication, readSetup, saveApplication, sendApplication, startApplication } from "../lib/server/applications.ts";
import { decideListing, listWaiting, setListingReview } from "../lib/server/listings.ts";
import { changeProduct, createProduct, listProducts } from "../lib/server/products.ts";
import {
  changeStaff, decideApplication, listApplications, listStaff, openApplication, openDocument,
} from "../lib/server/staff.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { addSetting, readPage } from "../lib/server/store-settings.ts";
import { teamEngine } from "../lib/server/team.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

const rights = ["staff.application.read", "staff.application.review", "staff.rights.manage"];
const answers = {
  person: { fullName: "Sara Example", phone: "+966 50 000 0000", language: "ar" },
  activities: ["electronics", "home"],
  store: { name: "متجر التجربة", link: "test-shop", description: "وصف\nفي سطرين" },
  address: { country: "sa", postalCode: "١٢٣٤٥", city: "Riyadh", buildingType: "house", fullAddress: "Example street 1" },
};

test("store applications and their review", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, count } = app;
  for (const name of ["sara", "omar", "head", "reviewer", "reader", "outsider"]) await app.addPerson(name);
  // What the database owner does by hand for the first staff person.
  await db.query("INSERT INTO souqak.staff VALUES ('head',true,$1),('reviewer',true,$2),('reader',true,$3)",
    [rights, rights.slice(0, 2), rights.slice(0, 1)]);
  const [reviewer, reader] = [await app.staff("reviewer"), await app.staff("reader")];
  const lines = (id, action) => count("service_private.history", `about_id='${id}'${action ? ` AND action='${action}'` : ""}`);
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };

  const version = async who => (await app.one(
    "SELECT coalesce(max(id),0)::text AS v FROM service_private.history WHERE about='staff' AND about_id=$1", [who])).v;
  /** A change from a page that was just loaded. */
  const change = async (staff, who, action, right) => changeStaff(staff, who, action, right, await version(who));

  /** One draft in piece 7's files, as its server saves it after the content is stored. */
  async function upload(person, purpose = "application-document", name = "licence.pdf", parent = null) {
    const keys = [randomUUID(), randomUUID()], id = `f-${randomUUID()}`;
    const content = { mediaType: purpose === "application-picture" ? "image/png" : "application/pdf",
      width: 800, height: 800, name, bytes: 1000, sha256: "a".repeat(64) };
    const ask = async (sql, values) => (await person.query(sql, values)).rows[0].answer;
    const begun = await ask("SELECT souqak.begin_upload($1,$2,NULL,$3,$4,1000) AS answer", [...keys, purpose, parent]);
    if (begun.outcome !== "ok") return begun.outcome;
    const done = await ask("SELECT souqak.finish_upload($1,$2,NULL,$3,$4,$5,$6::jsonb) AS answer",
      [...keys, purpose, parent, id, JSON.stringify(content)]);
    return done.outcome === "ok" ? id : done.outcome;
  }
  const opened = async (person, id) => (await person.query("SELECT souqak.open_file($1) AS answer", [id])).rows[0].answer.outcome;

  /** A complete application of a fresh person, not sent yet. */
  async function filled(kind = "vendor", link = `shop-${randomUUID().slice(0, 13)}`) {
    const name = `p-${randomUUID()}`;
    await app.addPerson(name);
    const person = app.person(name);
    let application = good(await startApplication(person, kind));
    const documents = [await upload(person)];
    for (const [step, value] of Object.entries({ ...answers, store: { ...answers.store, link }, documents }))
      application = good(await saveApplication(person, application.id, application.revision, step, value));
    return { person, application, link };
  }
  async function sent(kind, link) {
    const made = await filled(kind, link);
    return { ...made, application: good(await sendApplication(made.person, made.application.id, made.application.revision)) };
  }
  const businessRows = async () => [await count("souqak.stores"), await count("souqak.memberships"),
    await count("team_private.state"), await count("dashboard.entitlements"), await count("inventory.entitlements")];

  await t.test("a person applies step by step, leaves, comes back and is approved", async () => {
    const sara = app.person("sara");
    assert.equal(good(await readApplication(sara)), null);
    let mine = good(await startApplication(sara, "supplier"));
    assert.deepEqual([mine.status, mine.revision, mine.steps], ["draft", "1", {}]);
    mine = good(await saveApplication(sara, mine.id, "1", "kind", "vendor"));
    mine = good(await saveApplication(sara, mine.id, mine.revision, "person", answers.person));
    assert.deepEqual(why(await sendApplication(sara, mine.id, mine.revision)),
      "uploads_closed", "nobody can add a document, so nothing on the page would help");
    assert.deepEqual(why(await sendApplication(sara, mine.id, mine.revision, true)),
      { activities: "required", store: "required", address: "required", documents: "required" });

    mine = good(await readApplication(app.person("sara")));
    assert.deepEqual([mine.kind, mine.steps.person.phone], ["vendor", "+966500000000"]);
    for (const step of ["activities", "store", "address"])
      mine = good(await saveApplication(sara, mine.id, mine.revision, step, answers[step]));
    assert.equal(mine.steps.address.postalCode, "12345");
    assert.deepEqual([mine.documentsAsked, mine.uploadsOpen], [{ atLeast: 1, types: [] }, false]);
    assert.equal(why(await sendApplication(sara, mine.id, mine.revision)), "uploads_closed");
    mine = good(await saveApplication(sara, mine.id, mine.revision, "documents", []));
    assert.deepEqual(why(await sendApplication(sara, mine.id, mine.revision, true)), { documents: "required" });
    mine = good(await saveApplication(sara, mine.id, mine.revision, "documents", [await upload(sara)]));
    mine = good(await sendApplication(sara, mine.id, mine.revision));
    assert.deepEqual([mine.status, mine.storeId], ["submitted", null]);

    const waiting = good(await listApplications(reviewer));
    assert.deepEqual(waiting, [{ id: mine.id, kind: "vendor", status: "submitted",
      storeName: answers.store.name, sentAt: mine.sentAt }]);
    const opened = good(await openApplication(reviewer, mine.id));
    assert.equal(opened.application.steps.person.fullName, "Sara Example");
    const decided = good(await decideApplication(reviewer, mine.id, opened.application.revision, "approve"));
    assert.deepEqual([decided.status, decided.storeId], ["approved", "test-shop"]);
    mine = good(await readApplication(sara));
    assert.deepEqual([mine.status, mine.storeId, mine.reason], ["approved", "test-shop", null]);
    assert.deepEqual(good(await listApplications(reviewer)), []);
  });

  await t.test("the owner can work in the new store at once", async () => {
    const owner = await app.member("sara", "test-shop");
    const product = good(await createProduct(owner, {
      nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب تجريبي", descriptionEn: "Fictional cup",
      priceMinor: 1200, currency: "SAR",
    }, crypto.randomUUID()));
    assert.equal(good(await changeProduct(owner, product.id, "publish", "1")).status, "published");
    const seen = () => app.one("SELECT store_label FROM souqak.public_catalog WHERE slug=$1", [product.slug]);
    assert.equal(await seen(), undefined, "nothing before the owner opens the store");
    await db.exec("UPDATE souqak.stores SET is_open=true WHERE id='test-shop'");
    assert.deepEqual(await seen(),
      { store_label: answers.store.name }, "shoppers read the store's name, not its id");

    // The team record is one the team code accepts, and its owner may invite somebody.
    const { payload } = await app.one("SELECT payload FROM team_private.state WHERE merchant_id='test-shop'");
    const session = { resolve: () => ({ accountId: "sara", expiresAt: 1e13 }) };
    const { team } = teamEngine(session, "test-shop", [], () => 1, () => true, payload);
    assert.equal(team.issueInvitation("session", randomUUID(),
      { manage: false, owner: false, permissions: ["vendor.catalog.read"] }), true);
    const [{ membershipVersion: version }] = team.memberships();

    const asked = async (sql, values) => (await owner.query(sql, values)).rows[0];
    assert.equal((await asked("SELECT outcome FROM inventory.adjust_stock('sara','test-shop',$1,$2,'0','5')",
      [version, product.id])).outcome, "ok");
    assert.equal((await asked("SELECT on_hand FROM inventory.read_stock('sara','test-shop',$1,$2)",
      [version, product.id])).on_hand, "5");
    assert.deepEqual((await asked("SELECT souqak.save_site_page('test-shop','home',0,'{}',NULL,'save') AS answer")).answer,
      { outcome: "ok", revision: "1" });
  });

  await t.test("a new vendor starts with a page draft that nobody else sees, other kinds without one", async () => {
    const owner = await app.member("sara", "test-shop");
    const { page, live } = good(await readPage(owner));
    assert.deepEqual([page.profile, live], [{ handle: "test-shop", name: { ar: answers.store.name, en: "" } }, null]);
    assert.equal((await app.one("SELECT souqak.public_store('test-shop') AS answer")).answer.outcome, "missing");
    const { application, link } = await sent("supplier");
    good(await decideApplication(reviewer, application.id, application.revision, "approve"));
    assert.equal(await count("appearance_private.drafts", `merchant_id='${link}'`), 0);
  });

  await t.test("each kind gets the rights of its kind and no others", async () => {
    for (const kind of ["vendor", "supplier", "factory", "investor"]) {
      const { person, application, link } = await sent(kind);
      good(await decideApplication(reviewer, application.id, application.revision, "approve"));
      const { permissions } = await app.one("SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND active",
        [person.accountId]);
      const { names } = await app.one(`SELECT array_agg(name ORDER BY name) AS names FROM souqak.permissions
        WHERE kind='business' AND name ~ $1`, [`^(${kind}|business)\\.`]);
      assert.deepEqual(permissions, names, kind);
      const { member } = await app.one("SELECT payload->'members'->0 AS member FROM team_private.state WHERE merchant_id=$1", [link]);
      assert.deepEqual([member[0], member[1].owner, member[1].manage], [person.accountId, true, true]);
      assert.deepEqual(member[1].permissions, [...new Set([...names, "vendor.team.invite"])].sort());
      assert.equal(await count("dashboard.entitlements", `merchant_id='${link}' AND area='${kind}' AND tab='home'`), 1);
      assert.equal(await count("inventory.entitlements", `merchant_id='${link}'`), ["vendor", "supplier"].includes(kind) ? 2 : 0);
      assert.equal((await app.one("SELECT kind FROM souqak.stores WHERE id=$1", [link])).kind, kind);
    }
  });

  await t.test("a new supplier lists, adds, publishes and counts its own products, outside the shop", async () => {
    const { person, application, link } = await sent("supplier", "test-trader");
    good(await decideApplication(reviewer, application.id, application.revision, "approve"));
    const owner = await app.member(person.accountId, link);
    const made = good(await createProduct(owner, {
      nameAr: "كرتون", nameEn: "Carton", descriptionAr: "كرتون تجريبي", descriptionEn: "Fictional carton",
      priceMinor: 5000, currency: "SAR",
    }, randomUUID()));
    assert.equal(good(await changeProduct(owner, made.id, "publish", "1")).status, "published");
    assert.equal(await count("souqak.public_catalog", `slug='${made.slug}'`), 0, "traders only");

    const { membershipVersion: version } = await app.one(
      "SELECT membership_version AS \"membershipVersion\" FROM inventory.entitlements WHERE merchant_id=$1 LIMIT 1", [link]);
    const { rows: [counted] } = await owner.query("SELECT outcome FROM inventory.adjust_stock($1,$2,$3,$4,'0','7')",
      [person.accountId, link, version, made.id]);
    assert.equal(counted.outcome, "ok");
    assert.deepEqual(good(await listProducts(owner, { stock: "in" })).items.map(p => [p.id, p.stock]), [[made.id, 7]]);

    // Stock per size or colour asks for the supplier's own stock right.
    const { rows: [options] } = await owner.query("SELECT souqak.set_option_stock($1,'[]') AS answer", [made.id]);
    assert.equal(options.answer.outcome, "ok");
  });

  await t.test("a double click does everything once", async () => {
    const name = "omar", person = app.person(name);
    const [first, second] = [good(await startApplication(person, "vendor")), good(await startApplication(person, "factory"))];
    assert.deepEqual([second.id, second.kind, second.revision], [first.id, "vendor", "1"]);
    for (let click = 0; click < 2; click++)
      assert.equal(good(await saveApplication(person, first.id, "1", "person", answers.person)).revision, "2");
    assert.equal(await lines(first.id), 2);
    let now = first;
    for (const step of ["activities", "store", "address"])
      now = good(await saveApplication(person, first.id, String(Number(now.revision) + (step === "activities")), step,
        step === "store" ? { ...answers.store, link: "omar-shop" } : answers[step]));
    now = good(await saveApplication(person, first.id, now.revision, "documents", [await upload(person)]));
    const both = [good(await sendApplication(person, first.id, now.revision)), good(await sendApplication(person, first.id, now.revision))];
    assert.deepEqual(both[0], both[1]);
    assert.equal(await lines(first.id, "send"), 1);

    const before = await businessRows();
    for (let click = 0; click < 2; click++)
      assert.equal(good(await decideApplication(reviewer, first.id, both[0].revision, "approve")).storeId, "omar-shop");
    assert.deepEqual(await businessRows(), before.map((rows, at) => rows + [1, 1, 1, 4, 2][at]));
    assert.equal(await lines(first.id, "approve"), 1);
    // Another person with the same old page did not do this, so they get the conflict.
    const head = await app.staff("head");
    assert.equal(why(await decideApplication(head, first.id, both[0].revision, "approve")), "stale");
    assert.equal(why(await decideApplication(reviewer, first.id, both[0].revision, "refuse", "Too late")), "stale");
  });

  await t.test("the second editor gets a conflict and overwrites nothing", async () => {
    const { person, application } = await filled();
    const { id, revision } = application;
    good(await saveApplication(person, id, revision, "activities", ["toys"]));
    const late = await saveApplication(person, id, revision, "activities", ["beauty"]);
    assert.deepEqual([late.code, late.revision], ["stale", String(Number(revision) + 1)]);
    assert.equal((await sendApplication(person, id, revision)).code, "stale");
    assert.deepEqual(good(await readApplication(person)).steps.activities, ["toys"]);
    // The decision is about the version the staff member read.
    const ready = good(await sendApplication(person, id, late.revision));
    assert.equal(why(await decideApplication(reviewer, id, late.revision, "approve")), "stale");
    good(await decideApplication(reviewer, id, ready.revision, "ask", "Which toys?"));
    good(await saveApplication(person, id, String(Number(ready.revision) + 1), "activities", ["home"]));
    assert.equal(why(await decideApplication(reviewer, id, ready.revision, "approve")), "stale");
  });

  await t.test("staff ask for more, the person answers, and a refusal says why", async () => {
    const { person, application: { id, revision } } = await sent();
    assert.equal(why(await saveApplication(person, id, revision, "activities", ["toys"])), "closed");
    const asked = good(await decideApplication(reviewer, id, revision, "ask", " Please add the licence. "));
    let mine = good(await readApplication(person));
    assert.deepEqual([mine.status, mine.reason], ["more", "Please add the licence."]);
    assert.equal(why(await decideApplication(reviewer, id, asked.revision, "approve")), "closed", "not sent again yet");
    assert.equal(why(await saveApplication(person, id, mine.revision, "kind", "factory")), "closed");
    mine = good(await saveApplication(person, id, mine.revision, "activities", ["toys"]));
    mine = good(await sendApplication(person, id, mine.revision));
    assert.deepEqual([mine.status, mine.reason], ["submitted", null]);
    const refused = good(await decideApplication(reviewer, id, mine.revision, "refuse", "Outside our countries"));
    assert.deepEqual([refused.status, refused.storeId], ["refused", null]);
    assert.equal(good(await readApplication(person)).reason, "Outside our countries");
    assert.equal(why(await decideApplication(reviewer, id, refused.revision, "approve")), "closed");
    assert.equal(why(await sendApplication(person, id, refused.revision)), "closed");

    const { history } = good(await openApplication(reader, id));
    assert.deepEqual(history.filter(line => line.actor === "reviewer").map(line => [line.action, line.note]),
      [["refuse", "Outside our countries"], ["ask", "Please add the licence."]]);
    // The refused one stays as it is. The person may start a new one.
    const again = good(await startApplication(person, "vendor"));
    assert.notEqual(again.id, id);
    assert.equal(good(await readApplication(person)).id, again.id);
  });

  await t.test("another person can neither read nor change an application", async () => {
    const { application } = await sent();
    const outsider = app.person("outsider");
    assert.equal(good(await readApplication(outsider)), null);
    assert.equal(why(await saveApplication(outsider, application.id, application.revision, "activities", ["toys"])), "missing");
    assert.equal(why(await sendApplication(outsider, application.id, application.revision)), "missing");
    for (const name of [null, "nobody"])
      assert.equal(why(await readApplication({ ...app.person(name), accountId: "outsider" })), "denied");
  });

  await t.test("a store owner has no staff right, whatever the server believes", async () => {
    const { application } = await sent();
    const before = [await businessRows(), await lines(application.id)];
    for (const [name, granted] of [["sara", undefined], ["sara", rights], ["outsider", rights], ["reader", ["staff.application.read"]]]) {
      const staff = await app.staff(name, granted);
      assert.equal(why(await decideApplication(staff, application.id, application.revision, "approve")), "denied", name);
      assert.equal(why(await openDocument(staff, application.id, "f-1")), "denied");
      assert.equal(why(await change(staff, "omar", "give", "staff.application.read")), "denied");
      assert.equal(why(await listStaff(staff)), "denied");
      if (name === "reader") continue;
      assert.equal(why(await listApplications(staff)), "denied");
      assert.equal(why(await openApplication(staff, application.id)), "denied");
    }
    const lying = await app.staff("reader", rights);
    assert.equal(why(await decideApplication(lying, application.id, application.revision, "approve")), "denied");
    assert.deepEqual([await businessRows(), await lines(application.id)], before);
    await assert.rejects(db.query("UPDATE souqak.memberships SET permissions=permissions || $1 WHERE user_id='sara'",
      [["staff.application.review"]]), { code: "23514" });
  });

  await t.test("nobody decides on their own application", async () => {
    const person = app.person("reviewer");
    let mine = good(await startApplication(person, "vendor"));
    for (const [step, value] of Object.entries({ ...answers, store: { ...answers.store, link: "own-shop" },
      documents: [await upload(person)] }))
      mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    mine = good(await sendApplication(person, mine.id, mine.revision));
    for (const [action, reason] of [["approve"], ["ask", "?"], ["refuse", "no"]])
      assert.equal(why(await decideApplication(reviewer, mine.id, mine.revision, action, reason)), "own");
    good(await decideApplication(await app.staff("head"), mine.id, mine.revision, "refuse", "Not now"));
  });

  await t.test("every look at an application leaves a line first", async () => {
    const { person, application } = await sent();
    good(await listApplications(reader));
    assert.equal(await lines(application.id, "look"), 0, "the list holds no personal data");
    assert.ok(!JSON.stringify(good(await listApplications(reader))).includes("Example"));
    for (const staff of [reader, reviewer]) good(await openApplication(staff, application.id));
    const { rows } = await db.query("SELECT actor, revision FROM service_private.history WHERE about_id=$1 AND action='look' ORDER BY id", [application.id]);
    assert.deepEqual(rows, ["reader", "reviewer"].map(actor => ({ actor, revision: Number(application.revision) })));
    // No line, no data.
    await db.exec("ALTER TABLE service_private.history ADD CONSTRAINT no_looks CHECK (action <> 'look') NOT VALID");
    assert.equal(why(await openApplication(reader, application.id)), "unavailable");
    await db.exec("ALTER TABLE service_private.history DROP CONSTRAINT no_looks");
    // A draft belongs to the person alone.
    const { application: draft } = await filled();
    assert.equal(why(await openApplication(reviewer, draft.id)), "missing");
    assert.equal(why(await decideApplication(reviewer, draft.id, draft.revision, "approve")), "missing");
    assert.deepEqual(why(await listApplications(reviewer, "draft")), { status: "invalid" });
    assert.ok(good(await readApplication(person)).id === application.id);
  });

  await t.test("a link belongs to the first who sends it, and a used store id never returns", async () => {
    const [first, second] = [await filled("vendor", "same-link"), await filled("vendor", "same-link")];
    good(await sendApplication(first.person, first.application.id, first.application.revision));
    const taken = { link: "taken" };
    assert.deepEqual(why(await sendApplication(second.person, second.application.id, second.application.revision)), taken);
    const save = (link, from = second) => saveApplication(from.person, from.application.id, from.application.revision,
      "store", { ...answers.store, link });
    assert.deepEqual(why(await save("same-link")), taken);
    assert.deepEqual(why(await save("x".repeat(41))), { link: "too_long" });
    // Nor can a store take the link that an applicant waits for, or the id of another store.
    const refusal = async (store, link) => (await app.one("SELECT souqak.handle_refusal($1,$2) AS no", [store, link])).no;
    assert.deepEqual([await refusal("test-shop", "same-link"), await refusal("other", "test-shop"),
      await refusal("test-shop", "free-link")], ["taken", "taken", null]);
    // Ids of a running store, a closed one, a removed one, a team without a store and a directory profile.
    await db.exec(`INSERT INTO souqak.stores VALUES ('closed-shop',false),('gone-shop',true);
      DELETE FROM souqak.stores WHERE id='gone-shop';
      INSERT INTO team_private.state VALUES ('team-only',0,'{"members":[["x",{}]],"pending":[],"events":[]}');
      INSERT INTO directory.identifiers VALUES ('profile-only',false)`);
    // And a link that a store has taken for its page, or that the site needs.
    await db.exec("INSERT INTO souqak.store_handles VALUES ('taken-handle','test-shop')");
    for (const link of ["test-shop", "closed-shop", "gone-shop", "team-only", "profile-only", "taken-handle", "wishlist"])
      assert.deepEqual(why(await save(link)), taken, link);
    assert.equal(good(await readApplication(second.person)).revision, second.application.revision);

    // While staff wait for an answer the link stays reserved, and changing it reserves the new one.
    const rival = await sent("vendor", "rival-link");
    const asked = good(await decideApplication(reviewer, rival.application.id, rival.application.revision, "ask", "?"));
    rival.application = { ...rival.application, revision: asked.revision };
    assert.deepEqual(why(await save("same-link", rival)), taken);
    good(await save("new-link", rival));
    assert.deepEqual(why(await save("new-link")), taken);
    good(await save("rival-link"));
    // A refusal sets the link free.
    good(await decideApplication(reviewer, first.application.id,
      good(await readApplication(first.person)).revision, "refuse", "No"));
    good(await sendApplication((await filled("vendor", "same-link")).person, ...await (async () => {
      const { rows: [row] } = await db.query("SELECT id, revision::text FROM service_private.applications WHERE link='same-link' AND status='draft'");
      return [row.id, row.revision];
    })()));
  });

  await t.test("approval that cannot finish leaves nothing behind", async () => {
    const { person, application, link } = await sent();
    const state = async () => [await businessRows(), await lines(application.id), good(await readApplication(person))];
    const before = await state();
    // The last table that approval fills, so everything before it was already written.
    for (const table of ["souqak.memberships", "team_private.state", "appearance_private.publish_entitlements"]) {
      await db.exec(`ALTER TABLE ${table} ADD CONSTRAINT broken CHECK (merchant_id <> '${link}')`);
      assert.equal(why(await decideApplication(reviewer, application.id, application.revision, "approve")), "unavailable");
      await db.exec(`ALTER TABLE ${table} DROP CONSTRAINT broken`);
      assert.deepEqual(await state(), before, table);
    }
    await db.query("INSERT INTO souqak.stores VALUES ($1,true)", [link]);
    assert.equal(why(await decideApplication(reviewer, application.id, application.revision, "approve")), "taken");
    assert.equal(await count("souqak.memberships", `merchant_id='${link}'`), 0);
    // Staff can still ask the person for another link.
    good(await decideApplication(reviewer, application.id, application.revision, "ask", "Please choose another link"));
  });

  await t.test("an application names its own uploaded files, and the files are exactly those", async () => {
    const { person, application } = await filled();
    const { id } = application;
    let { revision } = application;
    const save = async (step, value) => {
      const result = await saveApplication(person, id, revision, step, value);
      if (result.ok) ({ revision } = result.value);
      return result;
    };
    const [one, two] = [await upload(person, "application-document", "licence.pdf"),
      await upload(person, "application-document", "id.pdf")];
    const picture = await upload(person, "application-picture", "logo.png");
    const stranger = app.person("outsider");
    const theirs = await upload(stranger);
    for (const wrong of [[one, theirs], [one, "f-1"], [picture]])
      assert.deepEqual(why(await save("documents", wrong)), { documents: "invalid" });
    assert.deepEqual(why(await save("store", { ...answers.store, link: application.steps.store.link, logoId: one })),
      { logoId: "invalid" });
    const [{ id: held }] = application.steps.documents;
    assert.deepEqual((await db.query("SELECT id FROM souqak.files WHERE parent_id=$1", [id])).rows, [{ id: held }], "only the one from before");

    let mine = good(await save("documents", [one, two]));
    assert.deepEqual(mine.steps.documents, [{ id: one, name: "licence.pdf", bytes: 1000 }, { id: two, name: "id.pdf", bytes: 1000 }]);
    mine = good(await save("store", { ...answers.store, link: mine.steps.store.link, logoId: picture, coverId: picture }));
    const last = mine.revision;
    assert.equal(good(await saveApplication(person, id, last, "documents", [one, two])).revision, last, "nothing changed");
    assert.equal(await opened(person, one), "waiting", "the applicant sees it");
    assert.equal(await opened(stranger, one), "missing");
    const staffPerson = app.person("reviewer");
    assert.equal(await opened(staffPerson, one), "missing", "not sent yet");

    mine = good(await sendApplication(person, id, revision));
    assert.equal(await opened(staffPerson, one), "missing", "no line yet, no file");
    good(await openApplication(reader, id));
    assert.equal(await opened(app.person("reader"), one), "missing", "reading is not reviewing");
    good(await openDocument(reviewer, id, two));
    assert.equal(await opened(staffPerson, one), "waiting");
    assert.equal(await upload(person, "application-document", "late.pdf", id), "denied", "sent is sent");

    // While staff wait for an answer the person changes the files, and staff wait with them.
    const asked = good(await decideApplication(reviewer, id, mine.revision, "ask", "One paper only"));
    revision = asked.revision;
    assert.equal(await opened(staffPerson, one), "missing");
    good(await openApplication(reviewer, id));
    assert.equal(await opened(staffPerson, one), "missing", "not even with a line while it is being edited");
    mine = good(await save("documents", [two]));
    assert.equal(await count("souqak.files", `id='${one}'`), 0, "what is no longer named is deleted");
    mine = good(await sendApplication(person, id, mine.revision));

    // Deleted through the files route after it was saved: nothing is approved without it.
    await db.query("UPDATE souqak.files SET scan='refused' WHERE id=$1", [two]);
    const before = await businessRows();
    assert.deepEqual(why(await decideApplication(reviewer, id, mine.revision, "approve")), { documents: "invalid" });
    assert.deepEqual(await businessRows(), before);
    await db.query("UPDATE souqak.files SET scan='waiting' WHERE id=$1", [two]);

    good(await decideApplication(reviewer, id, mine.revision, "approve"));
    const link = mine.steps.store.link;
    const moved = (await db.query("SELECT id, merchant_id, person_id, purpose, parent_id FROM souqak.files WHERE merchant_id=$1 ORDER BY purpose", [link])).rows;
    assert.deepEqual(moved.map(f => [f.id, f.person_id, f.purpose, f.parent_id]),
      [[two, null, "store-document", "documents"], [picture, null, "store-picture", "logo"]]);
    const { page } = good(await readPage(await app.member(person.accountId, link)));
    assert.deepEqual([page.profile.logoFileId, "coverFileId" in page.profile], [picture, false], "one file for both stays the logo");
    const owner = await app.member(person.accountId, link);
    assert.equal(await opened(owner, two), "waiting", "now the store's");
    assert.equal(await opened(staffPerson, two), "missing");
    assert.equal(good(await readSetup(owner)).steps.find(step => step.name === "documents").state, "done");
  });

  await t.test("staff rights are given one by one, never to oneself and never beyond one's own", async () => {
    const head = await app.staff("head"), target = "outsider";
    const give = (staff, right, who = target, action = "give") => change(staff, who, action, right);
    for (let click = 0; click < 2; click++)
      assert.deepEqual(good(await give(head, rights[0])),
        { personId: target, active: true, permissions: [rights[0]], version: await version(target) });
    assert.equal(await lines(target), 1);
    good(await listApplications(await app.staff(target)));
    assert.equal(why(await give(await app.staff(target), rights[0], "omar")), "denied");

    // Someone who may give rights, but holds only this one.
    good(await give(head, "staff.rights.manage"));
    const helper = await app.staff(target);
    assert.equal(why(await give(helper, "staff.application.review", "omar")), "beyond");
    assert.equal(why(await give({ ...helper, granted: rights }, "staff.application.review", "omar")), "beyond");
    good(await give(helper, "staff.application.read", "omar"));
    for (const [staff, name] of [[head, "head"], [helper, target]])
      for (const [action, right] of [["give", rights[0]], ["withdraw", "staff.rights.manage"], ["end", undefined]]) {
        assert.equal(why(await change(staff, name, action, right)), "own");
        assert.equal(why(await change({ ...staff, accountId: "someone" }, name, action, right)), "own", "in the database too");
      }
    assert.equal(why(await give(head, rights[0], "nobody")), "missing");
    for (const right of ["vendor.catalog.read", "shopper.basket.own", "staff.unknown.read", 7])
      assert.deepEqual(why(await give(head, right)), { permission: "invalid" });
    assert.deepEqual(why(await change(head, target, "end", rights[0])), { permission: "not_supported" });

    // Only head may give the review right, so head cannot lose it, nor the right to give it.
    const held = async () => (await app.staff("head")).granted.toSorted();
    for (const [action, right] of [["withdraw", "staff.application.review"], ["withdraw", "staff.rights.manage"], ["end"]])
      assert.equal(why(await change(helper, "head", action, right)), "last", `${action} ${right}`);
    assert.deepEqual(await held(), rights.toSorted());
    good(await give(head, "staff.application.review"));
    // Whoever makes a change stays, so one person who may give rights always remains.
    good(await give(helper, "staff.rights.manage", "head", "withdraw"));
    assert.equal(why(await give(head, "staff.rights.manage", target, "withdraw")), "denied", "head's old page no longer counts");
    assert.equal(await count("souqak.staff", "active AND 'staff.rights.manage' = ANY(permissions)"), 1);
    assert.equal(why(await change(helper, target, "end")), "own");

    // Ending someone takes everything, and old rights do not come back with a new one.
    good(await change(helper, "head", "end"));
    good(await change(helper, "head", "end"));
    assert.deepEqual((await app.staff("head")).granted, []);
    assert.deepEqual(good(await give(helper, rights[0], "head")).permissions, [rights[0]]);
    await db.query("UPDATE souqak.staff SET active=false, permissions=$1 WHERE user_id='head'", [rights]);
    assert.deepEqual(good(await give(helper, rights[0], "head")).permissions, [rights[0]]);
    assert.equal(good(await give(helper, rights[0], "sara", "withdraw")), null, "sara never was staff");
    assert.equal(await count("souqak.staff", "user_id='sara'"), 0);

    const people = good(await listStaff(helper));
    assert.deepEqual(people.find(person => person.personId === "head").history.map(line => [line.actor, line.action, line.note]), [
      [target, "give", rights[0]], [target, "give", rights[0]], [target, "end", rights.slice(0, 2).join(" ")],
      [target, "withdraw", "staff.rights.manage"],
    ]);
  });

  await t.test("the setup list says what is done, open and unknown", async () => {
    const owner = await app.member("sara", "test-shop");
    const states = value => Object.fromEntries(value.steps.map(step => [step.name, step.state]));
    let now = good(await readSetup(owner));
    assert.deepEqual([states(now), now.done], [{ product: "done", details: "done", documents: "done", shipping: "open" }, 3]);
    good(await addSetting(owner, "zone", randomUUID(), { country: "SA", priceMinor: 1500 }));
    now = good(await readSetup(owner));
    assert.deepEqual([now.steps.at(-1), now.done], [{ name: "shipping", state: "done" }, 4]);
    await db.query("UPDATE service_private.applications SET steps = steps || $1 WHERE store_id='test-shop'",
      [{ documents: [{ id: "f-1", name: "a.pdf", bytes: 1 }] }]);
    await db.exec("UPDATE souqak.products SET published=false WHERE merchant_id='test-shop'; UPDATE souqak.store_zones SET active=false WHERE merchant_id='test-shop'");
    assert.deepEqual(states(good(await readSetup(owner))),
      { product: "open", details: "done", documents: "done", shipping: "open" });

    // A store from before the applications: nobody can say, so nothing counts as done.
    await db.exec("INSERT INTO souqak.stores VALUES ('old-shop',true); INSERT INTO souqak.memberships VALUES ('omar','old-shop',true,'{vendor.setup.read}'),('sara','old-shop',true,'{vendor.catalog.read}')");
    now = good(await readSetup(await app.member("omar", "old-shop")));
    assert.equal(now.openedAt, null, "nobody knows when it opened");
    assert.deepEqual([states(now), now.done], [{ product: "open", details: "unknown", documents: "unknown", shipping: "open" }, 0]);
    assert.equal(why(await readSetup(await app.member("sara", "old-shop"))), "denied");
    assert.equal(why(await readSetup(await app.member("sara", "old-shop", ["vendor.setup.read"]))), "denied");
    assert.equal(why(await readSetup(await app.member("omar", "test-shop", ["vendor.setup.read"]))), "denied");
  });

  await t.test("an application that waits for an answer can still be refused, which frees the link", async () => {
    const { person, application, link } = await sent();
    const asked = good(await decideApplication(reviewer, application.id, application.revision, "ask", "Licence?"));
    assert.equal(why(await decideApplication(reviewer, application.id, asked.revision, "approve")), "closed");
    assert.equal(good(await decideApplication(reviewer, application.id, asked.revision, "refuse", "No answer")).status, "refused");
    const other = await filled("vendor", link);
    good(await sendApplication(other.person, other.application.id, other.application.revision));
    assert.notEqual(good(await startApplication(person, "vendor")).id, application.id);
  });

  await t.test("who only reads sees how many documents, never which", async () => {
    const { person, application } = await filled();
    const [seven, eight] = [await upload(person, "application-document", "secret-one.pdf"),
      await upload(person, "application-document", "secret-two.pdf")];
    let mine = good(await saveApplication(person, application.id, application.revision, "documents", [seven, eight]));
    mine = good(await sendApplication(person, mine.id, mine.revision));
    good(await openDocument(reviewer, mine.id, seven));
    const seen = good(await openApplication(reader, mine.id));
    assert.equal(seen.application.steps.documents, 2);
    assert.ok(![/secret/, seven, eight].some(part => JSON.stringify(seen).search(part) >= 0), JSON.stringify(seen));
    const whole = good(await openApplication(reviewer, mine.id));
    assert.equal(whole.application.steps.documents.length, 2);
    assert.ok(whole.history.some(line => line.action === "look" && line.note === seven));
  });

  await t.test("staff see what was sent, not what is being typed", async () => {
    const { person, application, link } = await sent();
    const asked = good(await decideApplication(reviewer, application.id, application.revision, "ask", "?"));
    good(await saveApplication(person, application.id, asked.revision, "store", { ...answers.store, name: "Half typed", link }));
    assert.equal(good(await openApplication(reader, application.id)).application.steps.store.name, answers.store.name);
    const row = good(await listApplications(reader, "more")).find(item => item.id === application.id);
    assert.equal(row.storeName, answers.store.name);
    assert.equal(good(await readApplication(person)).steps.store.name, "Half typed");
  });

  await t.test("saving over and over neither adds lines nor hides the decisions", async () => {
    const { person, application: { id, revision } } = await sent();
    let mine = good(await decideApplication(reviewer, id, revision, "ask", "Which toys?"));
    mine = good(await saveApplication(person, id, mine.revision, "activities", ["toys"]));
    const before = await lines(id);
    assert.equal(good(await saveApplication(person, id, mine.revision, "activities", ["toys"])).revision, mine.revision);
    assert.equal(await lines(id), before, "nothing changed");
    for (let n = 0; n < 101; n++)
      mine = good(await saveApplication(person, id, mine.revision, "activities", [n % 2 ? "toys" : "home"]));
    const { history } = good(await openApplication(reader, id));
    assert.ok(history.some(line => line.action === "ask" && line.note === "Which toys?"));
    assert.equal(history.filter(line => line.action === "save").length, 100 - history.filter(line => line.action === "look").length);
  });

  await t.test("the next page starts where the last one ended, even when that one was sent again", async () => {
    await db.exec("UPDATE service_private.applications SET status='refused' WHERE status='submitted'");
    const made = [];
    for (let n = 0; n < 3; n++) made.push(await sent());
    const first = good(await listApplications(reviewer));
    assert.deepEqual(first.map(row => row.id), made.map(one => one.application.id));
    const [{ person, application }] = made;
    const asked = good(await decideApplication(reviewer, application.id, application.revision, "ask", "?"));
    good(await sendApplication(person, application.id, asked.revision));
    const next = good(await listApplications(reviewer, "submitted", application.id, first[0].sentAt));
    assert.deepEqual(next.map(row => row.id), [made[1], made[2], made[0]].map(one => one.application.id));
    assert.deepEqual(why(await listApplications(reviewer, "submitted", application.id)), { afterAt: "required" });
    assert.deepEqual(why(await listApplications(reviewer, "submitted", application.id, "2026-13-40T00:00:00.000Z")),
      { afterAt: "invalid" });
  });

  await t.test("an old page of staff rights changes nothing", async () => {
    for (const name of ["x", "boss"]) await app.addPerson(name);
    await db.query("INSERT INTO souqak.staff VALUES ('boss',true,$1)", [rights]);
    const boss = await app.staff("boss");
    good(await change(boss, "x", "give", rights[0]));
    const page = await version("x");
    good(await change(boss, "x", "end"));
    const late = await changeStaff(boss, "x", "give", rights[1], page);
    assert.deepEqual([late.code, late.revision], ["stale", await version("x")]);
    assert.equal(why(await changeStaff(boss, "x", "give", rights[0], page)), "stale", "the same right does not come back");
    assert.deepEqual((await app.staff("x")).granted, []);
    good(await changeStaff(boss, "x", "end", undefined, page), "already so: nothing to change");
    assert.deepEqual(why(await changeStaff(boss, "x", "give", rights[0], undefined)), { version: "required" });
  });

  await t.test("nothing is sent or approved while a document that Souqak asks for is missing", async () => {
    const { person, application } = await filled();
    const { id } = application;
    const [paper] = application.steps.documents;
    // Saad's list, once there is one: a document says what it is.
    await db.exec(`INSERT INTO service_private.document_types VALUES
      ('vendor','trade-licence',1,'السجل','Licence',true), ('vendor','other',2,'أخرى','Other',false),
      ('supplier','mill-paper',1,'ورقة','Paper',true)`);
    const send = revision => sendApplication(person, id, revision, true);
    const save = (revision, value) => saveApplication(person, id, revision, "documents", value);
    assert.deepEqual(why(await send(application.revision)), { "documents.trade-licence": "required" });
    assert.equal(why(await sendApplication(person, id, application.revision)), "uploads_closed");
    for (const wrong of [[{ id: paper.id, type: "mill-paper" }], [{ id: paper.id, type: "nothing" }], [{ id: paper.id }],
      [paper.id, { id: paper.id, type: "other" }], [{ id: paper.id, type: "other", more: 1 }]])
      assert.deepEqual(why(await save(application.revision, wrong)), { documents: "invalid" }, JSON.stringify(wrong));
    let mine = good(await save(application.revision, [{ id: paper.id, type: "other" }]));
    assert.deepEqual(why(await send(mine.revision)), { "documents.trade-licence": "required" });
    const typed = [{ id: paper.id, type: "trade-licence" }];
    mine = good(await save(mine.revision, typed));
    assert.deepEqual([mine.steps.documents, mine.documentsAsked.types.map(one => one.code)],
      [[{ ...paper, type: "trade-licence" }], ["trade-licence", "other"]]);
    assert.equal(good(await save(mine.revision, typed)).revision, mine.revision, "the same again changes nothing");
    mine = good(await send(mine.revision));

    // The list grew while the application waited: it is not approved, staff ask for the paper.
    await db.exec("UPDATE service_private.document_types SET required=true WHERE code='other'");
    const before = await businessRows();
    assert.deepEqual(why(await decideApplication(reviewer, id, mine.revision, "approve")), { "documents.other": "required" });
    assert.deepEqual(await businessRows(), before);
    mine = good(await decideApplication(reviewer, id, mine.revision, "ask", "One more paper"));
    mine = good(await save(mine.revision, [...typed, { id: await upload(person), type: "other" }]));
    mine = good(await send(mine.revision));
    assert.equal(good(await decideApplication(reviewer, id, mine.revision, "approve")).status, "approved");
    await db.exec("DELETE FROM service_private.document_types");

    // One from before this rule, without any document.
    const old = await sent();
    await db.query("UPDATE service_private.applications SET steps=steps-'documents', sent_steps=sent_steps-'documents' WHERE id=$1", [old.application.id]);
    assert.deepEqual(why(await decideApplication(reviewer, old.application.id, old.application.revision, "approve")), { documents: "required" });
  });

  await t.test("documents added to the store after approval finish the setup step", async () => {
    const { person, application, link } = await filled();
    await db.exec("UPDATE service_private.document_rules SET at_least=0");
    const bare = good(await saveApplication(person, application.id, application.revision, "documents", []));
    application.revision = good(await sendApplication(person, bare.id, bare.revision)).revision;
    good(await decideApplication(reviewer, application.id, application.revision, "approve"));
    const owner = await app.member(person.accountId, link);
    const step = async () => good(await readSetup(owner)).steps.find(one => one.name === "documents").state;
    await db.exec("UPDATE service_private.document_rules SET at_least=1");
    assert.equal(await step(), "open");
    assert.ok(owner.memberships[0].permissions.includes("business.document.write"));
    await db.query(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, sha256,
      storage_key, uploaded_by, upload_key) VALUES ('f-'||gen_random_uuid(),$1,'store-document','documents',1,'licence.pdf',
      'application/pdf',10,repeat('a',64),gen_random_uuid(),$2,gen_random_uuid())`, [link, person.accountId]);
    assert.equal(await step(), "done");
  });

  await t.test("staff approve or refuse a product through the server, while the approval is on", async () => {
    await app.addPerson("judge");
    await db.query("INSERT INTO souqak.staff VALUES ('judge',true,$1)", [["staff.listing.review", "staff.listing.manage"]]);
    const [judge, owner] = [await app.staff("judge"), await app.member("sara", "test-shop")];
    assert.deepEqual(good(await listWaiting(judge)), { isOn: false, products: [] });
    assert.deepEqual(good(await setListingReview(judge, true)), { isOn: true });
    const made = good(await createProduct(owner, {
      nameAr: "طبق", nameEn: "Plate", descriptionAr: "وصف", descriptionEn: "Fictional plate",
      priceMinor: 900, currency: "SAR",
    }, randomUUID()));
    const sentIn = good(await changeProduct(owner, made.id, "publish", made.revision));
    const { products: [row] } = good(await listWaiting(judge));
    assert.deepEqual([row.id, row.storeId, row.own], [made.id, "test-shop", false]);
    assert.equal(why(await listWaiting(await app.staff("reader", ["staff.listing.review"]))), "denied", "in the database too");
    for (let click = 0; click < 2; click++) {
      const refused = good(await decideListing(judge, made.id, sentIn.revision, "refuse", "Blurred picture"));
      assert.deepEqual([refused.status, refused.refusal], ["draft", "Blurred picture"]);
    }
    assert.equal(why(await decideListing(judge, made.id, sentIn.revision, "approve", undefined, [])), "stale");
    assert.deepEqual(good(await setListingReview(judge, false)), { isOn: false });
  });

  await t.test("who accepts an invitation can work in the store, until they are removed", async () => {
    const newcomer = randomUUID();
    await app.addPerson(newcomer);
    const pool = { connect: async () => ({
      query: async (sql, values) => {
        const { rows, affectedRows } = await db.query(sql, values);
        return { rows, rowCount: affectedRows ?? null };
      },
      release: () => {},
    }) };
    const sessions = { resolve: who => ({ accountId: who, expiresAt: 1e13 }) };
    const team = createTeamRepository(pool, sessions, "test-shop", () => 1, () => true);
    const held = () => app.one("SELECT active, permissions FROM souqak.memberships WHERE user_id=$1", [newcomer]);
    const owners = () => app.one("SELECT active, permissions FROM souqak.memberships WHERE user_id='sara' AND merchant_id='test-shop'");
    const before = await owners();

    const grant = { manage: false, owner: false, permissions: ["vendor.catalog.read", "vendor.team.invite"] };
    const code = await team.issueInvitation("sara", newcomer, grant);
    assert.equal(await held(), undefined, "an invitation alone gives nothing");
    assert.equal(await team.acceptInvitation(newcomer, code), true);
    assert.deepEqual(await held(), { active: true, permissions: grant.permissions });
    assert.equal((await app.member(newcomer, "test-shop")).memberships.length, 1);

    // Stock rows follow the right to change stock, at the version the team record holds now.
    const rows = () => app.count("inventory.entitlements", `user_id='${newcomer}'`);
    assert.equal(await rows(), 0, "no stock right, no stock row");
    assert.equal(await team.change((await team.read()).revision, "sara", newcomer,
      { ...grant, permissions: ["vendor.catalog.read", "vendor.stock.write"] }), true);
    assert.equal(await rows(), 2);
    const { version } = await app.one("SELECT membership_version AS version FROM inventory.entitlements WHERE user_id=$1 LIMIT 1",
      [newcomer]);
    const worker = await app.member(newcomer, "test-shop");
    const { id: cup } = await app.one("SELECT id FROM souqak.products WHERE merchant_id='test-shop' LIMIT 1");
    await db.query("UPDATE souqak.products SET published=true WHERE id=$1", [cup]);
    const { rows: [seen] } = await worker.query("SELECT on_hand FROM inventory.read_stock($1,'test-shop',$2,$3)",
      [newcomer, version, cup]);
    assert.equal(seen.on_hand, "5");
    for (const table of ["dashboard.entitlements", "appearance_private.entitlements", "appearance_private.publish_entitlements"])
      assert.equal(await app.count(table, `user_id='${newcomer}'`), 0, table);

    assert.equal(await team.change((await team.read()).revision, "sara", newcomer,
      { ...grant, permissions: ["vendor.order.read"] }), true);
    assert.deepEqual(await held(), { active: true, permissions: ["vendor.order.read"] });
    assert.equal(await rows(), 0, "the right is gone, and so are the rows");
    assert.equal(await team.remove((await team.read()).revision, "sara", newcomer), true);
    assert.deepEqual(await held(), { active: false, permissions: [] });
    assert.deepEqual(await owners(), before, "nobody else changes");
  });

  await t.test("a manager gives no more than they hold now, and only in their own store", async () => {
    const [manager, worker] = [randomUUID(), randomUUID()];
    for (const id of [manager, worker]) await app.addPerson(id);
    const pool = { connect: async () => ({
      query: async (sql, values) => {
        const { rows, affectedRows } = await db.query(sql, values);
        return { rows, rowCount: affectedRows ?? null };
      },
      release: () => {},
    }) };
    const sessions = { resolve: who => ({ accountId: who, expiresAt: 1e13 }) };
    const team = createTeamRepository(pool, sessions, "test-shop", () => 1, () => true);
    const held = async who => (await app.one(
      "SELECT permissions FROM souqak.memberships WHERE user_id=$1 AND merchant_id='test-shop'", [who]))?.permissions;
    const change = async (by, who, permissions) =>
      team.change((await team.read()).revision, by, who, { manage: who === manager, owner: false, permissions });
    const join = async (by, who, permissions) => team.acceptInvitation(who, await team.issueInvitation(by, who,
      { manage: who === manager, owner: false, permissions }));

    const both = ["vendor.catalog.read", "vendor.order.read"];
    assert.equal(await join("sara", manager, [...both, "vendor.team.invite"]), true);
    assert.equal(await join(manager, worker, ["vendor.catalog.read"]), true);
    // Never held: the team code itself says no.
    assert.equal(await change(manager, worker, ["vendor.catalog.read", "vendor.stock.write"]), false);
    // More for themselves, or a change of the owner above them.
    assert.equal(await change(manager, manager, [...both, "vendor.stock.write"]), false);
    assert.equal(await change(manager, "sara", ["vendor.catalog.read"]), false);

    // Taken from the manager's membership, still named in the team record: the database says no, and
    // neither the record nor a membership changes.
    await db.query("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [manager, ["vendor.catalog.read"]]);
    const before = await team.read();
    await assert.rejects(change(manager, worker, both), /Team unavailable/);
    assert.deepEqual(await team.read(), before);
    assert.deepEqual(await held(worker), ["vendor.catalog.read"]);
    // The same for an invitation: what counts is what its writer holds when it is accepted.
    const late = randomUUID();
    await app.addPerson(late);
    const code = await team.issueInvitation(manager, late, { manage: false, owner: false, permissions: both });
    await assert.rejects(team.acceptInvitation(late, code), /Team unavailable/);
    assert.equal(await held(late), undefined);
    // What they still hold they may give, and the owner may give both.
    assert.equal(await change("sara", worker, both), true);
    assert.equal(await change(manager, worker, ["vendor.catalog.read"]), true, "taking away is allowed");
    assert.deepEqual(await held(worker), ["vendor.catalog.read"]);
    // A manager who was switched off gives nothing.
    await db.query("UPDATE souqak.memberships SET active=false WHERE user_id=$1", [manager]);
    await assert.rejects(change(manager, worker, both), /Team unavailable/);

    // The database owner corrects the record by hand: no person acts, so the last one is not blamed.
    await db.query(`UPDATE team_private.state SET payload = jsonb_set(payload, '{members}', (
        SELECT jsonb_agg(CASE WHEN m->>0 = $1 THEN jsonb_set(m, '{1,permissions}', $2::jsonb) ELSE m END)
        FROM jsonb_array_elements(payload->'members') m)) WHERE merchant_id = 'test-shop'`,
    [worker, JSON.stringify(both)]);
    assert.deepEqual(await held(worker), both);

    // Another store: this manager is not in its team, and the rights in their own store count for nothing there.
    const { rows: [far] } = await db.query(`SELECT s.merchant_id AS id, payload->'members'->0->>0 AS owner
      FROM team_private.state s WHERE merchant_id <> 'test-shop' LIMIT 1`);
    assert.ok(far, "a second store with a team");
    const elsewhere = createTeamRepository(pool, sessions, far.id, () => 1, () => true);
    const all = () => db.query("SELECT * FROM souqak.memberships WHERE merchant_id=$1 ORDER BY user_id", [far.id]);
    const untouched = (await all()).rows;
    await db.query("UPDATE souqak.memberships SET active=true WHERE user_id=$1", [manager]);
    assert.equal(await elsewhere.issueInvitation(manager, worker,
      { manage: false, owner: false, permissions: ["vendor.catalog.read"] }), null);
    assert.equal(await elsewhere.change((await elsewhere.read()).revision, manager, far.owner,
      { manage: true, owner: true, permissions: ["vendor.catalog.read"] }), false);
    assert.deepEqual((await all()).rows, untouched);
  });

  await t.test("no app role reaches the tables, and only the app calls the functions", async () => {
    const { rows: tables } = await db.query(`SELECT c.oid::regclass::text AS name, c.relrowsecurity AS rules FROM pg_class c
      WHERE c.relnamespace='service_private'::regnamespace AND c.relkind='r'`);
    const roles = ["sq_guest", "sq_member", "sq_publish", "sq_shopper", "sq_accounts", "app_login"];
    for (const { name, rules } of tables) {
      assert.equal(rules, true, name);
      const { rows } = await db.query(`SELECT role FROM unnest($1::text[]) AS role
        WHERE has_any_column_privilege(role, $2, 'SELECT, INSERT, UPDATE, REFERENCES')
          OR has_table_privilege(role, $2, 'DELETE, TRUNCATE, TRIGGER')`, [roles, name]);
      assert.deepEqual(rows, [], name);
    }
    const { rows } = await db.query(`SELECT p.proname AS name, array_agg(role ORDER BY role) FILTER
        (WHERE has_function_privilege(role, p.oid, 'EXECUTE')) AS roles
      FROM pg_proc p, unnest($1::text[]) AS role WHERE p.pronamespace='service_private'::regnamespace GROUP BY p.oid`, [roles]);
    const open = Object.fromEntries(rows.filter(row => row.roles).map(row => [row.name, row.roles.join(" ")]));
    assert.deepEqual(open, Object.fromEntries(["own_application", "start_application", "save_application",
      "send_application", "list_applications", "open_application", "decide_application", "list_staff", "change_staff", "find_person", "waiting_work",
      "setup_progress", "read_opening", "open_store", "list_cases", "open_assigned_case", "answer_case", "change_case",
      "open_case", "own_cases", "read_case", "write_case", "read_business_profile", "save_business_profile",
      "list_business_profile", "list_partners", "read_partner",
      "list_team", "add_person", "change_person", "own_invitations", "accept_invitation",
      "services_overview", "list_services", "read_service", "read_affiliates", "save_affiliate_rate",
      "model_times", "request_booking", "list_bookings",
      "staff_providers", "staff_provider", "save_provider", "check_provider",
      "staff_times", "add_times", "remove_time", "staff_bookings", "decide_booking"].map(name => [name, "app_login"])));
    for (const sql of ["SELECT * FROM service_private.applications", "SELECT * FROM service_private.history",
      "SELECT service_private.create_business(NULL)", "SELECT service_private.add_line('staff','x','give',1,'y')"])
      await assert.rejects(app.person("reviewer").query(sql), { code: "42501" }, sql);
  });
});
