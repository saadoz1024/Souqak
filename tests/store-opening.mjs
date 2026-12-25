// From the application to an open store, on embedded PostgreSQL. Run with: node --test tests/store-opening.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readApplication, readSetup, saveApplication, sendApplication, startApplication } from "../lib/server/applications.ts";
import { opening, openStore, readOpening } from "../lib/server/opening.ts";
import { changePlan, readPlan } from "../lib/server/plans.ts";
import { changeProduct, createProduct } from "../lib/server/products.ts";
import { publicSitePage, publishSitePage, readSitePage, saveSitePage } from "../lib/server/site.ts";
import { decideApplication, openApplication } from "../lib/server/staff.ts";
import { addSetting, publicStore, readSettings, savePage, readPage, stepSetting } from "../lib/server/store-settings.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

process.env.SOUQAK_PUBLIC_STORES = "1";

const answers = {
  person: { fullName: "Sara Example", phone: "+966500000000", language: "en" },
  activities: ["home"],
  address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "house", fullAddress: "Example street 1" },
};
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false, JSON.stringify(result)); return result.errors ?? result.code; };

test("a vendor opens the store", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db, one, count } = app;
  await app.addPerson("reviewer");
  await db.exec("INSERT INTO souqak.staff VALUES ('reviewer',true,'{staff.application.read,staff.application.review}')");
  const reviewer = await app.staff("reviewer");
  const guest = app.person(null).query;

  async function upload(person) {
    const keys = [randomUUID(), randomUUID()], id = `f-${randomUUID()}`;
    const content = { mediaType: "application/pdf", width: 1, height: 1, name: "a.pdf", bytes: 1000, sha256: "a".repeat(64) };
    const ask = async (call, values) => (await person.query(`SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    assert.equal((await ask("begin_upload($1,$2,NULL,'application-document',NULL,1000)", keys)).outcome, "ok");
    assert.equal((await ask("finish_upload($1,$2,NULL,'application-document',NULL,$3,$4::jsonb)",
      [...keys, id, JSON.stringify(content)])).outcome, "ok");
    return id;
  }
  /** A new person with an application that was sent. */
  async function sent(link, kind = "vendor", plan) {
    await app.addPerson(link);
    const person = app.person(link);
    let mine = good(await startApplication(person, kind));
    const steps = { ...answers, store: { name: link, link, description: "x" }, documents: [await upload(person)], ...(plan && { plan }) };
    for (const [step, value] of Object.entries(steps)) mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    return { person, application: good(await sendApplication(person, mine.id, mine.revision)) };
  }
  const approve = async ({ id }) => good(await decideApplication(reviewer, id,
    good(await openApplication(reviewer, id)).application.revision, "approve"));
  async function approved(link, kind, plan) {
    await approve((await sent(link, kind, plan)).application);
    return app.member(link, link);
  }
  const visible = async store => ({
    shop: await count("souqak.open_shops", `id='${store}'`),
    products: await count("souqak.public_catalog", `store_label='${store}'`),
    page: (await publicStore(guest, store)).ok, website: (await publicSitePage(guest, store, "home")).ok,
  });
  const nothing = { shop: 0, products: 0, page: false, website: false };

  // Each thing that a store needs, made with the same functions as the pages.
  const make = {
    async website(owner) {
      const page = good(await readPage(owner));
      good(await savePage(owner, page.revision, { profile: { handle: owner.merchantId, name: { ar: "", en: owner.merchantId } } }));
      const data = { root: { props: { accent: "#674096" } }, content: [{ type: "Heading", props: { id: "t", value: "Hello" } }] };
      const { revision, store } = good(await saveSitePage(owner, "home", "0", data));
      const seen = store ?? good(await readSitePage(owner, "home")).store;
      for (let click = 0; click < 2; click++)
        assert.equal(good(await publishSitePage(owner, "home", revision, seen.revision)).open, false, "published, not seen yet");
    },
    async product(owner) {
      const { id, revision } = good(await createProduct(owner, { nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب",
        descriptionEn: "Cup", priceMinor: 1200, currency: "SAR" }, randomUUID()));
      good(await changeProduct(owner, id, "publish", revision));
      return id;
    },
    shipping: async (owner, country = "SA") => good(await addSetting(owner, "zone", randomUUID(), { country, priceMinor: 1500 })),
    plan: async owner => good(await changePlan(owner,
      { action: "choose", revision: "0", key: randomUUID(), planId: "vendor-basic", period: "month" })),
  };

  await t.test("approval makes a store that shoppers do not see, and each missing thing is named", async () => {
    const owner = await approved("shop-one");
    assert.deepEqual(good(await readOpening(owner)),
      { open: false, openedAt: null, verified: true, missing: ["website", "product", "shipping", "plan"] });
    assert.equal(good(await readSetup(owner)).openedAt, null);
    assert.deepEqual(good(await readSetup(owner)).steps.at(-1), { name: "shipping", state: "open" });

    for (const [name, left] of [["website", ["product", "shipping", "plan"]], ["product", ["shipping", "plan"]],
      ["shipping", ["plan"]], ["plan", []]]) {
      assert.deepEqual(await openStore(owner), { ok: false, code: "not_ready", missing: [name, ...left] });
      await make[name](owner);
      assert.deepEqual(good(await readOpening(owner)), { open: false, openedAt: null, verified: true, missing: left });
      assert.deepEqual(await visible("shop-one"), nothing, `published things stay hidden: ${name}`);
    }
    assert.equal(good(await readSetup(owner)).steps.at(-1).state, "done");

    const open = good(await openStore(owner));
    assert.deepEqual([open.open, open.missing], [true, []]);
    assert.ok(Date.now() - Date.parse(open.openedAt) < 60_000);
    assert.deepEqual(await visible("shop-one"), { shop: 1, products: 1, page: true, website: true });
    assert.deepEqual(good(await openStore(owner)), open, "a second click changes nothing");
    assert.equal(good(await readSitePage(owner, "home")).open, true);
    assert.deepEqual(good(await readOpening(owner)), open);
    assert.equal(await count("souqak.setting_history", "subject='opening' AND merchant_id='shop-one' AND actor='shop-one'"), 1);
  });

  await t.test("what is taken away again counts as missing", async () => {
    const owner = await approved("shop-two");
    await make.website(owner);
    const product = await make.product(owner);
    await make.shipping(owner, "AE");
    await make.plan(owner);
    const missing = async () => good(await readOpening(owner)).missing;
    assert.deepEqual(await missing(), ["shipping"], "checkout takes only addresses in Saudi Arabia");
    const area = await make.shipping(owner);
    assert.deepEqual(await missing(), []);
    const row = good(await readSettings(owner, "zone")).rows.find(zone => zone.country === "SA");
    assert.ok(area && row);
    await db.query("UPDATE souqak.store_zones SET active=false WHERE id=$1", [row.id]);
    assert.deepEqual(await missing(), ["shipping"]);
    await db.query("UPDATE souqak.store_zones SET active=true WHERE id=$1", [row.id]);
    await db.query("UPDATE souqak.products SET published=false WHERE id=$1", [product]);
    assert.deepEqual(await missing(), ["product"]);
    await db.query("UPDATE souqak.products SET published=true WHERE id=$1", [product]);

    // A stopped plan lasts until its last day.
    good(await changePlan(owner, { action: "stop", revision: good(await readPlan(owner)).revision, key: randomUUID() }));
    assert.deepEqual(await missing(), []);
    await db.exec("UPDATE money.subscriptions SET period_start=period_start-40, period_end=(now() AT TIME ZONE 'Asia/Riyadh')::date WHERE merchant_id='shop-two'");
    assert.deepEqual(await missing(), ["plan"]);
    assert.deepEqual(await openStore(owner), { ok: false, code: "not_ready", missing: ["plan"] });
    await db.exec("UPDATE service_private.applications SET status='refused', store_id=NULL WHERE store_id='shop-two'");
    assert.deepEqual(await missing(), ["application", "plan"]);
    assert.deepEqual(await visible("shop-two"), nothing);
  });

  await t.test("Souqak can stop a store, before and after it opened", async () => {
    const owner = await app.member("shop-one", "shop-one");
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-one'");
    assert.deepEqual(await visible("shop-one"), nothing);
    assert.deepEqual([good(await readOpening(owner)).open, good(await readSitePage(owner, "home")).open], [false, false]);
    assert.equal(why(await openStore(owner)), "denied", "the vendor cannot undo it");
    assert.deepEqual(await visible("shop-one"), nothing);
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-one'");
    assert.equal((await visible("shop-one")).shop, 1, "it is open again as before");

    const waiting = await approved("shop-three", "vendor", { planId: "vendor-plus", period: "year" });
    for (const name of ["website", "product", "shipping"]) await make[name](waiting);
    assert.deepEqual(good(await readOpening(waiting)).missing, []);
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-three'");
    assert.equal(why(await openStore(waiting)), "denied");
    assert.equal((await one("SELECT is_open FROM souqak.stores WHERE id='shop-three'")).is_open, false);
  });

  await t.test("a store from before is open, and so is every other kind of business", async () => {
    await db.exec("INSERT INTO souqak.stores VALUES ('old-shop',true); INSERT INTO souqak.memberships VALUES ('shop-one','old-shop',true,'{vendor.setup.read,vendor.store.open}')");
    const old = await app.member("shop-one", "old-shop");
    const answer = { open: true, openedAt: null, verified: false, missing: [] };
    assert.deepEqual(good(await readOpening(old)), answer);
    assert.deepEqual(good(await openStore(old)), answer);
    for (const kind of ["supplier", "factory", "investor"]) {
      await approved(`new-${kind}`, kind);
      const row = await one("SELECT is_open, opened_at IS NOT NULL AS dated FROM souqak.stores WHERE id=$1", [`new-${kind}`]);
      assert.deepEqual(row, { is_open: true, dated: true }, kind);
    }
  });

  await t.test("investors do not see a store that is not open", async () => {
    const owner = await approved("shop-four");
    await db.exec("INSERT INTO souqak.investor_consent (merchant_id, sales, growth, orders, products, revision) VALUES ('shop-four',true,false,false,false,1)");
    const listed = async () => (await one("SELECT souqak.investor_listed('shop-four') AS listed")).listed;
    assert.equal(await listed(), false);
    for (const name of ["website", "product", "shipping", "plan"]) await make[name](owner);
    good(await openStore(owner));
    assert.equal(await listed(), true);
  });

  await t.test("reading and opening are two rights, on the server and in the database", async () => {
    await app.addPerson("clerk");
    await db.exec("INSERT INTO souqak.memberships VALUES ('clerk','shop-two',true,'{vendor.setup.read,vendor.store.publish}')");
    good(await readOpening(await app.member("clerk", "shop-two")));
    await app.addPerson("writer");
    await db.exec("INSERT INTO souqak.memberships VALUES ('writer','shop-two',true,'{vendor.store.read,vendor.store.write}')");
    const writer = await app.member("writer", "shop-two");
    assert.deepEqual([good(await readSitePage(writer, "home")).open, why(await readOpening(writer))], [false, "denied"]);
    const both = ["vendor.setup.read", "vendor.store.open"];
    for (const who of [await app.member("clerk", "shop-two"), await app.member("clerk", "shop-two", both),
      await app.member("clerk", "shop-one"), await app.member("clerk", "shop-one", both)])
      assert.equal(why(await openStore(who)), "denied");
    assert.equal(why(await readOpening(await app.member("clerk", "shop-one"))), "denied");
    assert.equal(why(await readOpening(await app.member("clerk", "shop-one", both))), "denied");
    for (const call of ["opening_missing('shop-one')", "opening_view('shop-one')", "shipping_ready('shop-one')"])
      await assert.rejects(guest(`SELECT service_private.${call}`), { code: "42501" }, call);
  });

  await t.test("the address", async () => {
    const origin = "https://souqak.test";
    const owner = await app.member("shop-two", "shop-two");
    const parts = who => ({ origin, who: { member: async (_headers, store) => store === "shop-two" ? who : null } });
    const send = async (method, body, who = owner, store = "shop-two") => {
      const answer = await opening(parts(who), new Request(`${origin}/x`, { method,
        headers: { host: "souqak.test", origin, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) }), store);
      return [answer.status, await answer.json()];
    };
    const missing = ["application", "plan"];
    assert.deepEqual(await send("GET"), [200, { result: { open: false, openedAt: null, verified: false, missing } }]);
    assert.deepEqual(await send("POST", { action: "open" }), [409, { error: "not_ready", missing }]);
    assert.deepEqual(await send("POST", { action: "close" }), [400, { error: "invalid", fields: { action: "invalid" } }]);
    assert.deepEqual(await send("POST", {}), [400, { error: "invalid", fields: { action: "required" } }]);
    assert.deepEqual(await send("GET", null, owner, "shop-one"), [401, { error: "signed_out" }]);
    assert.equal((await opening(null, new Request(`${origin}/x`), "shop-two")).status, 404);
  });

  await t.test("a plan can be chosen before the approval, and starts with it", async () => {
    const { person, application } = await sent("shop-five");
    assert.deepEqual(application.plansOffered.map(plan => [plan.id, plan.recommended]), [["vendor-basic", false], ["vendor-plus", true]]);
    let mine = good(await saveApplication(person, application.id, application.revision, "plan", { planId: "vendor-basic", period: "month" }));
    assert.equal(mine.status, "submitted", "it still waits for Souqak");
    mine = good(await saveApplication(person, mine.id, mine.revision, "plan", { planId: "vendor-plus", period: "year" }));
    assert.equal(why(await saveApplication(person, mine.id, mine.revision, "activities", ["toys"])), "closed", "nothing else may change");
    assert.deepEqual(good(await openApplication(reviewer, mine.id)).application.steps.plan, { planId: "vendor-plus", period: "year" });
    // Staff opened the application before the plan was chosen. Their decision stays valid, a second click too.
    for (let click = 0; click < 2; click++)
      assert.equal(good(await decideApplication(reviewer, mine.id, application.revision, "approve")).status, "approved");
    assert.equal(why(await saveApplication(person, mine.id, good(await readApplication(person)).revision, "plan",
      { planId: "vendor-basic", period: "month" })), "closed");

    const owner = await app.member("shop-five", "shop-five");
    const plan = good(await readPlan(owner));
    assert.deepEqual([plan.current.planId, plan.current.period, plan.invoices.length, plan.invoices[0].method],
      ["vendor-plus", "year", 1, "simulated"]);
    assert.deepEqual(await one("SELECT actor, action FROM money.subscription_history WHERE merchant_id='shop-five'"),
      { actor: "shop-five", action: "choose" });
    assert.ok(!good(await readOpening(owner)).missing.includes("plan"));
    good(await changePlan(owner, { action: "choose", revision: plan.revision, key: randomUUID(), planId: "vendor-basic", period: "month" }));
  });

  await t.test("a plan never hides another change from the staff", async () => {
    const { person, application } = await sent("shop-seven");
    const plan = async (mine, period) => good(await saveApplication(person, mine.id, mine.revision, "plan", { planId: "vendor-plus", period }));
    const decide = (revision, ...rest) => decideApplication(reviewer, application.id, revision, ...rest);
    let mine = await plan(application, "month");
    good(await openApplication(reviewer, mine.id));
    const asked = good(await decide(application.revision, "ask", "Which city?"));
    mine = await plan({ id: mine.id, revision: asked.revision }, "year");
    mine = good(await saveApplication(person, mine.id, mine.revision, "address", { ...answers.address, city: "Jeddah" }));
    mine = good(await sendApplication(person, mine.id, mine.revision));
    mine = await plan(mine, "month");
    for (const old of [application.revision, asked.revision]) assert.equal(why(await decide(old, "approve")), "stale");
    assert.equal(why(await decide(String(Number(mine.revision) + 1), "approve")), "stale", "a version that does not exist");
    assert.equal(good(await decide(mine.revision, "refuse", "No")).status, "refused");
  });

  await t.test("only a plan of this kind of business that is offered", async () => {
    await app.addPerson("chooser");
    const person = app.person("chooser");
    let mine = good(await startApplication(person, "vendor"));
    const save = (step, value) => saveApplication(person, mine.id, mine.revision, step, value);
    for (const [value, errors] of [[{ planId: "supplier-basic", period: "month" }, { planId: "invalid" }],
      [{ planId: "gold", period: "month" }, { planId: "invalid" }], [{ planId: "vendor-basic", period: "day" }, { period: "invalid" }],
      [{}, { planId: "required", period: "required" }], [{ planId: "vendor-basic", period: "year", price: 0 }, { price: "not_supported" }]])
      assert.deepEqual(why(await save("plan", value)), errors);
    mine = good(await save("plan", { planId: "vendor-basic", period: "month" }));
    mine = good(await save("kind", "supplier"));
    assert.deepEqual([mine.steps, mine.plansOffered.map(plan => plan.id)], [{}, ["supplier-basic", "supplier-plus"]]);

    // It was taken off the offer while the application waited: the store starts without one.
    const { application } = await sent("shop-six", "vendor", { planId: "vendor-basic", period: "month" });
    await db.exec("UPDATE money.plans SET offered=false WHERE id='vendor-basic'");
    await approve(application);
    const owner = await app.member("shop-six", "shop-six");
    assert.equal(good(await readPlan(owner)).current, null);
    assert.ok(good(await readOpening(owner)).missing.includes("plan"));
    assert.equal(await count("money.invoices", "merchant_id='shop-six'"), 0);
  });
});
