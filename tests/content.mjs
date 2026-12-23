// Home content and help on embedded PostgreSQL. Run with: node --test tests/content.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  addContent, createPublicContent, createStaffContent, publicArticles, publicHelp, publicHome, readContent, saveContent,
  stepContent,
} from "../lib/server/content.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const both = (word = "Title") => ({ ar: `${word} ع`, en: word });
const item = (extra = {}) => ({ slot: "hero", title: both(), ...extra });

test("home content and help", async t => {
  const { db, as, guest, count } = await openDatabase({ editor: ["shop-a", []], helper: ["shop-a", []] });
  t.after(() => db.close());
  await db.exec("INSERT INTO souqak.staff VALUES ('editor',true,'{staff.content.write}'),('helper',true,'{}')");
  const staff = (name, granted) => ({ accountId: name, granted, query: (sql, values) => as(name, null, sql, values) });
  const editor = staff("editor", ["staff.content.write"]);
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const add = async (kind, fields) => good(await addContent(editor, kind, randomUUID(), fields));
  const publish = async (kind, row) => good(await stepContent(editor, kind, row.id, "publish", row.revision));
  const home = async () => good(await publicHome(guest)).slots;
  const product = async (id, published) => {
    await db.query(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en, description_ar,
      description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,'shop-a',$1,false,'ا','A','ا','A','kitchen','b',100,100,0,'s',0)`, [id]);
    if (published) await db.query("UPDATE souqak.products SET published=true WHERE id=$1", [id]);
  };

  await t.test("an item shows only while it is published and inside its time", async () => {
    const row = await add("content", item());
    assert.deepEqual(await home(), {}, "saved is not published");
    const live = await publish("content", row);
    assert.equal((await home()).hero[0].title.en, "Title");
    const past = { startsAt: "2020-01-01T00:00:00Z", endsAt: "2020-02-01T00:00:00Z" };
    const ended = good(await saveContent(editor, "content", row.id, live.revision, item(past)));
    assert.deepEqual(await home(), {});
    const later = good(await saveContent(editor, "content", row.id, ended.revision, item({ startsAt: "2999-01-01T00:00:00Z" })));
    assert.deepEqual(await home(), {});
    good(await stepContent(editor, "content", row.id, "unpublish", later.revision));
  });

  await t.test("what leads to nothing public is left out", async () => {
    await product("cup", true);
    await product("lamp", false);
    for (const fields of [
      item({ slot: "today", products: ["lamp", "cup"] }), item({ slot: "month", products: ["lamp"] }),
      item({ slot: "tiles", targetKind: "product", targetId: "lamp" }),
      item({ slot: "tiles", position: 1, targetKind: "category", targetId: "kitchen" }),
      item({ slot: "stores", targetKind: "store", targetId: "nobody" }),
    ]) await publish("content", await add("content", fields));
    const slots = await home();
    assert.deepEqual(Object.keys(slots).sort(), ["tiles", "today"]);
    assert.deepEqual(slots.today[0].products.map(one => one.slug), ["cup"]);
    assert.equal(slots.tiles.length, 1);
    await db.query("UPDATE souqak.stores SET kind='supplier' WHERE id='shop-a'").catch(() => {});
    await db.query("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.deepEqual(await home(), {});
    await db.query("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
  });

  await t.test("both languages are asked, and wrong input names each field", async () => {
    assert.deepEqual(await addContent(editor, "content", randomUUID(), item({ title: { ar: "", en: "x" } })),
      { ok: false, code: "invalid", errors: { "title.ar": "required" } });
    assert.deepEqual((await addContent(editor, "content", randomUUID(), item({ slot: "help-email" }))).errors,
      { contact: "required" });
    assert.deepEqual((await addContent(editor, "content", randomUUID(), item({ pictureFileId: "f-none" }))).errors,
      { pictureFileId: "invalid" });
    assert.deepEqual((await addContent(editor, "article", randomUUID(), { topicId: "h-none", title: both(), body: both() }))
      .errors, { topicId: "invalid" });
  });

  await t.test("double click, second editor and delete", async () => {
    const key = randomUUID();
    const rows = () => count("SELECT count(*) FROM souqak.content_items");
    const before = await rows();
    const first = good(await addContent(editor, "content", key, item()));
    good(await addContent(editor, "content", key, item()));
    assert.equal(await rows(), before + 1);
    good(await saveContent(editor, "content", first.id, "1", item({ position: 3 })));
    assert.equal((await saveContent(editor, "content", first.id, "1", item({ position: 4 }))).code, "stale");
    const live = good(await stepContent(editor, "content", first.id, "publish", "2"));
    assert.equal((await stepContent(editor, "content", first.id, "delete", live.revision)).code, "published");
  });

  await t.test("only a staff member with the right reads or changes", async () => {
    const lines = () => count("SELECT count(*) FROM souqak.setting_history");
    const before = await lines();
    for (const who of [staff("helper", []), staff("helper", ["staff.content.write"]), staff("nobody", ["staff.content.write"])]) {
      assert.equal((await readContent(who, "content")).code, "denied");
      assert.equal((await addContent(who, "content", randomUUID(), item())).code, "denied");
      assert.equal((await stepContent(who, "content", "n-x", "delete", "1")).code, "denied");
    }
    assert.equal(await lines(), before);
    await assert.rejects(guest("SELECT * FROM souqak.content_items"), { code: "42501" });
  });

  await t.test("help shows published topics and articles, and search ignores letter forms", async () => {
    const topic = await add("topic", { icon: "truck", title: both("Delivery") });
    const article = await add("article", { topicId: topic.id, title: both("Late parcel"),
      body: { ar: "أين طلبي", en: "Where is my order" } });
    const found = async words => good(await publicArticles(guest, null, words)).map(one => one.title.en);
    await publish("article", article);
    assert.deepEqual(await found("parcel"), [], "the topic is not published");
    assert.equal((await publicArticles(guest, topic.id, null)).code, "missing");
    const live = await publish("topic", topic);
    assert.deepEqual(await found("PARCEL"), ["Late parcel"]);
    assert.deepEqual(await found("اين"), ["Late parcel"]);
    assert.deepEqual(await found("nothing"), []);
    assert.equal((await stepContent(editor, "topic", topic.id, "delete", live.revision)).code, "published");
    const off = good(await stepContent(editor, "topic", topic.id, "unpublish", live.revision));
    assert.equal((await stepContent(editor, "topic", topic.id, "delete", off.revision)).code, "in_use");
    await publish("content", await add("content", item({ slot: "help-phone", contact: "+966500000000", text: both("9-17") })));
    const help = good(await publicHelp(guest));
    assert.deepEqual(help.topics, []);
    assert.equal(help.contacts[0].contact, "+966500000000");
  });

  await t.test("the addresses", async () => {
    const origin = "https://souqak.test";
    const request = (method, body) => new Request(`${origin}/x`, { method,
      headers: { host: "souqak.test", origin, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    const handle = createStaffContent(async () => editor, origin);
    assert.equal((await handle(request("GET"), ["items"])).status, 200);
    assert.equal((await handle(request("POST", { key: randomUUID(), content: item() }), ["items"])).status, 201);
    assert.equal((await handle(request("GET"), ["other"])).status, 404);
    assert.equal((await createStaffContent(async () => null, origin)(request("GET"), ["items"])).status, 401);
    const open = createPublicContent(guest, origin);
    for (const path of [["home"], ["help"]]) assert.equal((await open(request("GET"), path)).status, 200);
    assert.equal((await open(request("GET"), ["search"])).status, 400);
    assert.equal((await open(request("POST", {}), ["home"])).status, 405);
  });
});
