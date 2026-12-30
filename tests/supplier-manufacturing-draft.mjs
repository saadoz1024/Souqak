// A saved manufacturing draft in the database: whole, and no work for any factory. Run with: node --test tests/supplier-manufacturing-draft.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { changeManufacturing, listManufacturing, readManufacturing } from "../lib/server/manufacturing.ts";
import { draftInput, formOf } from "../lib/supplier-manufacturing-draft.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { addManufacturing, factoryWork, noWork, rights, shop } from "./fixtures/manufacturing-stores.mjs";

test("a manufacturing draft", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  const { join, addFile } = await addManufacturing(admin);
  const maker = "fab-sand-loom", work = ["factory.request.read", "factory.request.quote", "factory.attachment.read"];
  await join(a.id);
  for (const store of [maker, "fab-palm-stitch"]) await join(b.id, store, work, false);
  const member = (accountId, merchantId, permissions) => ({ accountId, merchantId, memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values) });
  const supplier = member(a.id, shop, rights), factories = [maker, "fab-palm-stitch"].map(store => member(b.id, store, work));
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const untouched = async () => {
    assert.deepEqual((await admin(factoryWork))[0], noWork);
    for (const factory of factories) assert.deepEqual(good(await listManufacturing("factory", factory, new URLSearchParams())).items, []);
  };
  const [picture, other] = [await addFile(a.id), await addFile(a.id)];

  const form = { ...formOf(null), factories: ["sand-loom", "palm-stitch"], category: { ar: "ملابس", en: "Clothing" }, productType: { ar: "هودي", en: "Hoodie" },
    color: { ar: "كحلي", en: "Navy" }, print: { ar: "تطريز", en: "Embroidery" }, fabric: { ar: "قطن", en: "Cotton" }, sku: "HD-1", quantity: "٥٠٠", sizes: "S, M", notes: "سطر\nLine",
    wishedOn: "2027-03-01", speed: "fast", packaging: "custom", requirements: "صناديق" };
  let saved = good(await changeManufacturing("supplier", supplier, null, { key: randomUUID(), ...draftInput(form, null), picture, files: [other] }));
  // Against what was typed, not against the answer: a field that the database drops would be missing in both answers.
  const { factories: chosen, quantity: _, ...typed } = form;
  assert.deepEqual([saved.status, saved.specification], ["draft", { ...typed, quantity: 500, picture, files: [other] }]);
  assert.deepEqual(saved.factories.map(({ id }) => id), chosen);
  await untouched();

  // One change through the page's own function. Everything else is as before: the other step, both factories, the picture and the file.
  const before = saved, changed = draftInput({ ...formOf(saved), quantity: "750" }, saved);
  saved = good(await changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: saved.revision, ...changed }));
  assert.deepEqual(saved.specification, { ...before.specification, quantity: 750 });
  assert.deepEqual(saved.factories, before.factories);
  await untouched();

  // Whoever may open the draft sees its files. Without the right to read there is no draft, and so nothing to save it from.
  assert.deepEqual(good(await readManufacturing("supplier", supplier, saved.id)).specification.files, [other]);
  await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, [rights[1]]]);
  const writer = member(a.id, shop, [rights[1]]);
  assert.equal((await readManufacturing("supplier", writer, saved.id)).code, "denied");
  await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, rights]);

  // What is wrong is refused before the database, and a stale version by it. Neither leaves anything.
  const rows = async () => (await admin("SELECT to_jsonb(r) AS row FROM manufacturing.requests r ORDER BY r.number")).map(({ row }) => row), was = await rows();
  for (const quantity of [0, -5, 1.5, 10_000_001, "500", "abc"]) {
    const answer = await changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: saved.revision, ...changed, quantity });
    assert.deepEqual([answer.code, Object.keys(answer.errors)], ["invalid", ["quantity"]], String(quantity));
  }
  assert.equal((await changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: before.revision, ...changed })).code, "stale");
  assert.equal((await changeManufacturing("supplier", supplier, null, { key: randomUUID(), ...changed, picture: null, category: { ar: "ملابس" } })).code, "invalid");
  for (const [wrong, errors] of [[{ color: { ar: "كحلي", en: "\u200f" } }, { "color.en": "required" }], [{ sku: "😀".repeat(65) }, { sku: "too_long" }], [{ sku: "a\nb" }, { sku: "invalid" }],
    [{ fabric: { ar: "قطن", en: "\u00a0" } }, { "fabric.en": "required" }]])
    assert.deepEqual((await changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: saved.revision, ...changed, ...wrong })).errors, errors);
  assert.deepEqual(await rows(), was);
  // The longest texts, in characters that JavaScript counts twice.
  const face = n => "😀".repeat(n), longest = { sku: face(64), sizes: face(120), notes: face(2000), requirements: face(2000), fabric: { ar: face(120), en: face(120) } };
  saved = good(await changeManufacturing("supplier", supplier, saved.id, { action: "edit", key: randomUUID(), revision: saved.revision, ...changed, ...longest }));
  assert.deepEqual(saved.specification, { ...before.specification, quantity: 750, ...longest });
  await untouched();
});
