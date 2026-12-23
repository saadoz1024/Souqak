// A vendor's website on embedded PostgreSQL. Run with: node --test tests/site-pages.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { siteTemplates } from "../lib/site-templates.ts";
import {
  chooseTemplate, createSite, publicSitePage, publishSitePage, readSitePage, readSiteVersion, restoreSiteVersion,
  saveSitePage, showSiteVersion,
} from "../lib/server/site.ts";
import { createPublicStores, publicStore, publishPage, readPage, savePage } from "../lib/server/store-settings.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

process.env.SOUQAK_PUBLIC_STORES = "1";

const all = ["vendor.store.read", "vendor.store.write", "vendor.store.publish"];
const people = {
  owner: ["shop-a", all],
  reader: ["shop-a", ["vendor.store.read"]],
  writer: ["shop-a", ["vendor.store.read", "vendor.store.write"]],
  publisher: ["shop-a", ["vendor.store.read", "vendor.store.publish"]],
  other: ["shop-b", all],
  third: ["shop-c", all],
  fourth: ["shop-d", all],
};
const page = (...content) => ({ root: { props: { accent: "#674096" } }, content });
const title = value => page({ type: "Heading", props: { id: "t", value } });
const chosen = (...ids) => ({ type: "Products", props: { id: "p", pick: "chosen", products: ids.map(product => ({ product })) } });
const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };

test("a vendor's website", async t => {
  const { db, as, member, guest, count } = await openDatabase(people);
  t.after(() => db.close());
  const [owner, reader, writer, publisher, other, third, fourth] = Object.keys(people).map(name => member(name));
  const save = async (who, data) => good(await saveSitePage(who, "home", good(await readSitePage(who, "home")).revision, data)).revision;
  const draft = async (who = owner) => good(await readSitePage(who, "home"));
  const seen = async (handle = "cedar") => good(await publicSitePage(guest, handle, "home"));
  const heading = data => data.content[0].props.value;
  const profile = (handle, name) => ({ profile: { handle, name: { ar: "", en: name } } });
  for (const [who, handle] of [[owner, "cedar"], [other, "dune"]]) good(await savePage(who, "0", profile(handle, handle)));
  const add = async (id, store, published) => {
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1 || '-page',false,'ا',$1,'ا','A','kitchen','b',100,100,0,'s',0)`, [id, store]);
    if (published) await db.query("UPDATE souqak.products SET published=true WHERE id=$1", [id]);
  };
  await add("cup", "shop-a", true);
  await add("plate", "shop-a", true);
  await add("lamp", "shop-a", false);
  await add("foreign", "shop-b", true);

  const origin = "https://souqak.test";
  const send = (handle, method, body, extra = {}, search = "") => (...rest) => handle(new Request(`${origin}/x${search}`, {
    method, headers: { host: "souqak.test", origin, "content-type": "application/json", ...extra },
    ...(body && { body: JSON.stringify(body) }) }), ...rest);
  const said = async response => [response.status, await response.json()];

  await t.test("a draft is private, and the first publication takes the store's name and link along", async () => {
    const empty = await draft();
    assert.deepEqual(empty, { revision: "0", data: null, template: null, savedAt: null, savedBy: null, products: [], files: [],
      live: null, open: true, versions: [], store: { revision: "1", profile: { handle: "cedar", name: { ar: "", en: "cedar" } } } });
    assert.deepEqual(good(await saveSitePage(owner, "home", "0", title("One"))), { revision: "1", data: title("One") });
    assert.equal((await publicSitePage(guest, "cedar", "home")).code, "missing");
    assert.equal((await publicStore(guest, "cedar")).code, "missing");
    assert.deepEqual(good(await publishSitePage(owner, "home", "1", "1")), { live: "1", open: true, store: "1" });
    assert.equal(heading((await seen()).data), "One");
    assert.equal(good(await publicStore(guest, "cedar")).name.en, "cedar");
    await save(owner, title("Two"));
    assert.equal(heading((await seen()).data), "One", "a new draft does not reach shoppers");
    const now = await draft(reader);
    assert.deepEqual([now.revision, now.live, now.savedBy, now.versions.map(one => [one.revision, one.published, one.by])],
      ["2", "1", "owner", [["1", true, "owner"]]]);
  });

  await t.test("without a name or a link nothing is published", async () => {
    good(await saveSitePage(third, "home", "0", title("C")));
    assert.deepEqual((await publishSitePage(third, "home", "1")).errors, { "profile.handle": "required", "profile.name": "required" });
    good(await savePage(third, "0", { profile: { name: { ar: "", en: "C" } } }));
    assert.deepEqual((await publishSitePage(third, "home", "1", "1")).errors, { "profile.handle": "required" });
    assert.equal(await count("SELECT count(*) FROM appearance_private.site_versions WHERE merchant_id='shop-c'"), 0);
  });

  await t.test("the first publication takes only the store page that the person saw", async () => {
    good(await savePage(third, "1", { profile: { handle: "elm", contact: { phone: "+966 50 000 0001" } } }));
    const unseen = { ok: false, code: "store_unseen", revision: "2" };
    assert.deepEqual(await publishSitePage(third, "home", "1", "1"), unseen, "a colleague saved a phone number since then");
    assert.deepEqual(await publishSitePage(third, "home", "1"), unseen, "no number");
    assert.deepEqual(await publishSitePage(third, "home", "1", null), unseen, "null is no number either");
    assert.deepEqual((await publishSitePage(third, "home", "1", 2)).errors, { storeRevision: "invalid" });
    const post = await send(createSite(async () => third, origin), "POST", { action: "publish", revision: "1" })("shop-c", ["home"]);
    assert.deepEqual(await said(post), [409, { error: "store_unseen", revision: "2" }]);
    assert.equal((await publicStore(guest, "elm")).code, "missing");
    assert.equal((await publicSitePage(guest, "elm", "home")).code, "missing");
    assert.equal(await count("SELECT count(*) FROM appearance_private.live_versions WHERE merchant_id='shop-c'"), 0);
    const { store } = await draft(third);
    assert.deepEqual([store.revision, store.profile.handle, store.profile.contact], ["2", "elm", { phone: "+966500000001", whatsapp: null, email: null }]);
    assert.equal(await count("SELECT count(*) FROM appearance_private.site_versions WHERE merchant_id='shop-c'"), 0);
    assert.deepEqual(good(await publishSitePage(third, "home", "1", "2")), { live: "1", open: true, store: "2" });
    assert.equal((await draft(third)).store, null, "live already, so nothing more goes out");
    // From now on the store page is published by itself.
    good(await savePage(third, "2", { profile: { contact: { phone: "+966 50 000 0002" } } }));
    assert.deepEqual(good(await publishSitePage(third, "home", await save(third, title("C2")))), { live: "2", open: true });
    assert.equal((await seen("elm")).contact.phone, "+966500000001");
    assert.equal(good(await publicStore(guest, "elm")).contact.phone, "+966500000001");
    assert.deepEqual(await publishSitePage(third, "home", "2", "1"), { ok: true, value: { live: "2", open: true } }, "no number is needed any more");
    assert.deepEqual(await publishSitePage(third, "home", "2", null), { ok: true, value: { live: "2", open: true } }, "nor is null in the way");
  });

  await t.test("the older save is refused and nothing is lost", async () => {
    const { revision } = await draft();
    good(await saveSitePage(owner, "home", revision, title("First")));
    const late = await saveSitePage(writer, "home", revision, title("Second"));
    assert.deepEqual(late, { ok: false, code: "stale", revision: String(Number(revision) + 1) });
    assert.equal(heading((await draft()).data), "First");
    assert.equal((await publishSitePage(owner, "home", revision)).code, "stale");
    assert.equal((await chooseTemplate(writer, "home", revision, "calm")).code, "stale");
    assert.equal((await restoreSiteVersion(writer, "home", revision, "1")).code, "stale");
    assert.equal((await saveSitePage(third, "home", "0", title("x"))).code, "stale", "there is a draft already");
  });

  await t.test("a save over a colleague's draft keeps that draft when asked", async () => {
    good(await chooseTemplate(owner, "home", (await draft()).revision, "calm"));
    const theirs = await draft();
    const rows = () => count("SELECT count(*) FROM appearance_private.site_versions");
    const before = await rows();
    const mine = () => saveSitePage(writer, "home", theirs.revision, title("Mine"), true);
    const { revision } = good(await mine());
    assert.deepEqual(good(await mine()).revision, revision, "a double click");
    assert.equal(await rows(), before + 1);
    const now = await draft();
    assert.deepEqual([heading(now.data), now.savedBy, now.template], ["Mine", "writer", "calm"]);
    const kept = now.versions.find(one => one.revision === theirs.revision);
    assert.deepEqual([kept.published, kept.by, kept.template], [false, "owner", "calm"]);
    assert.deepEqual(good(await readSiteVersion(reader, "home", theirs.revision)).data, theirs.data);
    assert.equal((await readSiteVersion(member("other", { merchantId: "shop-a" }), "home", theirs.revision)).code, "denied");
    const { rows: [line] } = await db.query("SELECT actor, action, revision::text FROM souqak.setting_history WHERE subject='site' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(line, { actor: "writer", action: "keep", revision });
    assert.deepEqual((await saveSitePage(writer, "home", revision, title("x"), "yes")).errors, { keep: "invalid" });
    assert.equal((await saveSitePage(writer, "home", theirs.revision, title("x"), true)).code, "stale");
    assert.equal((await saveSitePage(reader, "home", revision, title("x"), true)).code, "denied");
    await assert.rejects(as("writer", "shop-a", "SELECT souqak.save_site_page('shop-a','home',$1,'{}',NULL,'x')", [revision]), /Unknown way/);
    const post = body => send(createSite(async () => writer, origin), "POST", { action: "save", ...body })("shop-a", ["home"]);
    assert.deepEqual(await said(await post({ revision, data: title("Over the address"), keep: true })),
      [200, { result: { revision: String(Number(revision) + 1), data: title("Over the address") } }]);
    assert.equal(await rows(), before + 2);
    good(await saveSitePage(writer, "home", String(Number(revision) + 1), title("Plain"), false));
    assert.equal(await rows(), before + 2, "a plain save keeps nothing");
  });

  await t.test("a double click saves, chooses and publishes once", async () => {
    const { revision } = await draft();
    const rows = () => count("SELECT count(*) FROM appearance_private.site_versions");
    const lines = () => count("SELECT count(*) FROM souqak.setting_history WHERE subject='site'");
    const twice = async step => { const first = await step(); assert.deepEqual(await step(), first); return good(first); };
    const { revision: saved } = await twice(() => saveSitePage(owner, "home", revision, title("Again")));
    assert.equal(saved, String(Number(revision) + 1));
    let before = [await rows(), await lines()];
    const { revision: copied } = await twice(() => chooseTemplate(owner, "home", saved, "calm"));
    assert.deepEqual([copied, await rows(), await lines()], [String(Number(saved) + 1), before[0] + 1, before[1] + 1]);
    before = [await rows(), await lines()];
    await twice(() => publishSitePage(owner, "home", copied));
    assert.deepEqual([await rows(), await lines()], [before[0] + 1, before[1] + 1]);
  });

  await t.test("a template is a copy, the store keeps its name, and the old draft comes back", async () => {
    await save(owner, title("Mine"));
    const before = await draft();
    const store = good(await readPage(owner)).page;
    const template = siteTemplates.find(one => one.id === "motion");
    good(await chooseTemplate(owner, "home", before.revision, "motion"));
    const copied = await draft();
    assert.deepEqual([copied.template, copied.data], ["motion", template.data]);
    assert.deepEqual(good(await readPage(owner)).page, store);
    assert.equal(await count("SELECT count(*) FROM souqak.products WHERE merchant_id='shop-a'"), 3);

    // Souqak changes its template later. The store's copy is its own.
    const headline = template.data.content[1].props.title;
    template.data.content[1].props.title = "Changed";
    try {
      assert.deepEqual((await draft()).data.content[1].props.title, headline);
    } finally { template.data.content[1].props.title = headline; }

    assert.deepEqual(copied.versions.find(one => one.revision === before.revision).published, false);
    const back = good(await restoreSiteVersion(owner, "home", copied.revision, before.revision));
    assert.deepEqual([back.data, back.left], [before.data, 0]);
    assert.equal(good(await readSiteVersion(owner, "home", copied.revision)).template, "motion", "and the template was kept too");
    assert.deepEqual((await chooseTemplate(owner, "home", back.revision, "nothing")).errors, { template: "invalid" });
  });

  await t.test("an earlier version is shown again at once, or copied into the draft", async () => {
    await save(owner, title("New"));
    const now = await draft();
    good(await publishSitePage(owner, "home", now.revision));
    assert.equal(heading((await seen()).data), "New");
    assert.deepEqual(good(await showSiteVersion(publisher, "home", now.revision, "1")), { live: "1" });
    assert.equal(heading((await seen()).data), "One");
    assert.deepEqual((await draft()).data, now.data, "the draft stays");
    assert.equal((await showSiteVersion(owner, "home", now.revision, "1")).ok, true, "a repeated click");
    const [first, second] = [now.revision, (await draft()).versions.find(one => one.published && one.revision !== now.revision && one.revision !== "1").revision];
    assert.equal((await showSiteVersion(owner, "home", first, second)).code, "stale", "somebody else showed another one");
    const kept = (await draft()).versions.find(one => !one.published).revision;
    assert.equal((await showSiteVersion(owner, "home", "1", kept)).code, "missing", "a kept draft was never public");
    assert.equal((await showSiteVersion(owner, "home", "1", "999")).code, "missing");
    assert.equal((await restoreSiteVersion(owner, "home", now.revision, "999")).code, "missing");
    const copied = good(await restoreSiteVersion(writer, "home", now.revision, "1"));
    assert.equal(heading(copied.data), "One");
    assert.equal(heading((await seen()).data), "One");
  });

  await t.test("a published version never changes, not even for the owner of the tables", async () => {
    for (const sql of ["UPDATE appearance_private.site_versions SET data='{}' WHERE revision=1",
      "DELETE FROM appearance_private.site_versions WHERE published", "UPDATE appearance_private.site_versions SET published=true WHERE NOT published"])
      await assert.rejects(db.exec(sql), /never changes/, sql);
  });

  await t.test("a wrong page is refused before the database and nothing is stored", async () => {
    const before = await draft();
    let asked = 0;
    const counted = { ...owner, query: (...given) => { asked++; return owner.query(...given); } };
    for (const [data, errors] of [
      [page({ type: "Html", props: { id: "a" } }), { "content.0.type": "not_supported" }],
      [page({ type: "Heading", props: { id: "a", css: "x" } }), { "content.0.props.css": "not_supported" }],
      [page({ type: "Space", props: { id: "a", size: 999 } }), { "content.0.props.size": "invalid" }],
      [undefined, { data: "required" }],
    ]) assert.deepEqual((await saveSitePage(counted, "home", before.revision, data)).errors, errors);
    assert.deepEqual((await saveSitePage(counted, "home", 5, title("x"))).errors, { revision: "invalid" });
    assert.equal(asked, 0);
    assert.deepEqual(await draft(), before);
    // The database's own limits, for whoever passes the server.
    const put = data => as("owner", "shop-a", "SELECT souqak.save_site_page('shop-a','home',$1,$2::jsonb,NULL,'save')", [before.revision, JSON.stringify(data)]);
    await assert.rejects(put([]), /site_drafts_data_check/);
    await assert.rejects(put({ x: "y".repeat(300_001) }), /site_drafts_data_check/);
    await assert.rejects(as("owner", "shop-a", "SELECT souqak.save_site_page('shop-a','secret',0,'{}',NULL,'save')"), /page_check/);
  });

  await t.test("a hidden product and a product of another store never show", async () => {
    const before = (await draft()).revision;
    assert.deepEqual((await saveSitePage(owner, "home", before, page(chosen("cup", "foreign")))).errors, { "product.foreign": "invalid" });
    assert.deepEqual((await saveSitePage(owner, "home", before, page({ type: "Button", props: { id: "b", to: { kind: "product", product: "foreign" } } }))).errors,
      { "product.foreign": "invalid" });
    const data = page({ type: "Box", props: { id: "box", items: [chosen("lamp", "plate", "cup")] } },
      { type: "Button", props: { id: "b1", to: { kind: "product", product: "lamp" } } },
      { type: "Button", props: { id: "b2", to: { kind: "product", product: "cup" } } });
    await save(owner, data);
    assert.deepEqual((await draft()).products, [{ id: "cup", slug: "cup-page", published: true },
      { id: "lamp", slug: "lamp-page", published: false }, { id: "plate", slug: "plate-page", published: true }]);
    good(await publishSitePage(owner, "home", (await draft()).revision));
    const shown = await seen();
    const ids = value => value.data.content[0].props.items[0].props.products.map(one => one.product);
    assert.deepEqual(ids(shown), ["plate", "cup"]);
    assert.deepEqual(shown.data.content.slice(1).map(one => one.props.to), [null, { kind: "product", product: "cup" }]);
    assert.deepEqual(shown.products.map(one => one.id).sort(), ["cup", "plate"]);
    assert.deepEqual(shown.newest.map(one => one.slug), ["plate-page", "cup-page"]);
    assert.doesNotMatch(JSON.stringify(shown), /lamp|foreign/);
    // The database by itself, without the second look that the server takes.
    const { rows: [{ answer }] } = await guest("SELECT souqak.public_site_page('cedar','home') AS answer");
    assert.deepEqual(answer.named.map(one => one.id).sort(), ["cup", "plate"]);

    // Today's name and price, without a new publication. And a product that is hidden later goes too.
    await db.exec("UPDATE souqak.products SET price_halalas=250, original_halalas=300, name_en='Big cup' WHERE id='cup'");
    const cup = (await seen()).products.find(one => one.id === "cup");
    assert.match(JSON.stringify(cup), /Big cup/);
    assert.notDeepEqual(cup, shown.products.find(one => one.id === "cup"));
    await db.exec("UPDATE souqak.products SET published=false WHERE id='cup'");
    assert.doesNotMatch(JSON.stringify(await seen()), /cup/);

    // Even when the stored page names a foreign product, for example after an error in the server.
    await db.exec(`INSERT INTO appearance_private.site_versions (merchant_id,page,revision,data,published,made_by)
      VALUES ('shop-a','home',9000,'${JSON.stringify(page(chosen("foreign", "plate")))}',true,'test');
      UPDATE appearance_private.site_live SET revision=9000 WHERE merchant_id='shop-a'`);
    assert.doesNotMatch(JSON.stringify(await seen()), /foreign/);
    await db.exec("UPDATE souqak.products SET published=true WHERE id='cup'");
  });

  await t.test("a deleted product is left out when an older version comes back", async () => {
    await add("vase", "shop-a", false);
    await save(owner, page(chosen("vase", "cup")));
    const old = await draft();
    good(await chooseTemplate(owner, "home", old.revision, "calm"));
    await db.exec("DELETE FROM souqak.products WHERE id='vase'");
    const back = good(await restoreSiteVersion(owner, "home", (await draft()).revision, old.revision));
    assert.deepEqual([back.data.content[0].props.products, back.left], [[{ product: "cup" }], 1]);
  });

  async function draftPicture(person, store) {
    const ask = async (call, values) => (await as(person, store, `SELECT souqak.${call} AS answer`, values)).rows[0].answer;
    const [key, click, id] = [randomUUID(), randomUUID(), `f-${randomUUID()}`];
    const content = { name: "a.png", mediaType: "image/png", bytes: 1000, width: 100, height: 100, sha256: "a".repeat(64) };
    assert.equal((await ask("begin_upload($1,$2,$3,'store-picture',NULL,1000)", [key, click, store])).outcome, "ok");
    assert.equal((await ask("finish_upload($1,$2,$3,'store-picture',NULL,$4,$5)", [key, click, store, id, content])).outcome, "ok");
    await db.query("SELECT souqak.set_scan_result(storage_key,'clean') FROM souqak.files WHERE id=$1", [id]);
    return id;
  }
  const picture = file => page({ type: "Picture", props: { id: "pic", pic: { file } } });

  await t.test("a picture is public only while the live page names it, and never one of another store", async () => {
    const opens = async id => (await as(null, null, "SELECT souqak.open_file($1) AS answer", [id])).rows[0].answer.outcome;
    const [first, second, foreign] = [await draftPicture("owner", "shop-a"), await draftPicture("owner", "shop-a"), await draftPicture("other", "shop-b")];
    const before = (await draft()).revision;
    for (const id of [foreign, "f-nothing"])
      assert.deepEqual((await saveSitePage(owner, "home", before, picture(id))).errors, { [`file.${id}`]: "invalid" });
    assert.equal((await draft()).revision, before);
    await save(owner, picture(first));
    assert.equal(await opens(first), "missing", "a draft");
    good(await publishSitePage(owner, "home", (await draft()).revision));
    assert.equal(await opens(first), "ok");
    const old = (await draft()).live;
    assert.equal((await as("owner", "shop-a", "SELECT souqak.delete_file($1,2) AS answer", [first])).rows[0].answer.outcome, "denied", "shoppers see it");
    await save(owner, picture(second));
    good(await publishSitePage(owner, "home", (await draft()).revision));
    assert.deepEqual([await opens(first), await opens(second)], ["missing", "ok"]);

    // Deleted while no shopper saw it: a draft with it is not published, and an older version shows an empty place.
    const again = await save(owner, picture(first));
    const { rows: [{ revision }] } = await db.query("SELECT revision::text FROM souqak.files WHERE id=$1", [first]);
    assert.equal((await as("owner", "shop-a", "SELECT souqak.delete_file($1,$2) AS answer", [first, revision])).rows[0].answer.outcome, "ok");
    const live = (await draft()).live;
    assert.deepEqual((await publishSitePage(owner, "home", again)).errors, { [`file.${first}`]: "invalid" });
    assert.equal((await draft()).live, live);
    good(await showSiteVersion(owner, "home", live, old));
    assert.equal((await seen()).data.content[0].props.pic, null);
    good(await showSiteVersion(owner, "home", old, live));
    assert.deepEqual((await seen()).data.content[0].props.pic, { file: second });
  });

  await t.test("the first website names a deleted logo, and lists the WhatsApp number that goes out with it", async () => {
    const logo = await draftPicture("fourth", "shop-d");
    good(await savePage(fourth, "0", { profile: { ...profile("fir", "Fir").profile, logoFileId: logo, contact: { whatsapp: "+966 50 000 0004" } } }));
    good(await saveSitePage(fourth, "home", "0", title("Fir")));
    const { rows: [{ revision }] } = await db.query("SELECT revision::text FROM souqak.files WHERE id=$1", [logo]);
    assert.equal((await as("fourth", "shop-d", "SELECT souqak.delete_file($1,$2) AS answer", [logo, revision])).rows[0].answer.outcome, "ok");
    const { store } = await draft(fourth);
    assert.deepEqual(store.profile.contact, { phone: null, whatsapp: "+966500000004", email: null });
    assert.deepEqual((await publishSitePage(fourth, "home", "1", store.revision)).errors, { "profile.logoFileId": "invalid" });
    assert.deepEqual([(await publicStore(guest, "fir")).code, (await publicSitePage(guest, "fir", "home")).code], ["missing", "missing"]);
    good(await savePage(fourth, "1", { profile: { logoFileId: null } }));
    good(await publishSitePage(fourth, "home", "1", "2"));
    assert.equal(good(await publicStore(guest, "fir")).contact.whatsapp, "+966500000004");
  });

  const steps = (who, revision) => ({
    read: () => readSitePage(who, "home"), version: () => readSiteVersion(who, "home", "1"),
    save: () => saveSitePage(who, "home", revision, title("Taken over")), template: () => chooseTemplate(who, "home", revision, "calm"),
    restore: () => restoreSiteVersion(who, "home", revision, "1"),
    publish: () => publishSitePage(who, "home", revision), show: () => showSiteVersion(who, "home", revision, "1"),
  });
  const refusedFor = async (who, revision) => {
    const refused = [];
    for (const [name, step] of Object.entries(steps(who, revision))) if ((await step()).code === "denied") refused.push(name);
    return refused;
  };

  await t.test("reading, editing and publishing are three rights, on the server and in the database", async () => {
    const before = await draft();
    // A number that is never right: what is not denied ends as stale and changes nothing.
    const everything = Object.keys(steps(owner, "777"));
    assert.deepEqual(await refusedFor(owner, "777"), []);
    for (const [name, refused] of [["reader", ["save", "template", "restore", "publish", "show"]], ["writer", ["publish", "show"]],
      ["publisher", ["save", "template", "restore"]]]) {
      assert.deepEqual(await refusedFor(member(name), "777"), refused, name);
      // This one claims every right on the server, so only the database can refuse.
      assert.deepEqual(await refusedFor(member(name, { permissions: all }), "777"), refused, `${name}, database`);
    }
    assert.deepEqual(await refusedFor(member("other", { merchantId: "shop-a" }), before.revision), everything, "another store");
    let asked = 0;
    const silent = { ...member("owner"), memberships: [], query: () => { asked++; throw Error(); } };
    assert.deepEqual(await refusedFor(silent, before.revision), everything);
    assert.equal(asked, 0, "the server refuses before it asks");
    assert.deepEqual(await draft(), before);
    for (const sql of ["SELECT * FROM appearance_private.site_drafts", "SELECT * FROM appearance_private.site_versions",
      "SELECT * FROM appearance_private.site_live", "SELECT souqak.may_site('shop-a','read')", "SELECT souqak.site_named('shop-a','{}')"])
      await assert.rejects(as("owner", "shop-a", sql), /permission denied/, sql);
  });

  await t.test("the addresses: every one refuses another store's member", async () => {
    // As request.ts answers for a person without a membership in the store they ask for.
    const site = who => createSite(async (_, store) => ({ ...who, merchantId: store,
      memberships: who.memberships.filter(one => one.merchantId === store), query: (sql, values) => as(who.accountId, store, sql, values) }), origin);
    const { revision } = await draft();
    const bodies = [{ action: "save", data: title("x") }, { action: "template", template: "calm" }, { action: "restore", version: "1" },
      { action: "publish" }, { action: "show", version: "1" }].map(body => ({ ...body, revision }));
    const before = await draft();
    for (const body of bodies)
      assert.deepEqual(await said(await send(site(other), "POST", body)("shop-a", ["home"])), [403, { error: "denied" }], body.action);
    for (const path of [["home"], ["home", "1"]])
      assert.deepEqual(await said(await send(site(other), "GET")("shop-a", path)), [403, { error: "denied" }], path.join("/"));
    assert.deepEqual(await draft(), before);

    const mine = site(owner);
    const [status, { result }] = await said(await send(mine, "GET")("shop-a", ["home"]));
    assert.deepEqual([status, result.revision], [200, revision]);
    assert.deepEqual((await said(await send(mine, "POST", bodies[0])("shop-a", ["home"])))[1].result.revision, String(Number(revision) + 1));
    assert.deepEqual(await said(await send(mine, "POST", { ...bodies[0], data: title("late") })("shop-a", ["home"])),
      [409, { error: "stale", revision: String(Number(revision) + 1) }]);
    assert.deepEqual(await said(await send(mine, "POST", { ...bodies[0], data: page({ type: "Html", props: { id: "a" } }) })("shop-a", ["home"])),
      [400, { error: "invalid", fields: { "content.0.type": "not_supported" } }]);
    assert.deepEqual(await said(await send(mine, "POST", { ...bodies[3], force: true })("shop-a", ["home"])), [400, { error: "invalid", fields: { force: "not_supported" } }]);
    for (const action of ["constructor", "delete", 5])
      assert.deepEqual(await said(await send(mine, "POST", { action, revision })("shop-a", ["home"])), [400, { error: "invalid", fields: { action: "invalid" } }]);
    assert.equal((await send(mine, "POST", bodies[0], { origin: "https://elsewhere.test" })("shop-a", ["home"])).status, 403);
    assert.equal((await send(mine, "POST", bodies[0])("shop-a", ["home", "1"])).status, 405);
    for (const path of [[], ["basket"], ["product"], ["home", "1", "x"]]) assert.equal((await send(mine, "GET")("shop-a", path)).status, 404, path.join("/"));
    assert.equal((await send(mine, "GET")("shop-a", ["home", "x"])).status, 404);
    assert.equal((await send(createSite(async () => null, origin), "GET")("shop-a", ["home"])).status, 401);
    // The largest page passes, one that is too large does not.
    const large = size => page(...Array.from({ length: size }, (_, n) => ({ type: "Words", props: { id: `w${n}`, value: "x".repeat(4900) } })));
    const last = String(Number(revision) + 1);
    assert.equal((await send(mine, "POST", { action: "save", revision: last, data: large(40) })("shop-a", ["home"])).status, 200);
    assert.equal((await send(mine, "POST", { action: "save", revision: last, data: large(60) })("shop-a", ["home"])).status, 413);
  });

  await t.test("the public address, its switch, and a closed store", async () => {
    const stores = createPublicStores(guest, origin);
    const ask = async (...path) => said(await send(stores, "GET")(path));
    const [status, { result }] = await ask("cedar", "pages", "home");
    assert.deepEqual([status, Object.keys(result).sort()], [200, ["contact", "data", "newest", "products", "revision"]]);
    for (const path of [["nobody", "pages", "home"], ["dune", "pages", "home"], ["cedar", "pages"], ["cedar", "pages", "basket"], ["cedar", "pages", "home", "1"]])
      assert.equal((await ask(...path))[0], 404, path.join("/"));
    delete process.env.SOUQAK_PUBLIC_STORES;
    assert.deepEqual(await ask("cedar", "pages", "home"), [503, { error: "stores_closed" }]);
    process.env.SOUQAK_PUBLIC_STORES = "1";
    await db.exec("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await ask("cedar", "pages", "home"))[0], 404);
    assert.equal((await saveSitePage(owner, "home", (await draft()).revision, title("x"))).code, "denied");
    await db.exec("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("when publishing fails halfway nothing is left", async () => {
    good(await saveSitePage(other, "home", "0", title("B")));
    await db.exec(`CREATE FUNCTION public.fail() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''stop''; END';
      CREATE TRIGGER fail BEFORE INSERT ON souqak.setting_history FOR EACH ROW WHEN (NEW.subject = 'site') EXECUTE FUNCTION public.fail()`);
    assert.equal((await publishSitePage(other, "home", "1", "1")).code, "unavailable");
    await db.exec("DROP TRIGGER fail ON souqak.setting_history");
    for (const table of ["site_versions", "site_live", "live_versions"])
      assert.equal(await count(`SELECT count(*) FROM appearance_private.${table} WHERE merchant_id='shop-b'`), 0, table);
    good(await publishSitePage(other, "home", "1", "1"));
    // The store's own page can still be changed and published by itself.
    good(await savePage(other, "1", { profile: { name: { ar: "", en: "Dune 2" } } }));
    good(await publishPage(other, "2"));
    assert.equal(heading((await seen("dune")).data), "B");
  });

  await t.test("a link to the contact follows the live store page, and leads nowhere when the store has none", async () => {
    const button = contact => ({ type: "Button", props: { id: contact, to: { kind: "contact", contact } } });
    const links = async () => { const { data, contact } = await seen("dune"); return [...data.content.map(one => one.props.to), contact]; };
    const change = async contact => good(await savePage(other, good(await readPage(other)).revision, { profile: { contact } })).revision;
    const [phone, whatsapp, email] = ["phone", "whatsapp", "email"].map(contact => ({ kind: "contact", contact }));
    good(await publishSitePage(other, "home", await save(other, page(button("phone"), button("whatsapp"), button("email")))));
    assert.deepEqual(await links(), [null, null, null, null]);
    const revision = await change({ phone: "+966 50 000 0000" });
    assert.deepEqual(await links(), [null, null, null, null], "saved in the store page, not published yet");
    good(await publishPage(other, revision));
    assert.deepEqual(await links(), [phone, null, null, { phone: "+966500000000", whatsapp: null, email: null }]);
    good(await publishPage(other, await change({ whatsapp: "+966 50 000 0003" })));
    assert.deepEqual(await links(), [null, whatsapp, null, { phone: null, whatsapp: "+966500000003", email: null }]);
    good(await publishPage(other, await change({ email: "shop@example.invalid" })));
    assert.deepEqual(await links(), [null, null, email, { phone: null, whatsapp: null, email: "shop@example.invalid" }], "the page itself was not published again");
    assert.deepEqual((await draft(other)).data.content.map(one => one.props.to), [phone, whatsapp, email], "the vendor's draft keeps all");
    // A store page that was saved and published before there was a WhatsApp number.
    await db.exec(`UPDATE appearance_private.drafts SET layout = layout #- '{profile,contact,whatsapp}' WHERE merchant_id='shop-b'`);
    const old = good(await readPage(other));
    assert.ok(!("whatsapp" in old.page.profile.contact));
    good(await publishPage(other, good(await savePage(other, old.revision, { profile: { description: { ar: "", en: "Old" } } })).revision));
    assert.deepEqual(await links(), [null, null, email, { phone: null, email: "shop@example.invalid" }]);
  });

  await t.test("kept drafts stay at twenty, published versions all stay", async () => {
    const published = () => count("SELECT count(*) FROM appearance_private.site_versions WHERE merchant_id='shop-a' AND published");
    const before = await published();
    let { revision } = await draft();
    for (let round = 0; round < 24; round++) ({ revision } = good(await chooseTemplate(owner, "home", revision, round % 2 ? "calm" : "motion")));
    const { versions } = await draft();
    assert.equal(versions.filter(one => !one.published).length, 20);
    assert.equal(versions.find(one => !one.published).revision, String(Number(revision) - 1), "the newest ones");
    good(await saveSitePage(writer, "home", revision, title("Over it"), true));
    const after = (await draft()).versions.filter(one => !one.published);
    assert.deepEqual([after.length, after[0].revision], [20, revision], "a kept draft counts among the twenty");
    assert.equal(await published(), before);
  });
});
