// What the pages of Souqak's team read: people, products that wait, the money lists and the counts. On embedded PostgreSQL.
// Run with: node --test tests/staff-reads.mjs
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { checkLedger, listRequests } from "../lib/server/ledger.ts";
import { listWaiting, readListingReview } from "../lib/server/listings.ts";
import { changeProduct, createProduct } from "../lib/server/products.ts";
import { changeStaff, findPerson, listStaff, waitingWork } from "../lib/server/staff.ts";
import { openDatabase } from "./fixtures/service-database.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
const why = result => { assert.equal(result.ok, false); return result.errors ?? result.code; };
const all = ["staff.rights.manage", "staff.listing.review", "staff.listing.manage", "staff.application.read", "staff.money.read",
  "staff.support.read", "staff.dispute.read"];

test("what the pages of Souqak's team read", async t => {
  // The last migration comes later, over a role that is already wrong.
  const app = await openDatabase({ until: "DRAFT-team-owner-role.sql" }), { db, count, one } = app;
  t.after(() => app.close());
  /** A confirmed account. `readable`: what the profile keeps of the address, which older accounts do not have. */
  async function account(email, name, readable = email) {
    const id = randomUUID();
    await db.query(`INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p)
      VALUES ($1,$2,decode(repeat('00',16),'hex'),decode(repeat('00',64),'hex'),32768,8,1)`, [id, digest(email)]);
    await app.addPerson(id);
    await db.query("UPDATE souqak.shopper_profiles SET full_name=$2, email=$3 WHERE account_id=$1", [id, name, readable]);
    return id;
  }
  const worker = (id, held, active = true) => db.query("INSERT INTO souqak.staff VALUES ($1,$2,$3)", [id, active, held]);
  const looks = async () => (await db.query(`SELECT actor, about_id, note FROM service_private.history
    WHERE about='staff' AND action='look' ORDER BY id`)).rows;

  const boss = await account("boss@example.sa", "Boss Example"), amal = await account("amal@example.sa", "أمل");
  const sara = await account("sara@example.sa", "Sara Example"), old = await account("old@example.sa", null, null);
  await worker(boss, all); await worker(amal, ["staff.listing.review"]);
  const chief = await app.staff(boss), judge = await app.staff(amal);

  await t.test("a member has a name and an email, and each opening of the list leaves one line", async () => {
    const [first] = good(await listStaff(chief)).filter(one => one.personId === amal);
    assert.deepEqual(first, { personId: amal, name: "أمل", email: "amal@example.sa", active: true,
      permissions: ["staff.listing.review"], version: "0", history: [] });
    await db.query("UPDATE souqak.shopper_profiles SET email='former@example.sa' WHERE account_id=$1", [amal]);
    assert.equal(good(await listStaff(chief)).find(one => one.personId === amal).email, null, "not the address of the account");
    await db.query("UPDATE souqak.shopper_profiles SET email='amal@example.sa' WHERE account_id=$1", [amal]);
    assert.deepEqual(await looks(), [1, 2].map(() => ({ actor: boss, about_id: "*", note: null })));
    assert.equal(why(await listStaff(judge)), "denied");
    assert.equal(why(await listStaff(await app.staff(amal, all))), "denied", "the database asks again");
    assert.equal((await looks()).length, 2);
  });

  await t.test("one person is found by the whole email, with a line and without making a page old", async () => {
    assert.deepEqual(good(await findPerson(chief, "  Sara@Example.SA ")), { personId: sara, name: "Sara Example",
      email: "sara@example.sa", active: false, permissions: [], version: "0" });
    assert.deepEqual((await looks()).at(-1), { actor: boss, about_id: sara, note: null });
    assert.deepEqual([good(await findPerson(chief, "old@example.sa"))].map(one => [one.personId, one.name, one.email]),
      [[old, null, "old@example.sa"]], "the address that was typed is the one of the account");
    // The look is newer than the page that shows version 0.
    good(await changeStaff(chief, sara, "give", "staff.listing.review", "0"));
    const { version } = good(await findPerson(chief, "sara@example.sa"));
    good(await changeStaff(chief, sara, "end", undefined, version));
    assert.equal(why(await changeStaff(chief, sara, "give", "staff.listing.review", version)), "stale");
  });

  await t.test("every search by email leaves one line, found or not, and never the address", async () => {
    // This account never confirmed its address, so nobody finds it.
    await db.query(`INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p, confirm_digest, confirm_expires)
      VALUES ($1,$2,decode(repeat('00',16),'hex'),decode(repeat('00',64),'hex'),32768,8,1,$2,9e15)`, [randomUUID(), digest("new@example.sa")]);
    const lines = async () => (await db.query("SELECT to_jsonb(h) - 'id' - 'at' AS line FROM service_private.history h ORDER BY h.id")).rows.map(row => row.line);
    const before = await lines(), line = { about: "staff", actor: boss, action: "look", revision: null };
    assert.equal(good(await findPerson(chief, "sara@example.sa")).personId, sara);
    for (const email of ["ara@example.sa", "new@example.sa", "ara@example.sa"]) assert.equal(good(await findPerson(chief, email)), null, email);
    const nobody = { ...line, about_id: "*", note: "search" };
    assert.deepEqual((await lines()).slice(before.length), [{ ...line, about_id: sara, note: null }, nobody, nobody, nobody]);
    assert.deepEqual(why(await findPerson(chief, "sara")), { email: "invalid" });
    assert.deepEqual(why(await findPerson(chief, undefined)), { email: "required" });
    assert.equal(why(await findPerson(judge, "sara@example.sa")), "denied");
    assert.equal(why(await findPerson(await app.staff(amal, all), "sara@example.sa")), "denied", "the database asks again");
    assert.equal((await lines()).length, before.length + 4, "these four looked for nobody");
  });

  const rights = ["vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
  await db.query("INSERT INTO souqak.stores (id, active, label) VALUES ('stall',true,'كشك'), ('other',true,'Other')");
  await db.query("INSERT INTO souqak.memberships VALUES ($1,'stall',true,$2)", [sara, rights]);
  await db.query("INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (true,$1)", [boss]);

  await t.test("a product that waits names its store and shows its pictures, which staff open only until the decision", async () => {
    const seller = await app.member(sara, "stall");
    const draft = good(await createProduct(seller, { nameAr: "كوب", nameEn: "Cup", descriptionAr: "وصف", descriptionEn: "Words",
      priceMinor: 1200, currency: "SAR" }, randomUUID()));
    const picture = async (position, scan) => {
      const id = `f-${randomUUID()}`;
      await db.query(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, width, height,
          sha256, storage_key, scan, uploaded_by, upload_key)
        VALUES ($1,'stall','product-picture',$2,$3,'a.png','image/png',10,7,5,$4,gen_random_uuid(),$5,'x',gen_random_uuid())`,
      [id, draft.id, position, "a".repeat(64), scan]);
      return id;
    };
    const second = await picture(3, "clean"), first = await picture(2, "clean"), unknown = await picture(1, "waiting");
    const open = async (who, id) => (await who.query("SELECT souqak.open_file($1) AS answer", [id])).rows[0].answer;
    assert.equal((await open(judge, first)).outcome, "missing", "a draft is the store's own");
    const { revision } = await one("SELECT revision::text FROM souqak.products WHERE id=$1", [draft.id]);
    assert.equal(good(await changeProduct(seller, draft.id, "publish", revision)).status, "waiting");
    const [row] = good(await listWaiting(judge)).products;
    assert.deepEqual([row.id, row.storeId, row.storeAr, row.storeEn, row.pictures],
      [draft.id, "stall", "كشك", "كشك", [first, second].map(id => ({ id, width: 7, height: 5 }))]);
    const seen = await open(judge, first);
    assert.deepEqual([seen.outcome, seen.public, seen.permissions.includes("staff.listing.review")], ["ok", false, true]);
    assert.notEqual((await open(judge, unknown)).outcome, "ok");
    await worker(old, ["staff.listing.manage"]);
    assert.equal((await open(await app.staff(old), first)).outcome, "missing", "only who decides");
    await db.query("UPDATE souqak.products SET waiting=false, sent_at=NULL WHERE id=$1", [draft.id]).catch(() =>
      db.query("UPDATE souqak.products SET waiting=false WHERE id=$1", [draft.id]));
    assert.equal((await open(judge, first)).outcome, "missing");
    await db.query("UPDATE souqak.products SET waiting=true, sent_at=now() WHERE id=$1", [draft.id]);
  });

  await t.test("who turns the check sees how it stands", async () => {
    for (const who of [old, amal]) assert.deepEqual(good(await readListingReview(await app.staff(who))), { isOn: true });
    assert.equal(why(await readListingReview(await app.staff(sara))), "denied");
    assert.equal(why(await readListingReview(await app.staff(sara, all))), "denied", "the database asks again");
  });

  await t.test("the money lists name the store, and one call counts what each person may see", async () => {
    const ask = () => db.query(`INSERT INTO money.withdrawals (merchant_id, request_key, amount_minor, fee_minor, label, bank_name, last_four, requested_by)
      VALUES ('stall',gen_random_uuid(),500,10,'x','Bank','1234','x')`);
    await ask();
    const [request] = good(await listRequests(chief)).withdrawals;
    assert.deepEqual([request.merchantId, request.storeAr, request.storeEn], ["stall", "كشك", "كشك"]);
    const work = async (id = boss) => good(await waitingWork(await app.staff(id)));
    const { differences, ...counts } = await work();
    assert.deepEqual(counts, { applications: 0, listings: 1, support: 0, disputes: 0, withdrawals: 1, latePayments: 0 });
    assert.equal(differences.total, 1, "a withdrawal that was never booked");
    await ask();
    let now = await work();
    assert.deepEqual([now.withdrawals, now.differences], [2, differences], "the comparison of the last hour is kept");
    await db.query("UPDATE money.last_check SET at = at - interval '61 minutes'");
    now = await work();
    assert.equal(now.differences.total, 2, "an older one is made again");
    await ask();
    const check = good(await checkLedger(chief));
    assert.deepEqual([check.total, ...new Set(check.differences.map(one => one.storeAr))], [3, "كشك"]);
    assert.equal((await work()).differences.total, 3, "the full check is the newest number");
    assert.deepEqual(await work(amal), { listings: 1 });
    assert.deepEqual(await work(old), {});
    assert.equal(why(await waitingWork(await app.staff(sara, all))), "denied", "not staff any more");
    assert.equal(await count("money.last_check"), 1);
  });

  await t.test("the role of a person follows the team record, also for a row that was wrong before", async () => {
    const [head, helper] = ["head", "helper"];
    for (const name of [head, helper]) {
      await app.addPerson(name);
      await db.query("INSERT INTO souqak.memberships VALUES ($1,'other',true,$2)", [name, rights]);
    }
    let held = rights;
    const team = (...owners) => JSON.stringify({ members: [head, helper].map(name => [name,
      { owner: owners.includes(name), permissions: held, membershipVersion: "1" }]), pending: [], events: [] });
    const roles = async () => (await db.query("SELECT role FROM team_private.people WHERE merchant_id='other' ORDER BY account_id")).rows.map(row => row.role);
    const write = (...owners) => db.query("UPDATE team_private.state SET payload=$1 WHERE merchant_id='other'", [team(...owners)]);
    await db.query("INSERT INTO team_private.state (merchant_id, payload) VALUES ('other',$1)", [team(head)]);
    await write(head, helper);
    assert.deepEqual(await roles(), ["owner", "assistant"], "the fault: an owner who still stands as staff");
    await app.finish();
    assert.deepEqual(await roles(), ["owner", "owner"], "the migration repairs what is wrong today");
    await write(head);
    assert.deepEqual(await roles(), ["owner", "assistant"]);
    await db.query("UPDATE team_private.people SET role='manager' WHERE account_id='helper'");
    held = rights.slice(0, 2);
    await write(head);
    assert.deepEqual(await roles(), ["owner", "manager"], "a role that the store chose stays");
    await write(head, helper);
    assert.deepEqual(await roles(), ["owner", "owner"]);
  });
});
