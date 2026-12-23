// The notices that real steps raise. Run with: node --test tests/notices.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { saveApplication, sendApplication, startApplication } from "../lib/server/applications.ts";
import { listNotices, openNotice } from "../lib/server/notifications.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { decideApplication } from "../lib/server/staff.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { answerCase, changeCase, openCase } from "../lib/server/support.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { openDatabase } from "./fixtures/service-database.mjs";

const staffRights = ["staff.support.read", "staff.support.answer"];
const storeRights = ["business.support.read", "business.support.write"];
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };

test("notices of real steps", async t => {
  const app = await openDatabase();
  t.after(() => app.close());
  const { db } = app;
  for (const name of ["buyer", "other", "owner", "rival", "judge"]) await app.addPerson(name);
  await db.exec("INSERT INTO souqak.stores (id, active) VALUES ('shop',true),('stall',true)");
  for (const [name, store] of [["owner", "shop"], ["rival", "stall"]])
    await db.query("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [name, store, storeRights]);
  await db.query("INSERT INTO souqak.staff VALUES ('judge',true,$1)", [staffRights]);
  const [buyer, other] = [app.person("buyer"), app.person("other")];
  const [owner, rival] = [await app.member("owner", "shop"), await app.member("rival", "stall")];
  const judge = await app.staff("judge");

  /** A case that staff have answered. */
  async function answered(who) {
    const made = good(await openCase(who, "support", { topic: "shipping", words: "Where is it?", key: randomUUID() }));
    good(await changeCase(judge, "support", made.id, { action: "take", revision: made.revision }));
    good(await answerCase(judge, "support", made.id, "We are looking.", randomUUID()));
    return made.id;
  }
  const notices = async who => good(await listNotices(who)).items.filter(item => item.kind === "account.support.replied");

  await t.test("a support notice opens for the customer and for the store, and for nobody else", async () => {
    const mine = await answered(buyer);
    const stores = await answered(owner);
    // One answer, one notice. A dispute or a store member who left would tell nobody.
    assert.deepEqual([(await notices(buyer)).length, (await notices(owner)).length], [1, 1]);
    // Notices of their own that point at a case of somebody else.
    for (const [person, subject] of [["other", mine], ["rival", stores]])
      await db.query("SELECT souqak.notify('account.support.replied', $2, person => $1, step => 'test')",
        [person, subject]);
    const noticeOf = async who => (await notices(who))[0].id;
    const missing = { ok: false, code: "missing" };

    assert.deepEqual(good(await openNotice(buyer, await noticeOf(buyer))), { type: "support-request", id: mine });
    assert.deepEqual(good(await openNotice(owner, await noticeOf(owner))), { type: "support-request", id: stores });
    // Somebody else's notice, and an own notice about somebody else's case.
    assert.deepEqual(await openNotice(other, await noticeOf(buyer)), missing);
    assert.deepEqual(await openNotice(other, await noticeOf(other)), missing);
    assert.deepEqual(await openNotice(rival, await noticeOf(rival)), missing);

    // Closing a case is an answer too. After the opener has left the store, its case tells nobody.
    async function close(id) {
      const { revision } = (await db.query("SELECT revision::text FROM service_private.cases WHERE id=$1", [id])).rows[0];
      for (let click = 0; click < 2; click++)
        good(await changeCase(judge, "support", id, { action: "solved", revision, words: "Sent today" }));
    }
    await close(mine);
    assert.equal((await notices(buyer)).length, 2);
    await db.query("UPDATE souqak.memberships SET active=false WHERE user_id='owner'");
    await close(stores);
    assert.equal((await notices(app.person("owner"))).length, 1);
  });

  await t.test("applications and the team tell through their real functions, once", async () => {
    const rights = ["staff.application.read", "staff.application.review"];
    for (const name of ["sara", "head"]) await app.addPerson(name);
    await db.query("INSERT INTO souqak.staff VALUES ('head',true,$1)", [rights]);
    const [sara, head] = [app.person("sara"), await app.staff("head")];
    const told = async person => (await db.query(`SELECT kind FROM souqak.notifications WHERE person_id=$1
      ORDER BY seq`, [person])).rows.map(row => row.kind.replace(/^account\./, ""));
    let mine = good(await startApplication(sara, "vendor"));
    for (const [step, value] of Object.entries({
      person: { fullName: "Sara Example", phone: "+966500000000", language: "ar" }, activities: ["home"],
      store: { name: "Test", link: "test-shop", description: "Fictional" },
      address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "house", fullAddress: "Example 1" },
    })) mine = good(await saveApplication(sara, mine.id, mine.revision, step, value));
    // The documents have their own tests. This one is about who is told.
    await db.exec("UPDATE service_private.document_rules SET at_least=0");
    assert.deepEqual(await told("sara"), [], "saving a step tells nobody");
    const sentAt = mine.revision;
    mine = good(await sendApplication(sara, mine.id, sentAt));
    await sendApplication(sara, mine.id, sentAt);
    const asked = good(await decideApplication(head, mine.id, mine.revision, "ask", "More, please"));
    await decideApplication(head, mine.id, mine.revision, "ask", "More, please");
    mine = good(await sendApplication(sara, mine.id, asked.revision));
    good(await decideApplication(head, mine.id, mine.revision, "approve"));
    good(await decideApplication(head, mine.id, mine.revision, "approve"));
    assert.deepEqual(await told("sara"), ["application.received", "application.incomplete",
      "application.received", "application.approved"]);
    const [approved] = good(await listNotices(sara)).items;
    assert.deepEqual(good(await openNotice(sara, approved.id)), { type: "application", id: mine.id });

    const newcomer = randomUUID();
    await app.addPerson(newcomer);
    const pool = { connect: async () => ({
      query: async (sql, values) => {
        const { rows, affectedRows } = await db.query(sql, values);
        return { rows, rowCount: affectedRows ?? null };
      },
      release: () => {},
    }) };
    const team = createTeamRepository(pool, { resolve: who => ({ accountId: who, expiresAt: 1e13 }) },
      "test-shop", () => 1, () => true);
    const grant = { manage: false, owner: false, permissions: ["vendor.catalog.read"] };
    const before = (await told("sara")).length;
    const code = await team.issueInvitation("sara", newcomer, grant);
    assert.deepEqual(await told(newcomer), ["team.invited"]);
    assert.equal(await team.acceptInvitation(newcomer, code), true);
    assert.equal(await team.acceptInvitation(newcomer, code), false);
    assert.deepEqual((await told("sara")).slice(before), ["vendor.team.joined"]);
    assert.deepEqual(await told(newcomer), ["team.invited"], "nobody is told that they joined themselves");
    assert.equal(await team.change((await team.read()).revision, "sara", newcomer,
      { ...grant, permissions: ["vendor.order.read"] }), true);
    assert.equal(await team.remove((await team.read()).revision, "sara", newcomer), true);
    assert.deepEqual(await told(newcomer), ["team.invited", "team.changed", "team.removed"]);
  });

});

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

test("notices of orders", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a, b } = app;
  // Both work in a shop of the fixture. Here b is the buyer and a runs shop-a.
  await admin(`UPDATE souqak.memberships SET permissions = permissions || ARRAY['vendor.order.read']
    WHERE user_id=$1`, [a.id]);
  const ask = async (person, sql, values) => (await db.query({ personId: person.id }, sql, values)).rows[0].answer;
  const addressId = randomUUID();
  await ask(b, "SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [addressId, JSON.stringify(home)]);
  const choice = { delivery: "standard", method: "card", address: { id: addressId, revision: "1" } };
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function order(...slugs) {
    for (const slug of slugs.length ? slugs : ["shop-a-cup"]) {
      const { revision } = await basket.read(b.session);
      const selection = await basket.select(b.session, slug);
      await basket.write(b.session, revision, { type: "quantity", slug, quantity: 1, selection });
    }
    const seen = await ask(b, "SELECT souqak.review_checkout($1::jsonb) AS answer", [JSON.stringify(choice)]);
    const placed = await ask(b, "SELECT souqak.place_order($1,$2,$3::jsonb) AS answer",
      [randomUUID(), seen.review.review, JSON.stringify(choice)]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    return placed.order.id;
  }
  const pay = (id, result) => ask(b, "SELECT souqak.settle_simulated_payment($1,$2) AS answer", [id, result]);
  const told = async id => (await admin(`SELECT person_id, merchant_id, kind FROM souqak.notifications
    WHERE subject_id=$1 ORDER BY seq`, [id])).map(row => [row.person_id === a.id ? "a" : "b", row.kind]);
  // No function for a store's steps yet: orders.sql says to update the part.
  const move = (id, status) => admin("UPDATE souqak.shopper_order_stores SET status=$2 WHERE order_id=$1", [id, status]);

  const id = await order();
  assert.deepEqual(await told(id), [], "an unpaid order tells nobody");
  await pay(id, "succeeded");
  await pay(id, "succeeded");
  assert.deepEqual((await told(id)).sort(), [["a", "vendor.order.new"], ["b", "shop.order.placed"]]);
  for (const status of ["accepted", "accepted", "shipped", "completed"]) await move(id, status);
  assert.deepEqual((await told(id)).slice(2), [
    ["b", "shop.order.confirmed"], ["a", "vendor.order.confirmed"], ["b", "shop.order.shipped"],
    ["a", "vendor.order.shipped"], ["b", "shop.order.delivered"], ["a", "vendor.order.delivered"]]);

  const refused = await order();
  await pay(refused, "succeeded");
  await move(refused, "cancelled");
  assert.deepEqual((await told(refused)).slice(2), [["b", "shop.order.declined"], ["a", "vendor.order.cancelled"]]);
  const stopped = await order();
  await pay(stopped, "succeeded");
  await move(stopped, "accepted");
  await move(stopped, "cancelled");
  assert.deepEqual((await told(stopped)).slice(-2), [["b", "shop.order.cancelled"], ["a", "vendor.order.cancelled"]]);
  const both = await order("shop-a-cup", "shop-b-cup");
  await pay(both, "succeeded");
  await move(both, "accepted");
  assert.deepEqual((await told(both)).filter(([, kind]) => kind === "shop.order.confirmed").length, 2,
    "one for each store");

  const failed = await order();
  await pay(failed, "failed");
  await pay(failed, "failed");
  assert.deepEqual(await told(failed), [["b", "shop.payment.failed"]]);

  // A payment that comes after that: the buyer is told once that nothing was ordered and the money
  // goes back. No store hears of it.
  await pay(failed, "succeeded");
  await pay(failed, "succeeded");
  assert.deepEqual((await told(failed)).slice(1), [["b", "shop.payment.late"]]);
});
