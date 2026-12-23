// Product reviews on embedded PostgreSQL. Run with: node --test tests/reviews.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { subjectChecks } from "../lib/server/notifications.ts";
import * as server from "../lib/server/reviews.ts";
import { open } from "./fixtures/coupons-reviews.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const people = {
  owner: { "shop-a": ["vendor.review.answer"] }, reader: { "shop-a": ["vendor.coupon.read"] },
  rival: { "shop-b": ["vendor.review.answer"] }, sara: {}, omar: {}, lina: {}, noor: {}, judge: {},
};
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const code = async answer => (await answer).code;

test("reviews", async t => {
  const pglite = new PGlite();
  const { admin, guest, person, member } = await open(t, pglite, people);
  await admin("INSERT INTO souqak.staff VALUES ('judge',true,'{staff.review.hide}')");
  const judge = { ...person("judge"), granted: ["staff.review.hide"] };
  let orders = 0;
  /** An order of one product, paid, and received unless `received` is false. */
  async function bought(name, product, { received = true, option = null } = {}) {
    const id = `ord-261223-0000000${"abcdefghjk"[orders++]}`;
    const store = product.startsWith("q") ? "shop-b" : "shop-a";
    await admin(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
      status, held_until, delivery, ship_to, bill_to, items_minor, savings_minor, discount_minor, shipping_minor,
      tax_minor, total_minor, paid_at)
      VALUES ($1,$2,$3,'d',1,'paid',now(),'standard','{}','{}',100,0,0,0,0,100,now())`, [id, name, randomUUID()]);
    await admin(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status,
      items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, expected_on, received_at,
      placed_at) VALUES ($1,$2,'s','s',$3,100,0,0,0,0,100,'2026-12-30',$4,now())`,
      [id, store, received ? "completed" : "shipped", received ? new Date().toISOString() : null]);
    await admin(`INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar,
      name_en, option_ar, option_en, quantity, unit_price_minor, original_price_minor, discount_minor)
      VALUES ($1,$2,1,$3,$3,'a','b',$4,$5,1,100,100,0)`, [id, store, product, option && "أحمر", option]);
  }
  const photo = async (name, scan = "clean") => {
    const id = "f-" + randomUUID();
    await admin(`INSERT INTO souqak.files (id, person_id, purpose, name, media_type, bytes, width, height, sha256,
      storage_key, scan, uploaded_by, upload_key) VALUES ($1,$2,'review-picture','my-home.jpg','image/jpeg',10,800,600,
      repeat('a',64),$3,$4,$2,$3)`, [id, name, randomUUID(), scan]);
    return id;
  };
  const write = (name, product, input) => server.writeReview(person(name), product, input);
  const list = async (input = {}, name, product = "p-1") =>
    good(await server.listReviews(name ? person(name).query : guest, product, input));
  const catalogueRating = async () =>
    Number((await admin("SELECT rating FROM souqak.public_catalog WHERE slug='p-1'"))[0].rating);
  const notices = async kind => (await admin("SELECT person_id FROM souqak.notifications WHERE kind=$1 ORDER BY 1",
    [kind])).map(row => row.person_id);
  const openFile = async (id, name) => (name ? await person(name).query("SELECT souqak.open_file($1) AS a", [id])
    : await guest("SELECT souqak.open_file($1) AS a", [id])).rows[0].a.outcome;

  for (const name of ["sara", "omar", "lina"]) await bought(name, "p-1", { option: name === "sara" ? "Red" : null });
  await bought("noor", "p-1", { received: false });
  let first;

  await t.test("only a person who received the product may write, and only once", async () => {
    assert.equal(await code(write("noor", "p-1", { stars: 5 })), "not_received", "shipped is not received");
    assert.equal(await code(write("sara", "p-2", { stars: 5 })), "not_received", "another product");
    assert.equal((await list({}, "noor")).mine.mayWrite, false);
    assert.equal((await list({}, "sara")).mine.mayWrite, true);
    assert.equal(await catalogueRating(), 4, "without a review the product keeps its rating");

    first = good(await write("sara", "p-1", { stars: 5, text: " ممتاز\nجدا " })).review;
    assert.deepEqual([first.stars, first.text, first.language, first.optionAr, first.optionEn, first.name],
      [5, "ممتاز\nجدا", "ar", "أحمر", "Red", null]);
    assert.equal(good(await write("sara", "p-1", { stars: 5, text: "ممتاز\nجدا" })).review.id, first.id, "a double click");
    assert.equal(await code(write("sara", "p-1", { stars: 1 })), "exists");
    for (const wrong of [{}, { stars: 0 }, { stars: 6 }, { stars: 4.5 }, { stars: 4, text: "x".repeat(2001) },
      { stars: 4, text: "a\u0000b" }, { stars: 4, productId: "p-2" }])
      assert.equal(await code(write("omar", "p-1", wrong)), "invalid", JSON.stringify(wrong));
    assert.equal(await code(write("omar", "nothing", { stars: 4 })), "missing");
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.reviews"))[0].n, 1);
    assert.deepEqual(await notices("vendor.review.new"), ["owner"], "the members who may answer, once");
  });

  await t.test("the average and the counts are exact and keep every rating, whatever is filtered", async () => {
    good(await write("omar", "p-1", { stars: 4 }));
    good(await write("lina", "p-1", { stars: 4, text: "Good enough" }));
    const all = await list();
    assert.deepEqual([all.average, all.ratings, all.reviews, all.total], [4.3, 3, 2, 2]);
    assert.deepEqual(all.stars, { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 });
    assert.deepEqual(all.list.map(r => r.stars), [4, 5], "newest first, and stars alone are not listed");
    const fives = await list({ stars: "5" });
    assert.deepEqual([fives.average, fives.ratings, fives.total, fives.list.length], [4.3, 3, 1, 1]);
    assert.deepEqual((await list({ sort: "highest" })).list.map(r => r.stars), [5, 4]);
    assert.deepEqual((await list({ sort: "lowest", page: "2", size: "1" })).list.map(r => r.stars), [5]);
    assert.equal(await catalogueRating(), 4.3, "the cards show the same average");
    const empty = await list({}, undefined, "p-2");
    assert.deepEqual([empty.average, empty.ratings, empty.list, empty.mine], [null, 0, [], null]);
    const store = (await admin("SELECT souqak.store_rating('shop-a') AS a"))[0].a;
    assert.deepEqual([store.average, store.ratings, store.reviews, store.stars["4"]], [4.3, 3, 2, 2]);
    assert.equal((await admin("SELECT souqak.store_rating('shop-b') AS a"))[0].a.average, null);
    const open = JSON.stringify(await list());
    for (const name of ["sara", "omar", "lina", "ord-"]) assert.ok(!open.includes(name), name + " is not public");
  });

  await t.test("helpful is one choice for each person, never on the own review", async () => {
    const vote = (name, helpful) => server.changeReview(person(name), first.id, { action: "vote", helpful });
    assert.equal(await code(vote("sara", true)), "own");
    good(await vote("omar", true));
    good(await vote("omar", false));
    good(await vote("lina", true));
    const seen = good(await vote("noor", true)).review;
    assert.deepEqual([seen.helpful, seen.notHelpful, seen.vote], [2, 1, true]);
    good(await vote("noor", null));
    assert.deepEqual((await list({ sort: "helpful" }, "omar")).list.map(r => [r.helpful, r.vote]), [[1, false], [0, null]]);
  });

  await t.test("the author edits for 30 days, with the version that was read", async () => {
    const edit = (name, revision, stars) => server.changeReview(person(name), first.id,
      { action: "edit", revision, stars, text: "changed" });
    assert.equal(await code(edit("omar", "1", 1)), "missing", "another person's review");
    const changed = good(await edit("sara", "1", 3)).review;
    assert.deepEqual([changed.revision, changed.stars, changed.text], ["2", 3, "changed"]);
    assert.ok(changed.editedAt);
    const late = await edit("sara", "1", 1);
    assert.deepEqual([late.code, late.revision], ["stale", "2"]);
    await admin("UPDATE souqak.reviews SET written_at = now() - interval '31 days' WHERE id=$1", [first.id]);
    assert.equal(await code(edit("sara", "2", 1)), "closed");
    await admin("UPDATE souqak.reviews SET written_at = now() WHERE id=$1", [first.id]);
    assert.equal((await list()).average, 3.7);
  });

  await t.test("the store answers once, and another store or member cannot", async () => {
    const answer = (name, revision, words, claims) =>
      server.answerReview(member(name, claims), first.id, { revision, text: words });
    assert.equal(await code(answer("reader", "2", "hi")), "denied");
    assert.equal(await code(answer("reader", "2", "hi", { "shop-a": ["vendor.review.answer"] })), "denied",
      "the database refuses by itself");
    assert.equal(await code(answer("rival", "2", "hi")), "missing");
    assert.equal(await code(server.listStoreReviews(member("reader"), {})), "denied");
    assert.equal(good(await server.listStoreReviews(member("rival"), {})).total, 0);
    assert.equal(await code(answer("owner", "1", "hi")), "stale");
    assert.equal(good(await answer("owner", "2", "Thank you")).review.answer.text, "Thank you");
    assert.equal(good(await answer("owner", "2", "Thank you")).review.revision, "3", "a double click");
    assert.equal(await code(answer("owner", "3", "Something else")), "answered");
    assert.deepEqual(await notices("shop.review.answered"), ["sara"]);
    const opens = (who, id = first.id) => subjectChecks.review(who, id);
    assert.deepEqual([await opens(person("sara")), await opens(member("owner"))], [true, true]);
    assert.deepEqual([await opens(person("omar")), await opens(member("rival")), await opens(member("reader")),
      await opens(person("sara"), "nothing")], [false, false, false, false]);
    const waiting = good(await server.listStoreReviews(member("owner"), { state: "waiting" }));
    assert.deepEqual([waiting.total, waiting.reviews[0].product.slug], [1, "p-1"]);
    assert.equal(good(await server.listStoreReviews(member("owner"), { state: "answered" })).total, 1);
  });

  await t.test("staff hide with a reason and show again", async () => {
    const act = (who, input) => server.moderateReview(who, first.id, input);
    assert.equal(await code(act({ ...person("sara"), granted: ["staff.review.hide"] },
      { action: "hide", revision: "3", reason: "x" })), "denied", "the database refuses by itself");
    assert.equal(await code(act({ ...judge, granted: [] }, { action: "hide", revision: "3", reason: "x" })), "denied");
    assert.equal(await code(act(judge, { action: "hide", revision: "3" })), "invalid");
    assert.equal(await code(act(judge, { action: "hide", revision: "2", reason: "Rude" })), "stale");
    assert.equal(good(await act(judge, { action: "hide", revision: "3", reason: "Rude" })).review.hiddenReason, "Rude");
    const after = await list();
    assert.deepEqual([after.average, after.ratings, after.list.length], [4, 2, 1]);
    assert.equal(await catalogueRating(), 4);
    assert.equal((await list({}, "sara")).mine.review.hiddenReason, "Rude", "the author sees why");
    assert.equal(await code(server.changeReview(person("sara"), first.id,
      { action: "edit", revision: "4", stars: 5 })), "hidden");
    assert.equal(await code(server.answerReview(member("owner"), first.id, { revision: "4", text: "x" })), "missing");
    assert.equal(good(await server.listAllReviews(judge, { state: "hidden" })).total, 1);
    assert.equal(await code(server.listAllReviews({ ...person("sara"), granted: ["staff.review.hide"] }, {})), "denied");
    assert.deepEqual(good(await server.readReview(judge, first.id)).history.map(h => h.action),
      ["hide", "answer", "edit", "write"]);
    good(await act(judge, { action: "show", revision: "4" }));
    assert.equal((await list()).ratings, 3);
  });

  await t.test("a buyer's photos follow the review, and nobody can use another person's", async () => {
    await bought("noor", "p-2");
    const [own, waiting, theirs] = [await photo("noor"), await photo("noor", "waiting"), await photo("sara")];
    const wrong = await write("noor", "p-2", { stars: 2, photos: [own, theirs] });
    assert.deepEqual([wrong.code, wrong.errors], ["invalid", { photos: "unknown" }]);
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.reviews WHERE person_id='noor'"))[0].n, 0,
      "nothing is half saved");
    assert.equal(await openFile(own), "missing", "a draft is its uploader's alone");
    const made = good(await write("noor", "p-2", { stars: 2, photos: [own, waiting] })).review;
    assert.deepEqual(made.photos, [{ id: own, width: 800, height: 600 }]);
    assert.equal(made.files.length, 2, "the author also sees the one that waits for its scan");
    const shown = await list({}, undefined, "p-2");
    assert.equal(shown.ratings, 1);
    assert.equal(await openFile(own), "ok", "a guest sees a shown review's photo");
    assert.equal(await openFile(waiting), "missing");
    assert.ok(!JSON.stringify(shown).includes("my-home"), "no file name in public");
    good(await server.moderateReview(judge, made.id, { action: "hide", revision: made.revision, reason: "Face" }));
    assert.equal(await openFile(own), "missing");
    assert.equal(await openFile(own, "omar"), "missing");
    assert.equal(await openFile(own, "noor"), "ok");
    assert.equal(await openFile(own, "judge"), "ok");
  });

  await t.test("who works at the store neither writes, edits nor votes there, nor at the owner's other store", async () => {
    const vote = (name, id, helpful) => server.changeReview(person(name), id, { action: "vote", helpful });
    const edit = (name, id, revision) => server.changeReview(person(name), id,
      { action: "edit", revision, stars: 2, text: "new words" });
    const join = (name, store) => admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,'{}')", [name, store]);
    for (const name of ["kim", "dana", "amal", "boss"]) {
      await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [name]);
      await bought(name, "p-3");
    }
    const old = good(await write("amal", "p-3", { stars: 4, text: "Fine" })).review;
    const other = good(await write("dana", "p-3", { stars: 3, text: "Ordinary" })).review;

    // A member of this store, whatever the rights, also one who received the product.
    await join("kim", "shop-a");
    assert.equal(await code(write("kim", "p-3", { stars: 5 })), "own");
    assert.equal((await list({}, "kim", "p-3")).mine.mayWrite, false);
    assert.equal(await code(vote("kim", old.id, true)), "own");
    assert.equal(await code(vote("kim", old.id, null)), "own");

    // Somebody who left may again.
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id='kim'");
    assert.equal((await list({}, "kim", "p-3")).mine.mayWrite, true);
    good(await vote("kim", old.id, true));
    const written = good(await write("kim", "p-3", { stars: 5 })).review;
    assert.equal(good(await write("kim", "p-3", { stars: 5 })).review.id, written.id, "a double click");

    // Another store of the same owner. The team records say who owns: boss owns shop-a and shop-c.
    await admin("INSERT INTO souqak.stores VALUES ('shop-c',true)");
    await admin(`INSERT INTO team_private.state (merchant_id, payload) VALUES ('shop-c',
      '{"members":[["boss",{"owner":true}]],"pending":[],"events":[]}')`);
    await join("dana", "shop-c");
    good(await edit("dana", other.id, "1"));  // No record yet joins the two stores.
    await admin(`UPDATE team_private.state SET payload = jsonb_set(payload, '{members}',
      (payload->'members') || '[["boss",{"owner":true,"permissions":[]}]]') WHERE merchant_id='shop-a'`);
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id='boss' AND merchant_id='shop-a'");
    assert.equal(await code(edit("dana", other.id, "2")), "own");
    assert.equal(await code(vote("dana", old.id, true)), "own");
    assert.equal(await code(write("dana", "p-3", { stars: 5 })), "own");

    // A person who only shares a store that is not the owner's is not held back.
    assert.equal((await list({}, "rival", "p-3")).mine.mayWrite, false, "has not received it");
    await bought("rival", "p-3");
    good(await write("rival", "p-3", { stars: 1 }));

    // The old review of a person who joined later stays, but cannot be changed, photos included.
    await join("amal", "shop-a");
    assert.equal(await code(edit("amal", old.id, "1")), "own");
    assert.ok((await list({}, undefined, "p-3")).list.some(r => r.id === old.id));
    // The file routes ask this gate, as the owner of the schema, before a picture is added or changed.
    await pglite.exec(`SET ROLE sq_owner;
      CREATE FUNCTION souqak.test_may_change(parent text) RETURNS boolean
      LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT souqak.review_files(NULL, parent, 'change') $$;
      GRANT EXECUTE ON FUNCTION souqak.test_may_change(text) TO sq_app;
      RESET ROLE`);
    const may = async name => (await person(name).query("SELECT souqak.test_may_change($1) AS may", [old.id])).rows[0].may;
    assert.equal(await may("amal"), false);
    await admin("UPDATE souqak.memberships SET active=false WHERE user_id='amal'");
    assert.equal(await may("amal"), true);
    good(await edit("amal", old.id, "1"));
  });

  await t.test("the app login reaches neither the tables nor the inner functions", async () => {
    for (const sql of ["SELECT * FROM souqak.reviews", "DELETE FROM souqak.review_votes",
      "SELECT souqak.store_rating('shop-a')", "SELECT souqak.review_files(NULL,'x','read')",
      "SELECT souqak.received_purchase('sara','p-1')"])
      await assert.rejects(person("sara").query(sql), { code: "42501" }, sql);
    // Every request uses one login, so for a person who is not signed in the function itself has to say no.
    const before = (await admin("SELECT count(*)::int AS n FROM souqak.reviews"))[0].n;
    assert.equal((await guest("SELECT souqak.write_review('p-1',5,'x',NULL) AS a")).rows[0].a.outcome, "denied");
    assert.equal((await admin("SELECT count(*)::int AS n FROM souqak.reviews"))[0].n, before);
  });
});
