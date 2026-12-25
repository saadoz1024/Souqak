// The pictures of a public store on embedded PostgreSQL: which of them the page may show, as withOpenPictures of
// lib/store-page.ts asks the database. Run with: node --test tests/store-pictures.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { addSetting, publicBranches, publicStore, publishPage, savePage, stepSetting } from "../lib/server/store-settings.ts";
import { withOpenPictures } from "../lib/store-page.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

process.env.SOUQAK_PUBLIC_STORES = "1";

const rights = ["vendor.store.read", "vendor.store.write", "vendor.store.publish", "vendor.locations.write"];

test("a visitor's page names only pictures that a visitor can open", async t => {
  const { db, as, member, guest } = await openDatabase({ owner: ["shop-a", rights], other: ["shop-b", rights] });
  t.after(() => db.close());
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const owner = member("owner");
  async function upload(person = "owner", store = "shop-a") {
    const [key, click, id] = [randomUUID(), randomUUID(), `f-${randomUUID()}`];
    const ask = async (call, values) => (await as(person, store, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    assert.equal((await ask("begin_upload($1,$2,$3,'store-picture',NULL,1000)", [key, click, store])).outcome, "ok");
    assert.equal((await ask("finish_upload($1,$2,$3,'store-picture',NULL,$4,$5)", [key, click, store, id,
      { name: "a.png", mediaType: "image/png", bytes: 1000, width: 100, height: 100, sha256: "a".repeat(64) }])).outcome, "ok");
    return id;
  }
  const scan = (id, state) => db.query("UPDATE souqak.files SET scan = $1 WHERE id = $2", [state, id]);
  const [logo, cover, door, draft, foreign] = [await upload(), await upload(), await upload(), await upload(), await upload("other", "shop-b")];

  const saved = good(await savePage(owner, "0", { profile: { handle: "cedar", name: { ar: "أرز", en: "Cedar" }, logoFileId: logo, coverFileId: cover } }));
  good(await publishPage(owner, saved.revision));
  const { id, revision } = good(await addSetting(owner, "location", randomUUID(), { nameAr: "الفرع الرئيسي", country: "SA", city: "الرياض", address: "طريق الملك فهد", pictureFileId: door }));
  good(await stepSetting(owner, "location", id, "publish", revision));

  const store = async () => { const [{ logoFileId, coverFileId }] = await withOpenPictures(guest, [good(await publicStore(guest, "cedar"))], ["logoFileId", "coverFileId"]); return [logoFileId, coverFileId]; };
  const branch = async () => (await withOpenPictures(guest, good(await publicBranches(guest, "cedar")), ["pictureFileId"])).map(one => one.pictureFileId);

  await t.test("a picture in the scan is left out, one by one", async () => {
    assert.deepEqual([await store(), await branch()], [[null, null], [null]]);
    await scan(logo, "clean");
    assert.deepEqual([await store(), await branch()], [[logo, null], [null]]);
    await scan(cover, "clean");
    await scan(door, "clean");
    assert.deepEqual([await store(), await branch()], [[logo, cover], [door]]);
  });
  await t.test("a refused picture is left out, and the others stay", async () => {
    await scan(cover, "refused");
    assert.deepEqual([await store(), await branch()], [[logo, null], [door]]);
    await scan(cover, "clean");
  });
  await t.test("no file, an unknown one, a draft and another store's draft are nobody's picture", async () => {
    for (const id of [draft, foreign]) await scan(id, "clean");
    const asked = [null, "f-nobody", "", draft, foreign, logo, logo].map(picture => ({ picture }));
    assert.deepEqual((await withOpenPictures(guest, asked, ["picture"])).map(one => one.picture), [null, null, null, null, null, logo, logo]);
  });
  await t.test("the owner's own rights open nothing on the public page", async () => {
    // The page asks with `open.guest`. Asked as the owner, the database opens the draft too, but does not call it public.
    const asOwner = (sql, values) => as("owner", "shop-a", sql, values);
    assert.equal((await asOwner("SELECT souqak.open_file($1) AS answer", [draft])).rows[0].answer.outcome, "ok");
    assert.deepEqual(await withOpenPictures(asOwner, [{ picture: draft }], ["picture"]), [{ picture: null }]);
  });
});
