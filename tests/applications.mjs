// Embedded PostgreSQL. Run with: node --test tests/applications.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readApplication, readSetup, saveApplication, sendApplication, startApplication } from "../lib/server/applications.ts";
import { changeProduct, createProduct } from "../lib/server/products.ts";
import {
  changeStaff, decideApplication, listApplications, listStaff, openApplication, openDocument, staffRights,
} from "../lib/server/staff.ts";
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

  /** A complete application of a fresh person, not sent yet. */
  async function filled(kind = "vendor", link = `shop-${randomUUID()}`) {
    const name = `p-${randomUUID()}`;
    await app.addPerson(name);
    const person = app.person(name);
    let application = good(await startApplication(person, kind));
    for (const [step, value] of Object.entries({ ...answers, store: { ...answers.store, link } }))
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
      { activities: "required", store: "required", address: "required" });

    mine = good(await readApplication(app.person("sara")));
    assert.deepEqual([mine.kind, mine.steps.person.phone], ["vendor", "+966500000000"]);
    for (const step of ["activities", "store", "address"])
      mine = good(await saveApplication(sara, mine.id, mine.revision, step, answers[step]));
    assert.equal(mine.steps.address.postalCode, "12345");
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
});
