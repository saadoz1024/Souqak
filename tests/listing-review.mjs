// Souqak's approval before a product is published, on embedded PostgreSQL.
// Run with: node --test tests/listing-review.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { publicCatalogSql } from "../lib/database-contract.ts";
import { changeProduct, createProduct, listProducts, readProduct } from "../lib/server/products.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const rights = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish", "vendor.catalog.archive"];
const input = { nameAr: "كوب", nameEn: "Cup", descriptionAr: "وصف", descriptionEn: "Fictional", priceMinor: 1200, currency: "SAR" };

test("Souqak approves a product before it is published", async t => {
  const { admin, db } = await embeddedApp(t);
  await admin("INSERT INTO souqak.stores (id, active) VALUES ('stall',true)");
  for (const [name, held] of [["seller", rights], ["writer", rights.slice(0, 2)], ["both", ["vendor.catalog.read"]]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,'stall',true,$2)", [name, held]);
  }
  for (const [name, held] of [["judge", ["staff.listing.review"]], ["judge-2", ["staff.listing.review"]],
    ["chief", ["staff.listing.manage"]], ["both", ["staff.listing.review"]], ["clerk", ["staff.application.read"]]]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [name]);
    await admin("INSERT INTO souqak.staff VALUES ($1,true,$2)", [name, held]);
  }
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const member = (name, held = rights) => ({
    accountId: name, merchantId: "stall",
    memberships: [{ userId: name, merchantId: "stall", active: true, permissions: held }],
    query: (sql, values) => db.query({ personId: name, businessId: "stall" }, sql, values),
  });
  const seller = member("seller");
  const ask = async (name, sql, values) => (await db.query({ personId: name }, `SELECT souqak.${sql} AS answer`, values)).rows[0].answer;
  const turn = (name, on) => ask(name, "set_listing_review($1)", [on]);
  const waiting = async (name = "judge", after = null, most = 50) => ask(name, "waiting_listings($1,$2)", [after, most]);
  const decide = (name, product, approve, reason = null, revision = product.revision) =>
    ask(name, "decide_listing($1,$2::bigint,$3,$4)", [product.id, revision, approve, reason]);
  const inShop = async product => (await db.query(null, publicCatalogSql)).rows.find(row => row.slug === product.slug)?.name_en;
  const change = async (product, step, fields) => good(await changeProduct(seller, product.id, step, product.revision, fields));
  const draft = async () => good(await createProduct(seller, input, randomUUID()));
  const sent = async () => change(await draft(), "publish");
  const live = async () => (await decide("judge", await sent(), true)).product;
  const stored = async () => [await admin("SELECT * FROM souqak.products ORDER BY id"),
    await admin("SELECT * FROM souqak.product_history ORDER BY id"), await admin("SELECT * FROM souqak.listing_review_switch")];

  const before = await change(await draft(), "publish");
  await t.test("without the switch a product is published at once", async () => {
    assert.equal(before.status, "published");
    assert.equal(await inShop(before), "Cup");
    assert.deepEqual(await waiting(), { outcome: "ok", isOn: false, products: [] });
  });

  await t.test("only staff with the right turn it, once, with a line", async () => {
    for (const name of ["seller", "judge", "clerk"]) assert.deepEqual(await turn(name, true), { outcome: "denied" });
    assert.deepEqual(await turn("chief", false), { outcome: "ok", isOn: false });
    for (let n = 0; n < 2; n++) assert.deepEqual(await turn("chief", true), { outcome: "ok", isOn: true });
    assert.deepEqual(await admin("SELECT is_on, actor FROM souqak.listing_review_switch"), [{ is_on: true, actor: "chief" }]);
    assert.equal(await inShop(before), "Cup", "what is published stays");
  });

  await t.test("publish makes it wait, unseen, until a staff member approves it", async () => {
    const product = await sent();
    assert.deepEqual([product.status, product.revision], ["waiting", "2"]);
    assert.equal(await inShop(product), undefined);
    assert.equal((await changeProduct(seller, product.id, "publish", "2")).code, "waiting");
    const { products: [row], isOn } = await waiting();
    const { sentAt, own, storeId, storeAr, storeEn, pictures, scanning, ...shown } = row;
    assert.deepEqual([shown, own, storeId, storeAr, storeEn, pictures, scanning, isOn],
      [product, false, "stall", "stall", "stall", [], 0, true]);
    assert.match(sentAt, /^\d{4}-\d\d-\d\dT.*Z$/);
    const { items, counts } = good(await listProducts(seller, { status: "waiting" }));
    assert.deepEqual([items.map(item => item.id), counts.waiting, counts.draft], [[product.id], 1, 0]);
    assert.equal(good(await listProducts(seller, { status: "draft" })).total, 0);

    const { outcome, product: approved } = await decide("judge", product, true);
    assert.deepEqual([outcome, approved.status, approved.revision], ["ok", "published", "3"]);
    assert.equal(await inShop(product), "Cup");
    const { history } = good(await readProduct(seller, product.id));
    assert.deepEqual(history.map(line => [line.action, line.actor]), [["approve", null], ["send", "seller"], ["create", "seller"]]);
    assert.deepEqual(await admin("SELECT actor FROM souqak.product_history WHERE product_id=$1 AND action='approve'", [product.id]),
      [{ actor: "judge" }], "Souqak itself knows who");
    assert.deepEqual((await waiting()).products, []);
  });

  await t.test("a refusal needs a reason, which the vendor reads until it is sent again", async () => {
    const product = await sent();
    const kept = await stored();
    for (const reason of [null, "", "  "]) await assert.rejects(decide("judge", product, false, reason), { code: "23514" });
    await assert.rejects(decide("judge", product, null), { code: "22004" });
    assert.deepEqual(await stored(), kept);
    const refused = (await decide("judge", product, false, " The picture is missing ")).product;
    assert.deepEqual([refused.status, refused.refusal], ["draft", "The picture is missing"]);
    assert.equal(await inShop(product), undefined);
    const edited = await change(refused, "edit", { ...input, nameEn: "Better" });
    assert.equal(edited.refusal, "The picture is missing");
    const { history } = good(await readProduct(seller, product.id));
    assert.deepEqual([history[1].action, history[1].actor, history[1].changes.refusal],
      ["refuse", null, { from: null, to: "The picture is missing" }]);
    const again = await change(edited, "publish");
    assert.deepEqual([again.status, again.refusal], ["waiting", null]);
    await change(again, "delete");
  });

  await t.test("new words for a published product wait, a new price does not", async () => {
    const product = await live();
    const cheaper = await change(product, "edit", { ...input, priceMinor: 900 });
    assert.equal(cheaper.status, "published");
    let last = cheaper;
    for (const name of ["nameAr", "nameEn", "descriptionAr", "descriptionEn"]) {
      last = await change(last, "edit", { ...input, [name]: `New ${name}` });
      assert.equal(last.status, "waiting", name);
      assert.equal(await inShop(product), undefined);
      // Back to the first words, and approved again.
      last = await change(last, "edit", input);
      assert.equal(last.status, "waiting", "it keeps waiting");
      last = (await decide("judge", last, true)).product;
    }
    assert.equal(await inShop(product), "Cup");
    // Whoever may not publish cannot put words into what waits either.
    const other = await sent();
    const writer = member("writer", rights.slice(0, 2));
    assert.equal((await changeProduct(writer, other.id, "edit", other.revision, input)).code, "denied");
    await change(other, "delete");
  });

  await t.test("the vendor takes a waiting product back, archives or deletes it", async () => {
    const back = await change(await sent(), "unpublish");
    assert.equal(back.status, "draft");
    assert.equal(good(await readProduct(seller, back.id)).history[0].action, "unpublish");
    assert.deepEqual(await decide("judge", back, true), { outcome: "closed" });
    assert.equal((await change(await change(back, "publish"), "archive")).status, "archived");
    assert.equal(await change(await sent(), "delete"), null);
    assert.deepEqual((await waiting()).products, []);
  });

  await t.test("a closed store takes a waiting product back, and nothing else", async () => {
    const product = await sent();
    await admin("UPDATE souqak.stores SET active=false WHERE id='stall'");
    assert.equal((await changeProduct(seller, product.id, "publish", product.revision)).code, "denied");
    assert.equal((await change(product, "unpublish")).status, "draft");
    assert.ok(!(await waiting()).products.some(one => one.id === product.id), "no longer in the queue");
    assert.equal(await inShop(product), undefined);
    await admin("UPDATE souqak.stores SET active=true WHERE id='stall'");
  });

  await t.test("who decides, and what a decision answers", async () => {
    const product = await sent();
    const kept = await stored();
    for (const name of ["seller", "clerk", "chief"]) {
      assert.deepEqual(await decide(name, product, true), { outcome: "denied" });
      assert.deepEqual(await waiting(name), { outcome: "denied" });
    }
    assert.deepEqual(await decide("both", product, true), { outcome: "own" });
    assert.equal((await waiting("both")).products[0].own, true);
    assert.deepEqual(await decide("judge", { id: "p-none" }, true, null, "1"), { outcome: "missing" });
    assert.deepEqual(await decide("judge", product, true, null, "1"), { outcome: "stale", revision: "2" });
    assert.deepEqual(await stored(), kept);

    const first = await decide("judge", product, false, "No");
    const once = await stored();
    assert.deepEqual(await decide("judge", product, false, "No"), first, "a double click");
    for (const [name, approve, reason] of [["judge-2", false, "No"], ["judge", false, "Why"], ["judge", true, null]])
      assert.deepEqual(await decide(name, product, approve, reason), { outcome: "stale", revision: "3" });
    assert.deepEqual(await stored(), once);
    await admin("UPDATE souqak.staff SET active=false WHERE user_id='judge-2'");
    assert.deepEqual(await waiting("judge-2"), { outcome: "denied" });
    // The one who approved and somebody who approves the same again.
    const second = await sent();
    assert.deepEqual(await decide("judge", second, true), await decide("judge", second, true));
  });

  await t.test("the queue is read in pages, also when the last one was decided meanwhile", async () => {
    const made = [];
    for (let n = 0; n < 5; n++) made.push(await sent());
    const ids = async (...page) => (await waiting("judge", ...page)).products.map(product => product.id);
    assert.deepEqual(await ids(null, 2), made.slice(0, 2).map(product => product.id));
    await decide("judge", made[1], true);
    assert.deepEqual(await ids(made[1].id, 2), made.slice(2, 4).map(product => product.id));
    assert.deepEqual(await ids(made[4].id, 2), []);
    assert.equal((await ids(null, 0)).length, 1);
    for (const product of [made[0], made[2], made[3], made[4]]) await change(product, "delete");
  });

  await t.test("no other way leads into the shop", async () => {
    const product = await draft();
    assert.equal((await seller.query("SELECT souqak.publish_product($1) AS done", [product.id])).rows[0].done, false);
    const waits = await sent();
    assert.equal((await seller.query("SELECT souqak.publish_product($1) AS done", [waits.id])).rows[0].done, false);
    const shown = await live();
    // Even the database owner by mistake.
    for (const id of [product.id, waits.id])
      await assert.rejects(admin("UPDATE souqak.products SET published=true, waiting=false WHERE id=$1", [id]), { code: "23514" });
    await assert.rejects(admin("UPDATE souqak.products SET name_en='New' WHERE id=$1", [shown.id]), { code: "23514" });
    await assert.rejects(admin(`INSERT INTO souqak.products SELECT (jsonb_populate_record(p,
      '{"id":"p-new","slug":"p-new","number":1}')).* FROM souqak.products p WHERE p.id=$1`, [shown.id]));
    for (const sql of ["listing_review_on()", "review_again('x')", "works_for('stall')", "may_review_listings('x')"])
      await assert.rejects(ask("judge", sql), /permission denied for function/);
    await assert.rejects(db.query({ personId: "judge" }, "SELECT * FROM souqak.listing_review_switch"), /permission denied/);

    // For a new picture: the piece with the pictures calls this one.
    const again = async id => (await admin("SELECT souqak.review_again($1) AS yes", [id]))[0].yes;
    assert.deepEqual([await again(shown.id), await again(shown.id), await again(product.id)], [true, false, false]);
    assert.equal(await inShop(shown), undefined);
  });

  await t.test("with the switch off again the vendor publishes what waited", async () => {
    const product = await sent();
    assert.deepEqual(await turn("chief", false), { outcome: "ok", isOn: false });
    assert.equal(good(await readProduct(seller, product.id)).product.status, "waiting");
    const published = await change(product, "publish");
    assert.equal(published.status, "published");
    assert.equal(good(await readProduct(seller, product.id)).history[0].action, "publish");
    assert.equal((await change(published, "edit", { ...input, nameEn: "New" })).status, "published");
    assert.equal(await inShop(product), "New");
    assert.equal((await admin("SELECT souqak.review_again($1) AS yes", [product.id]))[0].yes, false);
  });
});
