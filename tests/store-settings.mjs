// The store page on embedded PostgreSQL. Run with: node --test tests/store-settings.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addSetting, createPublicStores, createStoreSettings, publicArrivals, publicStore, publicStores, publishPage, readPage,
  restorePage, savePage, publicBranches, stepSetting,
} from "../lib/server/store-settings.ts";
import { randomUUID } from "node:crypto";
import { openDatabase } from "./fixtures/settings-database.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const all = ["vendor.store.read", "vendor.store.write", "vendor.store.publish", "vendor.locations.write",
  "vendor.shipping.write", "vendor.tax.write", "vendor.investment.write", "vendor.workspace.look",
  "vendor.catalog.read", "vendor.catalog.write", "vendor.catalog.publish"];
const people = {
  owner: ["shop-a", all],
  writer: ["shop-a", ["vendor.store.read", "vendor.store.write"]],
  reader: ["shop-a", ["vendor.store.read"]],
  other: ["shop-b", all],
  third: ["shop-c", all],
};
const profile = (handle, name = "Cedar") => ({ handle, name: { ar: "", en: name } });

test("store page", async t => {
  const { db, as, member, guest, count } = await openDatabase(people);
  t.after(() => db.close());
  const [owner, writer, reader, other, third] = Object.keys(people).map(name => member(name));
  const lines = () => count("SELECT count(*) FROM souqak.setting_history");
  const versions = store => count(`SELECT count(*) FROM appearance_private.published_versions WHERE merchant_id='${store}'`);
  const publicName = async handle => (await publicStore(guest, handle)).value?.name.en;
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const revisionOf = async who => good(await readPage(who)).revision;

  await t.test("a draft is private until it is published, and later changes too", async () => {
    assert.deepEqual(good(await readPage(owner)),
      { revision: "0", page: null, live: null, versions: [], history: [] });
    const draft = good(await savePage(owner, "0", { profile: profile("cedar") }));
    assert.equal(draft.revision, "1");
    assert.equal((await publicStore(guest, "cedar")).code, "missing");
    assert.deepEqual(good(await publicStores(guest, null)).stores, []);

    assert.deepEqual(good(await publishPage(owner, "1")), { live: "1" });
    const store = good(await publicStore(guest, "cedar"));
    // The form had one box: the visitor reads that name in both languages.
    assert.deepEqual([store.handle, store.name], ["cedar", { ar: "Cedar", en: "Cedar" }]);
    assert.deepEqual([store.rating.average, store.rating.ratings], [null, 0], "unknown, never invented");
    assert.deepEqual(good(await publicStores(guest, null)).stores.map(one => one.handle), ["cedar"]);

    good(await savePage(owner, "1", { profile: { name: { ar: "أرز", en: "Cedar Home" } } }));
    assert.equal(await publicName("cedar"), "Cedar", "a new draft does not reach shoppers");
    good(await publishPage(owner, "2"));
    assert.equal(await publicName("cedar"), "Cedar Home");
  });

  await t.test("a save changes the parts it was given and leaves the others", async () => {
    const before = good(await readPage(owner));
    good(await savePage(owner, before.revision, {
      profile: { contact: { phone: "+966 50 000 0000", whatsapp: "+966 (50) 000-0009", email: "" }, hours: { sun: [{ from: "09:00", to: "17:00" }] } },
    }));
    const { page, history } = good(await readPage(reader));
    assert.equal(page.profile.handle, "cedar");
    assert.deepEqual(page.profile.contact, { phone: "+966500000000", whatsapp: "+966500000009", email: null });
    assert.deepEqual([history[0].actor, history[0].action, history[0].changes.parts],
      ["owner", "edit", ["profile.contact", "profile.hours"]]);
    assert.match(history[0].at, /^\d{4}-\d\d-\d\dT.*Z$/);
  });

  await t.test("the second editor gets a conflict and nothing is overwritten", async () => {
    const seen = await revisionOf(owner);
    good(await savePage(owner, seen, { profile: { name: { ar: "", en: "First" } } }));
    const before = await lines();
    const second = await savePage(writer, seen, { profile: { name: { ar: "", en: "Second" } } });
    assert.deepEqual([second.code, second.revision], ["stale", String(Number(seen) + 1)]);
    assert.equal((await publishPage(owner, seen)).code, "stale");
    assert.equal(good(await readPage(owner)).page.profile.name.en, "First");
    assert.equal(await lines(), before);
  });

  await t.test("a double click saves and publishes once", async () => {
    const seen = await revisionOf(owner);
    const wish = { profile: { name: { ar: "", en: "Twice" } } };
    const [first, again] = [await savePage(owner, seen, wish), await savePage(owner, seen, wish)];
    assert.deepEqual(good(again), good(first));
    const before = [await versions("shop-a"), await lines()];
    const now = first.value.revision;
    assert.deepEqual([await publishPage(owner, now), await publishPage(owner, now)].map(one => good(one).live), [now, now]);
    assert.deepEqual([await versions("shop-a"), await lines()], [before[0] + 1, before[1] + 1]);
  });

  await t.test("an earlier version comes back and the draft stays", async () => {
    const before = good(await readPage(owner));
    assert.equal(good(await restorePage(owner, before.live.revision, "1")).live, "1");
    assert.equal(await publicName("cedar"), "Cedar");
    const after = good(await readPage(owner));
    assert.deepEqual([after.page, after.revision], [before.page, before.revision]);
    assert.deepEqual([after.history[0].action, after.history[0].revision], ["restore", "1"]);
    assert.equal((await restorePage(owner, before.live.revision, "2")).code, "stale", "somebody restored meanwhile");
    assert.equal((await restorePage(owner, "1", "999")).code, "missing");
    good(await publishPage(owner, before.revision));
    assert.notEqual(await publicName("cedar"), "Cedar");
  });

  await t.test("a link belongs to one store for ever", async () => {
    const taken = { "profile.handle": "taken" };
    assert.deepEqual((await savePage(other, "0", { profile: profile("cedar") })).errors, taken);
    for (const path of ["vendor", "api", "about"])
      assert.deepEqual((await savePage(other, "0", { profile: profile(path) })).errors, taken);

    good(await savePage(owner, await revisionOf(owner), { profile: { handle: "cedar-home" } }));
    good(await publishPage(owner, await revisionOf(owner)));
    assert.equal(good(await publicStore(guest, "cedar")).handle, "cedar-home", "the old link leads to the new one");
    assert.deepEqual((await savePage(other, "0", { profile: profile("cedar") })).errors, taken);

    // Both want it and neither has it yet. The first to publish keeps it.
    good(await savePage(other, "0", { profile: profile("dune") }));
    good(await savePage(third, "0", { profile: profile("dune", "Third") }));
    good(await publishPage(other, "1"));
    const before = await lines();
    assert.deepEqual((await publishPage(third, "1")).errors, taken);
    assert.deepEqual([await versions("shop-c"), await lines()], [0, before]);
    assert.equal(await publicName("dune"), "Cedar");
  });

  await t.test("a store cannot collect links", async () => {
    for (const handle of ["cedar-3", "cedar-4", "cedar-5"]) {
      good(await savePage(owner, await revisionOf(owner), { profile: { handle } }));
      good(await publishPage(owner, await revisionOf(owner)));
    }
    const sixth = await savePage(owner, await revisionOf(owner), { profile: { handle: "cedar-6" } });
    assert.deepEqual(sixth.errors, { "profile.handle": "too_many" });
    good(await savePage(owner, await revisionOf(owner), { profile: { handle: "cedar" } }));
    good(await publishPage(owner, await revisionOf(owner)));
    assert.equal(good(await publicStore(guest, "cedar-4")).handle, "cedar");
  });

  await t.test("a page without a name or link is not published", async () => {
    good(await savePage(third, "1", { profile: { name: { ar: "ثالث", en: "" } } }));
    await db.exec("UPDATE appearance_private.drafts SET layout='{\"theme\":\"blue\"}' WHERE merchant_id='shop-c'");
    assert.deepEqual((await publishPage(third, "2")).errors, { "profile.handle": "required", "profile.name": "required" });
    assert.equal(await versions("shop-c"), 0);
  });

  await t.test("when publishing fails halfway nothing is left", async () => {
    await db.exec(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''stop''; END';
      CREATE TRIGGER fail BEFORE INSERT ON souqak.setting_history FOR EACH ROW WHEN (NEW.action = 'publish')
        EXECUTE FUNCTION public.fail()`);
    await db.exec(`UPDATE appearance_private.drafts SET layout='${JSON.stringify({ profile: profile("oak") })}'
      WHERE merchant_id='shop-c'`);
    const before = await lines();
    assert.equal((await publishPage(third, "2")).code, "unavailable");
    await db.exec("DROP TRIGGER fail ON souqak.setting_history");
    assert.deepEqual([await versions("shop-c"), await lines()], [0, before]);
    assert.equal(await count("SELECT count(*) FROM souqak.store_handles WHERE handle='oak'"), 0);
    assert.equal((await publicStore(guest, "oak")).code, "missing");
    good(await publishPage(third, "2"));
  });

  await t.test("another store and a member without the permission are refused twice", async () => {
    const before = [await lines(), await versions("shop-a")];
    const seen = await revisionOf(owner);
    let asked = 0;
    const unasked = { ...reader, query: () => { asked++; throw Error(); } };
    assert.equal((await savePage(unasked, seen, { profile: { name: { ar: "", en: "Blue" } } })).code, "denied");
    assert.equal((await publishPage(unasked, seen)).code, "denied");
    assert.equal((await restorePage(unasked, seen, "1")).code, "denied");
    assert.equal(asked, 0, "the server refuses before it asks");

    // These claim every permission, so only the database can stop them.
    for (const liar of [member("reader", { permissions: all }), member("other", { merchantId: "shop-a" })]) {
      assert.equal((await savePage(liar, seen, { profile: { name: { ar: "", en: "Blue" } } })).code, "denied");
      assert.equal((await publishPage(liar, seen)).code, "denied");
      assert.equal((await restorePage(liar, seen, "1")).code, "denied");
    }
    assert.equal((await readPage(member("other", { merchantId: "shop-a" }))).code, "denied");
    assert.equal((await publishPage(member("writer", { permissions: all }), seen)).code, "denied");
    assert.deepEqual([await lines(), await versions("shop-a")], before);
    for (const sql of ["SELECT * FROM appearance_private.live_versions", "SELECT * FROM souqak.store_handles",
      "SELECT * FROM souqak.setting_history", "SELECT souqak.go_live('shop-a',1,'publish')",
      "SELECT souqak.live_page('shop-a')", "SELECT souqak.begin_store_page('shop-a','{}')"])
      await assert.rejects(as("owner", "shop-a", sql), /permission denied/, sql);
  });

  await t.test("nothing in the two schemas is open to everybody", async () => {
    const { rows } = await db.query(`SELECT p.oid::regprocedure::text AS name FROM pg_proc p
      WHERE p.pronamespace IN ('souqak'::regnamespace, 'appearance_private'::regnamespace)
        AND (p.proacl IS NULL OR EXISTS (SELECT FROM aclexplode(p.proacl) a WHERE a.grantee = 0))`);
    assert.deepEqual(rows, []);
    const open = await db.query(`SELECT c.relname AS name FROM pg_class c WHERE c.relkind = 'r' AND NOT c.relrowsecurity
      AND c.relnamespace IN ('souqak'::regnamespace, 'appearance_private'::regnamespace) ORDER BY 1`);
    // Three older basket tables have no row rules. The app login must have no right to them at all.
    assert.deepEqual(open.rows.map(one => one.name),
      ["basket_merchant_identities", "basket_product_identities", "basket_slug_origins"]);
    for (const { name } of open.rows)
      await assert.rejects(as("owner", "shop-a", `SELECT * FROM souqak.${name}`), /permission denied/, name);
  });

  await t.test("a closed store disappears and cannot be changed", async () => {
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await publicStore(guest, "cedar")).code, "missing");
    assert.ok(!good(await publicStores(guest, null)).stores.some(one => one.handle === "cedar"));
    assert.equal((await savePage(owner, await revisionOf(owner), { profile: { name: { ar: "", en: "Blue" } } })).code, "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("categories and arrivals show only what is public now", async () => {
    const add = (id, store, category, published) => db.query(`INSERT INTO souqak.products (id, merchant_id, slug,
      published, name_ar, name_en, description_ar, description_en, category, brand, price_halalas, original_halalas,
      rating, store_label, cost_halalas) VALUES ($1,$2,$1,false,'ا','A','ا','A',$3,'b',100,100,0,'s',0)`,
      [id, store, category]).then(() => published && db.query("UPDATE souqak.products SET published=true WHERE id=$1", [id]));
    await add("cup", "shop-a", "kitchen", true);
    await add("plate", "shop-a", "kitchen", true);
    await add("lamp", "shop-a", "light", false);
    await add("foreign", "shop-b", "kitchen", true);
    good(await savePage(owner, await revisionOf(owner), {
      profile: { policies: { returns: { ar: "", en: "Seven days" } } } }));
    good(await publishPage(owner, await revisionOf(owner)));
    const store = good(await publicStore(guest, "cedar"));
    assert.deepEqual(store.categories, [{ id: "kitchen", productCount: 2, image: "/design/plate.webp" }], "the picture of the newest one");
    assert.equal(store.productCount, 2);
    assert.equal(store.policies.privacy, null);

    const fresh = good(await publicArrivals(guest, "cedar", null, 1));
    assert.deepEqual([fresh.total, fresh.products.map(one => one.slug)], [2, ["plate", "cup"]]);
    assert.equal(good(await publicArrivals(guest, "cedar", "light", 1)).total, 0);
    // Hiding and showing again does not make an old product new.
    await db.exec(`UPDATE souqak.product_history SET at = at - interval '31 days' WHERE product_id='cup';
      UPDATE souqak.products SET published=false WHERE id='cup'; UPDATE souqak.products SET published=true WHERE id='cup'`);
    assert.deepEqual(good(await publicArrivals(guest, "cedar", null, 1)).products.map(one => one.slug), ["plate"]);
    assert.equal((await publicArrivals(guest, "nobody", null, 1)).code, "missing");
  });

  await t.test("the list of stores comes in pages", async () => {
    const all = await guest("SELECT souqak.public_stores(null,50) AS answer");
    const links = all.rows[0].answer.stores.map(one => one.handle);
    assert.deepEqual(links, ["cedar", "dune", "oak"]);
    const first = (await guest("SELECT souqak.public_stores(null,2) AS answer")).rows[0].answer;
    assert.deepEqual([first.stores.length, first.next], [2, "dune"]);
    const last = (await guest("SELECT souqak.public_stores('dune',2) AS answer")).rows[0].answer;
    assert.deepEqual([last.stores.map(one => one.handle), last.next], [["oak"], null]);
  });

  await t.test("the look is no longer part of this page", async () => {
    const before = good(await readPage(owner));
    assert.deepEqual((await savePage(owner, before.revision, { theme: "blue" })).errors, { theme: "not_supported" });
    // An older draft can still hold it. The next save drops it, also when the server let it through.
    await db.exec(`UPDATE appearance_private.drafts SET layout = layout || '{"theme":"blue","menu":[]}' WHERE merchant_id='shop-a'`);
    const { rows: [{ answer }] } = await as("owner", "shop-a", "SELECT souqak.save_store_page('shop-a',$1,$2::jsonb) AS answer",
      [before.revision, JSON.stringify({ theme: "green", profile: { name: { ar: "", en: "Plain" } } })]);
    assert.equal(answer.outcome, "ok");
    assert.deepEqual(Object.keys(good(await readPage(owner)).page), ["profile"]);
    const store = good(await publicStore(guest, "cedar"));
    for (const part of ["theme", "heading", "sections", "fonts", "header", "menu", "products"]) assert.ok(!(part in store), part);
  });

  await t.test("an approved application starts with its link and draft", async () => {
    await db.exec("INSERT INTO souqak.stores VALUES ('shop-new',false),('shop-late',false)");
    const begin = async (store, handle) => (await db.query("SELECT souqak.begin_store_page($1,$2::jsonb) AS refusal",
      [store, JSON.stringify({ profile: profile(handle) })])).rows[0].refusal;
    assert.equal(await begin("shop-new", "palm"), null);
    assert.equal(await begin("shop-late", "palm"), "taken");
    assert.equal(await count("SELECT count(*) FROM appearance_private.drafts WHERE merchant_id='shop-late'"), 0);
    assert.equal((await publicStore(guest, "palm")).code, "missing", "still a draft");
  });

  const ask = async (person, store, call, values) =>
    (await as(person, store, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
  async function draftPicture(person, store) {
    const [key, click, id] = [randomUUID(), randomUUID(), `f-${randomUUID()}`];
    const content = { name: "a.png", mediaType: "image/png", bytes: 1000, width: 100, height: 100, sha256: "a".repeat(64) };
    assert.equal((await ask(person, store, "begin_upload($1,$2,$3,'store-picture',NULL,1000)", [key, click, store])).outcome, "ok");
    const saved = await ask(person, store, "finish_upload($1,$2,$3,'store-picture',NULL,$4,$5)", [key, click, store, id, content]);
    assert.equal(saved.outcome, "ok", JSON.stringify(saved));
    await db.query("SELECT souqak.set_scan_result(storage_key,'clean') FROM souqak.files WHERE id=$1", [id]);
    return id;
  }
  const opens = async id => (await ask(null, null, "open_file($1)", [id])).outcome;
  const parentOf = async id => (await db.query("SELECT parent_id FROM souqak.files WHERE id=$1", [id])).rows[0].parent_id;
  const publishLogo = async logoFileId => {
    good(await savePage(owner, await revisionOf(owner), { profile: { logoFileId } }));
    good(await publishPage(owner, await revisionOf(owner)));
  };

  await t.test("a picture is public only while shoppers see the page that names it", async () => {
    const [first, second] = [await draftPicture("owner", "shop-a"), await draftPicture("owner", "shop-a")];
    good(await savePage(owner, await revisionOf(owner), { profile: { logoFileId: first } }));
    assert.equal(await parentOf(first), first);
    assert.equal(await opens(first), "missing", "a draft of the page shows nothing");
    good(await publishPage(owner, await revisionOf(owner)));
    assert.equal(await opens(first), "ok");
    for (const change of ["delete_file($1,$2)"])
      assert.equal((await ask("owner", "shop-a", change, [first, 2])).outcome, "denied", "shoppers see it");
    await publishLogo(second);
    assert.deepEqual([await opens(first), await opens(second)], ["missing", "ok"]);
  });

  await t.test("a deleted logo or cover is never published, and shoppers never get its id", async () => {
    const remove = async id => {
      const { rows: [{ revision }] } = await db.query("SELECT revision::text FROM souqak.files WHERE id=$1", [id]);
      assert.equal((await ask("owner", "shop-a", "delete_file($1,$2)", [id, revision])).outcome, "ok");
    };
    const live = async () => good(await readPage(owner)).live;
    const shown = async () => { const { logoFileId, coverFileId } = good(await publicStore(guest, "cedar")); return [logoFileId, coverFileId]; };
    const [logo, cover, later] = [await draftPicture("owner", "shop-a"), await draftPicture("owner", "shop-a"), await draftPicture("owner", "shop-a")];
    good(await savePage(owner, await revisionOf(owner), { profile: { logoFileId: logo, coverFileId: cover } }));
    good(await publishPage(owner, await revisionOf(owner)));
    const both = (await live()).revision;
    assert.deepEqual(await shown(), [logo, cover]);

    for (const name of ["logoFileId", "coverFileId"]) {
      const gone = await draftPicture("owner", "shop-a");
      good(await savePage(owner, await revisionOf(owner), { profile: { [name]: gone } }));
      await remove(gone);
      assert.deepEqual(await publishPage(owner, await revisionOf(owner)), { ok: false, code: "invalid", errors: { [`profile.${name}`]: "invalid" } });
      assert.equal((await live()).revision, both, "the live page stays");
      good(await savePage(owner, await revisionOf(owner), { profile: { [name]: null } }));
    }
    await publishLogo(later);
    assert.deepEqual(await shown(), [later, null]);
    await remove(logo);
    good(await restorePage(owner, (await live()).revision, both));
    assert.deepEqual(await shown(), [null, cover], "an older version shows an empty place");
    assert.deepEqual(good(await publicStores(guest, null)).stores.filter(one => one.handle === "cedar")
      .map(one => [one.logoFileId, one.coverFileId]), [[null, cover]], "in the list of stores too");
    // Gone while the page is live, whatever the way.
    await db.query("DELETE FROM souqak.files WHERE id=$1", [cover]);
    assert.deepEqual(await shown(), [null, null]);
    await publishLogo(later);
  });

  await t.test("a picture of another store is refused and nothing is attached", async () => {
    const mine = await draftPicture("owner", "shop-a");
    const before = await revisionOf(owner);
    const foreign = await draftPicture("other", "shop-b");
    assert.deepEqual(await savePage(owner, before, { profile: { logoFileId: mine, coverFileId: foreign } }),
      { ok: false, code: "invalid", errors: { "profile.coverFileId": "invalid" } });
    assert.equal(await revisionOf(owner), before);
    assert.equal(await parentOf(mine), null, "the first picture stays a draft");
    assert.equal(await parentOf(foreign), null);
  });

  await t.test("a branch keeps its picture private until it is published", async () => {
    const branch = { nameEn: "Main", country: "SA", city: "Riyadh", address: "King road" };
    const rows = () => count("SELECT count(*) FROM souqak.store_locations WHERE merchant_id='shop-a'");
    const before = await rows();
    assert.deepEqual(await addSetting(owner, "location", randomUUID(), { ...branch, pictureFileId: "f-nothing" }),
      { ok: false, code: "invalid", errors: { pictureFileId: "invalid" } });
    assert.equal(await rows(), before);
    const picture = await draftPicture("owner", "shop-a");
    const saved = good(await addSetting(owner, "location", randomUUID(), { ...branch, pictureFileId: picture }));
    assert.equal(await opens(picture), "missing");
    good(await stepSetting(owner, "location", saved.id, "publish", saved.revision));
    assert.equal(await opens(picture), "ok");
  });

  await t.test("checkout reads the published name and the zones of the store", async () => {
    const name = async store => (await db.query("SELECT * FROM souqak.order_store_name($1)", [store])).rows[0];
    const published = await publicName("cedar");
    assert.ok(published);
    assert.equal((await name("shop-a")).name_en, published);
    assert.equal((await name("shop-new")).name_en, "shop-new", "nothing published");
    await db.exec("UPDATE souqak.stores SET label = 'Approved name' WHERE id = 'shop-new'");
    assert.equal((await name("shop-new")).name_en, "Approved name", "the name from the application, until a page is published");
    const quote = async (service, city) => (await db.query("SELECT * FROM souqak.delivery_quote('shop-a',$1,$2::jsonb)",
      [service, city && JSON.stringify({ country: "SA", city })])).rows.map(row => Number(row.price_minor));
    assert.deepEqual(await quote("standard", "Jeddah"), [0], "no zones: as before");
    good(await addSetting(owner, "zone", randomUUID(), { country: "SA", city: "Riyadh", priceMinor: 1500 }));
    assert.deepEqual(await quote("standard", "riyadh"), [1500]);
    assert.deepEqual(await quote("express", "Riyadh"), [599]);
    for (const service of ["standard", "express"]) assert.deepEqual(await quote(service, "Jeddah"), []);
    assert.deepEqual(await quote("standard", null), [0], "no address chosen yet");
  });

  await t.test("a store that does not sell to the public is nowhere in the shop", async () => {
    const [{ merchant_id: store, handle }] = (await db.query(
      "SELECT merchant_id, handle FROM appearance_private.live_versions WHERE merchant_id='shop-c'")).rows;
    assert.ok(good(await publicStore(guest, handle)));
    await db.query("UPDATE souqak.stores SET kind='supplier' WHERE id=$1", [store]);
    assert.equal((await publicStore(guest, handle)).code, "missing");
    assert.equal((await publicBranches(guest, handle)).code, "missing");
    assert.equal((await publicArrivals(guest, handle, null, 1)).code, "missing");
    assert.ok(!good(await publicStores(guest, null)).stores.some(one => one.handle === handle));
    await db.query("UPDATE souqak.stores SET kind='vendor' WHERE id=$1", [store]);
  });

  await t.test("the addresses answer like the functions", async () => {
    const origin = "https://souqak.test";
    const send = (handle, method, body, extra = {}) => (path, ...rest) => handle(new Request(`${origin}/x${path}`, {
      method, headers: { host: "souqak.test", origin, "content-type": "application/json", ...extra },
      ...(body && { body: JSON.stringify(body) }),
    }), ...rest);
    const settings = createStoreSettings(async (_, store) => store === "shop-a" ? owner : null, origin);
    const page = await send(settings, "GET")("", "shop-a", []);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-store");
    const { revision } = (await page.json()).result;
    const saved = await send(settings, "POST", { action: "save", revision, page: { profile: { name: { ar: "", en: "Yellow" } } } })("", "shop-a", []);
    assert.deepEqual([saved.status, (await saved.json()).result.page.profile.name.en], [200, "Yellow"]);
    const late = await send(settings, "POST", { action: "save", revision, page: { profile: { name: { ar: "", en: "Blue" } } } })("", "shop-a", []);
    assert.deepEqual([late.status, await late.json()], [409, { error: "stale", revision: String(Number(revision) + 1) }]);
    const foreign = await send(settings, "POST", { action: "save", revision, page: { profile: { name: { ar: "", en: "Blue" } } } },
      { origin: "https://elsewhere.test" })("", "shop-a", []);
    assert.equal(foreign.status, 403);
    assert.equal((await send(settings, "GET")("", "shop-b", [])).status, 401);

    const stores = createPublicStores(guest, origin);
    assert.equal((await (await send(stores, "GET")("", ["cedar"])).json()).result.handle, "cedar");
    assert.equal((await send(stores, "GET")("", ["nobody"])).status, 404);
    assert.equal((await send(stores, "GET")("?after=cedar&x=1", [])).status, 400);
    assert.equal((await (await send(stores, "GET")("?page=1", ["cedar", "arrivals"])).json()).result.total, 1);
  });
});
