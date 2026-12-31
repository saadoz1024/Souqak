// Delivery and packaging of a manufacturing draft in the database: what is saved comes back, the rest of the draft stays, and no factory
// notices anything. Run with: node --test tests/supplier-manufacturing-delivery.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeManufacturing, listManufacturing, readManufacturing } from "../lib/server/manufacturing.ts";
import { checkDraft, draftInput, formOf } from "../lib/supplier-manufacturing-draft.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const shop = "delivery-shop", maker = "delivery-maker", label = (ar, en) => ({ ar, en });
const supplies = ["supplier.manufacturing.read", "supplier.manufacturing.write"], makes = ["factory.request.read", "factory.request.quote"];

test("delivery and packaging of a manufacturing draft", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  for (const [store, kind, person, rights] of [[shop, "supplier", a, supplies], [maker, "factory", b, makes]]) {
    await admin("INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,$2,$1)", [store, kind]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person.id, store, rights]);
  }
  await admin("INSERT INTO dashboard.entitlements VALUES ($1,$2,'supplier','home')", [a.id, shop]);
  await admin("INSERT INTO directory.entitlements VALUES ($1,$2,'supplier.factories.read')", [a.id, shop]);
  await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'factory',$2,true)", [maker,
    JSON.stringify({ id: "wave-mill", name: label("مصنع الموج", "Wave Mill"), city: label("جدة", "Jeddah"), products: [], capabilities: [], leadDays: 20, minimumUnits: 200 })]);
  await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id=$1", [maker]);
  const picture = "f-" + randomUUID();
  await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, name, media_type, bytes, sha256, storage_key, scan, uploaded_by, upload_key)
    VALUES ($1,$2,'manufacturing-attachment','drawing.pdf','application/pdf',1000,$3,$4,'clean',$5,$6)`, [picture, shop, "a".repeat(64), randomUUID(), a.id, randomUUID()]);
  const member = (accountId, merchantId, permissions) => ({ accountId, merchantId, memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values) });
  const supplier = member(a.id, shop, supplies), factory = member(b.id, maker, makes);
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const day = shift => new Date(Date.now() + 3 * 3_600_000 + shift * 86_400_000).toISOString().slice(0, 10);

  // Every field of the other steps is filled in, and nothing of this one.
  let saved = good(await changeManufacturing("supplier", supplier, null, { key: randomUUID(), picture, files: [], factories: ["wave-mill"], category: label("ملابس", "Clothing"),
    productType: label("هودي", "Hoodie"), color: label("كحلي", "Navy"), print: label("تطريز", "Embroidery"), fabric: label("قطن", "Cotton"), sku: "HD-1", quantity: 500, sizes: "S, M", notes: "سطر\nLine" }));
  const { speed, packaging, requirements, wishedOn, ...others } = saved.specification, { factories } = saved;
  assert.deepEqual([speed, packaging, requirements, wishedOn], [null, null, null, null]);

  const long = "س".repeat(1000) + "\n" + "x".repeat(999), none = { speed: null, packaging: null, requirements: null, wishedOn: null };
  const input = change => draftInput({ ...formOf(saved), ...change }, saved);
  const edit = body => changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: saved.revision, ...body });
  /** Saves as the page does, opens the draft again and compares all of it. */
  async function keeps(change, expected) {
    assert.deepEqual(checkDraft({ ...formOf(saved), ...change }, { today: day(0), savedWish: saved.specification.wishedOn }), {});
    good(await edit(input(change)));
    saved = good(await readManufacturing("supplier", supplier, saved.id));
    assert.deepEqual(saved.specification, { ...others, ...expected });
    assert.deepEqual([saved.status, saved.factories, saved.offers], ["draft", factories, []]);
  }

  await t.test("each value comes back, and the fields of the other steps stay", async () => {
    await keeps({ wishedOn: day(0), speed: "fast", packaging: "custom", requirements: " فحص الجودة\r\nBoxes of 20 " },
      { wishedOn: day(0), speed: "fast", packaging: "custom", requirements: "فحص الجودة\nBoxes of 20" });
    await keeps({ wishedOn: "2028-02-29", speed: "normal", packaging: "basic", requirements: long }, { wishedOn: "2028-02-29", speed: "normal", packaging: "basic", requirements: long });
    await keeps({ speed: "economy" }, { wishedOn: "2028-02-29", speed: "economy", packaging: "basic", requirements: long });
  });
  await t.test("no packaging and not filled in stay two things", async () => {
    await keeps({ wishedOn: "", speed: "", packaging: "none", requirements: " \n " }, { ...none, packaging: "none" });
    assert.equal(formOf(saved).packaging, "none");
    await keeps({ packaging: "" }, none);
    assert.equal(formOf(saved).packaging, "");
  });
  await t.test("what is wrong is refused and changes nothing", async () => {
    const before = good(await readManufacturing("supplier", supplier, saved.id));
    for (const [field, value, code] of [["wishedOn", "2027-02-29", "invalid"], ["wishedOn", "2027-04-31", "invalid"], ["wishedOn", "01/03/2027", "invalid"], ["speed", "today", "invalid"],
      ["packaging", "box", "invalid"], ["requirements", "x".repeat(2001), "too_long"], ["requirements", "bell\u0007", "invalid"]]) {
      const answer = await edit({ ...input({}), [field]: value });
      assert.deepEqual([answer.code, answer.errors], ["invalid", { [field]: code }], `${field} ${value.slice(0, 12)}`);
    }
    assert.deepEqual(good(await readManufacturing("supplier", supplier, saved.id)), before);
  });
  await t.test("a day that is over: the page refuses it, the server saves it in a draft", async () => {
    // Not a wish of ours but how the server is: it asks only when a request is sent. If this ever changes, the page may lean on it.
    const over = day(-3), form = { ...formOf(saved), wishedOn: over };
    assert.deepEqual(checkDraft(form, { today: day(0), savedWish: null }), { wishedOn: "past" });
    good(await edit(input({ wishedOn: over })));
    saved = good(await readManufacturing("supplier", supplier, saved.id));
    assert.equal(saved.specification.wishedOn, over);
    // Such a draft can still be changed.
    await keeps({ packaging: "basic" }, { ...none, wishedOn: over, packaging: "basic" });
  });
  await t.test("no factory got any work", async () => {
    const [counts] = await admin(`SELECT (SELECT count(*)::int FROM manufacturing.requests WHERE status='draft') AS drafts, (SELECT count(*)::int FROM manufacturing.offers) AS offers,
      (SELECT count(*)::int FROM manufacturing.batches) AS batches, (SELECT count(*)::int FROM souqak.notifications) AS notifications, (SELECT count(*)::int FROM souqak.simulated_outbox) AS letters`);
    assert.deepEqual(counts, { drafts: 1, offers: 0, batches: 0, notifications: 0, letters: 0 });
    assert.deepEqual(good(await listManufacturing("factory", factory, new URLSearchParams())).items, []);
  });
});
