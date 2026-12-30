// Run with: node --test tests/ven-016-product-choice.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { findProducts } from "../lib/server/products.ts";
import { readProductChoice } from "../lib/server/vendor-product-choice.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const now = Date.parse("2026-03-02T21:30:00Z");
const everything = { search: "", status: "", period: "all" };
// id, store, status, created (null: before the history was kept), names
const rows = [
  ["old-oak", "shop-a", "published", null, "كرسي بلوط", "Oak Chair"],
  ["old-draft", "shop-a", "draft", null, "طاولة بلوط", "Oak Table"],
  ["old-archived", "shop-a", "archived", null, "رف بلوط", "Oak Shelf"],
  ["before-90", "shop-a", "published", "2025-12-03T23:59:59+03:00", "سرير", "Bed"],
  ["first-90", "shop-a", "draft", "2025-12-04T00:00:00+03:00", "خزانة بلوط", "Oak Closet"],
  ["first-30", "shop-a", "waiting", "2026-02-02T00:00:00+03:00", "مكتب", "Desk"],
  ["before-7", "shop-a", "published", "2026-02-24T23:59:59+03:00", "ستارة", "Curtain"],
  ["first-7", "shop-a", "published", "2026-02-25T00:00:00+03:00", "صندوق بلوط", "Oak Box"],
  ["archived", "shop-a", "archived", "2026-03-01T00:00:00+03:00", "باب بلوط", "Oak Door 50%_"],
  ["foreign", "shop-b", "published", "2026-03-02T00:00:00+03:00", "كوب بلوط", "Oak Cup"],
];

test("VEN-016 reads a choice of products", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  await admin("UPDATE souqak.memberships SET permissions = permissions || '{vendor.order.read}'");
  await admin("DELETE FROM inventory.stock");
  await admin("DELETE FROM souqak.products");
  const number = {};
  for (const [key, store, status, made, nameAr, nameEn] of rows) {
    const id = "ven-016-" + key;
    [{ number: number[key] }] = await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
        description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,$3,$4,$5,'وصف','Test item','cat','brand',101,110,4,'store',7) RETURNING number::integer`, [id, store, status === "published", nameAr, nameEn]);
    if (status === "waiting") await admin("UPDATE souqak.products SET waiting=true, sent_at=now() WHERE id=$1", [id]);
    if (status === "archived") await admin("UPDATE souqak.products SET archived_at=now() WHERE id=$1", [id]);
    if (made) await admin("UPDATE souqak.product_history SET at=$2 WHERE product_id=$1 AND action='create'", [id, made]);
    else await admin("DELETE FROM souqak.product_history WHERE product_id=$1", [id]);
  }
  const member = (person, store, permissions = ["vendor.catalog.read", "vendor.order.read"]) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const seller = member(a, "shop-a");
  const own = rows.filter(([, store]) => store === "shop-a").map(([key]) => number[key]);
  const read = async (numbers, filter = everything, who = seller) => {
    const answer = await readProductChoice(who, numbers, filter, now);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value;
  };
  const stored = () => admin(`SELECT (SELECT jsonb_agg(p ORDER BY p.id) FROM souqak.products p) AS products,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h) AS history`);
  const before = await stored();

  await t.test("shown is exactly what the list has, for every search, status and period", async () => {
    let some = 0;
    for (const search of ["", "oak", "بَلُّوط", "50%_", "nothing"]) for (const status of ["", "published", "waiting", "draft", "archived"])
      for (const period of ["all", "7d", "30d", "90d"]) {
        const filter = { search, status, period };
        const list = await findProducts(seller, { ...filter, size: "100" }, now);
        const { items } = await read(own, filter);
        assert.deepEqual(items.map(item => item.number), own, "a hidden product stays chosen");
        const shown = items.filter(item => item.shown).map(item => item.number);
        assert.deepEqual(shown, list.value.items.map(item => item.number).sort((x, y) => x - y), JSON.stringify(filter));
        some += shown.length;
      }
    assert.ok(some > 50, "the comparison had products to compare");
  });

  await t.test("a product of another store and an unknown number are left out alike", async () => {
    const { items } = await read([number.foreign, number["old-oak"], 999999]);
    assert.deepEqual(items, [{ number: number["old-oak"], shown: true }]);
    assert.deepEqual((await read([number.foreign])).items, (await read([999999])).items);
    assert.deepEqual((await read([number.foreign, number["old-oak"]], everything, member(b, "shop-b"))).items, [{ number: number.foreign, shown: true }]);
    assert.deepEqual((await read([])).items, []);
  });

  await t.test("only the first hundred numbers are looked at", async () => {
    const fill = Array.from({ length: 99 }, (_, n) => 900001 + n);
    assert.equal((await read([...fill, own[0]])).items.length, 1);
    assert.equal((await read([...fill, 900100, own[0]])).items.length, 0);
  });

  await t.test("the holder is another one for another person, store or right, and after a right came back", async () => {
    const { holder } = await read([]);
    assert.match(holder, /^[0-9a-f]{16}$/);
    assert.equal((await read(own)).holder, holder);
    assert.notEqual((await read([], everything, member(b, "shop-b"))).holder, holder);
    assert.notEqual((await read([], everything, member(a, "shop-a", ["vendor.catalog.read", "vendor.order.read", "vendor.catalog.write"]))).holder, holder);
    assert.equal((await read([], everything, member(a, "shop-a", ["vendor.order.read", "vendor.catalog.read"]))).holder, holder);
    // A change of the team record gives the membership the rights that stand in the record, so both are written, as the team does.
    const version = to => admin("UPDATE team_private.state SET payload = jsonb_set(payload, '{members,0,1}', $1::jsonb) WHERE merchant_id='shop-a'",
      [JSON.stringify({ membershipVersion: to, permissions: ["vendor.catalog.read", "vendor.order.read"] })]);
    await version("shop-a-v2");
    assert.notEqual((await read([])).holder, holder);
    // Somebody else in the same store with the same rights.
    await admin("INSERT INTO souqak.memberships VALUES ($1,'shop-a',true,'{vendor.catalog.read,vendor.order.read}')", [b.id]);
    assert.notEqual((await read([], everything, member(b, "shop-a"))).holder, (await read([])).holder);
    await admin("DELETE FROM souqak.memberships WHERE user_id=$1 AND merchant_id='shop-a'", [b.id]);
    await version("shop-a-v1");
  });

  await t.test("each missing right refuses, in the server and in the database", async () => {
    const denied = { ok: false, code: "denied" };
    for (const right of ["vendor.catalog.read", "vendor.order.read"]) {
      assert.deepEqual(await readProductChoice(member(a, "shop-a", [right]), own, everything, now), denied);
      // The page had checked both, and one was withdrawn since.
      await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, [right]]);
      assert.deepEqual(await readProductChoice(seller, own, everything, now), denied);
    }
    await admin("UPDATE souqak.memberships SET permissions='{vendor.catalog.read,vendor.order.read}' WHERE user_id=$1", [a.id]);
    assert.deepEqual(await readProductChoice(member(a, "shop-b"), own, everything, now), denied);
  });

  await t.test("nothing was changed", async () => assert.deepEqual(await stored(), before));
});
