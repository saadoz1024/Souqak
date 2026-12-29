// Run with: node --test tests/ven-013-products.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { findProducts, listProducts } from "../lib/server/products.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

// In Riyadh it is already March 3, although it is still March 2 in UTC.
const now = Date.parse("2026-03-02T21:30:00Z");
const first = day => day + "T00:00:00+03:00";
const last = day => day + "T23:59:59.999999+03:00";

// Oldest first, as their numbers are. `made` null: stored before product_history was kept.
const rows = [
  // key, store, status, created, Arabic name, English name
  ["oldOak", "shop-a", "published", null, "كرسي بلوط", "Oak Chair"],
  ["oldOakDraft", "shop-a", "draft", null, "طاولة بلوط", "Oak Table"],
  ["oldLamp", "shop-a", "waiting", null, "مصباح", "Lamp"],
  ["oldArchived", "shop-a", "archived", null, "رف بلوط", "Oak Shelf"],
  ["before90", "shop-a", "published", last("2025-12-03"), "سرير بلوط", "Oak Bed"],
  ["first90", "shop-a", "draft", first("2025-12-04"), "خزانة بلوط", "Oak Closet"],
  ["before30", "shop-a", "published", last("2026-02-01"), "سجادة", "Rug"],
  ["first30", "shop-a", "published", first("2026-02-02"), "مكتب بلوط", "Oak Desk"],
  ["before7", "shop-a", "waiting", last("2026-02-24"), "ستارة", "Curtain"],
  ["first7", "shop-a", "published", first("2026-02-25"), "صندوق بلوط", "Oak Box"],
  ["today", "shop-a", "draft", first("2026-03-03"), "وسادة", "Pillow 50%_"],
  ["archived", "shop-a", "archived", first("2026-03-01"), "باب بلوط", "Oak Door"],
  ["foreignOld", "shop-b", "published", null, "كوب بلوط", "Oak Cup"],
  ["foreignNew", "shop-b", "published", first("2026-03-02"), "صحن بلوط", "Oak Plate"],
];
const counts = (published = 0, waiting = 0, draft = 0, archived = 0) =>
  ({ all: published + waiting + draft, published, waiting, draft, archived });

test("VEN-013 finds stored vendor products by name, status and creation period", async t => {
  const app = await embeddedApp(t);
  const { admin, db, a, b } = app;
  // The vendor home needs both rights.
  await admin("UPDATE souqak.memberships SET permissions = permissions || '{vendor.order.read}'");
  await admin("DELETE FROM inventory.stock");
  await admin("DELETE FROM souqak.products");
  for (const [key, store, status, made, nameAr, nameEn] of rows) {
    const id = "ven-013-" + key.toLowerCase();
    await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
        description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
      VALUES ($1,$2,$1,$3,$4,$5,'وصف','Test item','cat','brand',101,110,4,'store',7)`,
    [id, store, status === "published", nameAr, nameEn]);
    if (status === "waiting") await admin("UPDATE souqak.products SET waiting=true, sent_at=now() WHERE id=$1", [id]);
    if (status === "archived") await admin("UPDATE souqak.products SET archived_at=now() WHERE id=$1", [id]);
    if (made) await admin("UPDATE souqak.product_history SET at=$2 WHERE product_id=$1 AND action='create'", [id, made]);
    else await admin("DELETE FROM souqak.product_history WHERE product_id=$1", [id]);
  }
  // A later edit is recent, but it says nothing about when the product was made.
  await admin("UPDATE souqak.products SET price_halalas=102, original_halalas=111 WHERE id='ven-013-oldoak'");
  await admin("UPDATE souqak.products SET price_halalas=102, original_halalas=111 WHERE id='ven-013-before90'");
  assert.deepEqual((await admin("SELECT action FROM souqak.product_history WHERE product_id='ven-013-oldoak'"))
    .map(({ action }) => action), ["edit"]);

  const member = (person, store, permissions = ["vendor.catalog.read", "vendor.order.read"]) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const seller = member(a, "shop-a");
  const otherSeller = member(b, "shop-b");
  const find = async (input, who = seller) => {
    const answer = await findProducts(who, { size: "100", ...input }, now);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value;
  };
  const keys = list => list.items.map(item => rows.find(([key]) => item.id === "ven-013-" + key.toLowerCase())[0]);
  async function check(input, expected, expectedCounts, undated, who) {
    const list = await find(input, who);
    assert.deepEqual([keys(list), list.total, list.counts, list.undated],
      [expected, expected.length, expectedCounts, undated], JSON.stringify(input));
  }
  const snapshot = () => admin(`SELECT (SELECT jsonb_agg(p ORDER BY p.id) FROM souqak.products p) AS products,
    (SELECT jsonb_agg(h ORDER BY h.id) FROM souqak.product_history h) AS history`);
  const before = await snapshot();

  const week = ["today", "first7"];
  const month = [...week, "before7", "first30"];
  const quarter = [...month, "before30", "first90"];
  const everything = [...quarter, "before90", "oldLamp", "oldOakDraft", "oldOak"];

  await t.test("without a period the list is all time, undated products included", async () => {
    for (const input of [{}, { period: "all" }]) await check(input, everything, counts(5, 2, 3, 2), 3);
  });

  await t.test("a period starts at midnight in Riyadh, counts today and holds dated products only", async () => {
    await check({ period: "7d" }, week, counts(1, 0, 1, 1), 3);
    await check({ period: "30d" }, month, counts(2, 1, 1, 1), 3);
    await check({ period: "90d" }, quarter, counts(3, 1, 2, 1), 3);
  });

  await t.test("search and status narrow the rows and the undated number, and the counts ignore the status", async () => {
    await check({ period: "7d", search: "oak" }, ["first7"], counts(1, 0, 0, 1), 2);
    await check({ period: "30d", search: "بَلُّوط" }, ["first7", "first30"], counts(2, 0, 0, 1), 2);
    await check({ period: "90d", search: "oak", status: "draft" }, ["first90"], counts(2, 0, 1, 1), 1);
    await check({ period: "30d", status: "waiting" }, ["before7"], counts(2, 1, 1, 1), 1);
    await check({ period: "7d", status: "archived" }, ["archived"], counts(1, 0, 1, 1), 1);
    await check({ status: "archived" }, ["archived", "oldArchived"], counts(5, 2, 3, 2), 1);
    await check({ period: "7d", search: "50%_" }, ["today"], counts(0, 0, 1), 0);
  });

  await t.test("an empty period still tells how many undated products match", async () => {
    await check({ period: "7d", status: "waiting" }, [], counts(1, 0, 1, 1), 1);
    await check({ period: "7d", search: "chair" }, [], counts(), 1);
    await check({ period: "all", search: "chair" }, ["oldOak"], counts(1), 1);
    await check({ period: "7d", search: "rug" }, [], counts(), 0);
    await check({ period: "7d", search: "nothing" }, [], counts(), 0);
  });

  await t.test("dated and undated products together are all time", async () => {
    // 90 days that start on December 1 hold every dated product here, because a period has no last day.
    const always = Date.parse(first("2025-12-01")) + 89 * 86_400_000;
    for (const search of ["", "oak", "lamp", "nothing"]) for (const status of ["", "published", "waiting", "draft", "archived"]) {
      const all = await find({ search, status });
      const dated = await findProducts(seller, { search, status, period: "90d", size: "100" }, always);
      assert.equal(dated.value.total + dated.value.undated, all.total, `${search} ${status}`);
      assert.equal(dated.value.undated, all.undated, "the period does not change the undated number");
      if (status) assert.equal(all.total, all.counts[status]);
      else assert.equal(all.total, all.counts.all);
    }
  });

  await t.test("all time is the list the store already has", async () => {
    for (const input of [{}, { search: "oak" }, { status: "draft" }, { status: "archived" }, { search: "oak", status: "published" }]) {
      const old = (await listProducts(seller, { size: "100", ...input })).value;
      const list = await find(input);
      assert.deepEqual(list.items, old.items.map(({ stock: _, ...item }) => item));
      assert.equal(list.total, old.total);
      if (!input.search) assert.deepEqual(list.counts, (({ outOfStock: _, ...rest }) => rest)(old.counts));
    }
  });

  await t.test("pages keep the total, the counts and the undated number, also past the end", async () => {
    for (const [page, expected] of [["1", month.slice(0, 3)], ["2", month.slice(3)], ["3", []]]) {
      const list = await find({ period: "30d", size: "3", page });
      assert.deepEqual([keys(list), list.total, list.counts, list.undated, list.page, list.size],
        [expected, 4, counts(2, 1, 1, 1), 3, Number(page), 3]);
    }
  });

  await t.test("asked directly, the database limits a page and knows no other status", async () => {
    const ask = async values => (await seller.query("SELECT souqak.find_products($1,$2,$3::date,$4::integer,$5::integer) AS answer", values)).rows[0].answer;
    const unlimited = await ask([null, null, null, null, null]);
    assert.deepEqual([unlimited.items.length, unlimited.total], [everything.length, everything.length]);
    assert.equal((await ask([null, null, null, 1, 100_000])).items.length, everything.length);
    const unknown = await ask([null, "live", "2026-02-25", 1, 10]);
    assert.deepEqual([unknown.items, unknown.total, unknown.undated, unknown.counts], [[], 0, 0, counts(1, 0, 1, 1)]);
  });

  await t.test("another store's products are in no row and in no number", async () => {
    await check({ period: "7d" }, ["foreignNew"], counts(1), 1, otherSeller);
    await check({}, ["foreignNew", "foreignOld"], counts(2), 1, otherSeller);
    await check({ search: "cup" }, [], counts(), 0);
  });

  await t.test("input that is not understood is refused by field, before the database", async () => {
    const closed = { ...seller, query: () => assert.fail("invalid input was sent to the database") };
    for (const [input, errors] of [
      [{ period: "14d" }, { period: "invalid" }], [{ period: "toString" }, { period: "invalid" }],
      [{ period: ["7d", "30d"] }, { period: "invalid" }], [{ status: "live" }, { status: "invalid" }],
      [{ search: "a".repeat(201) }, { search: "too_long" }], [{ search: "a\0" }, { search: "invalid" }],
      [{ page: "0" }, { page: "invalid" }], [{ category: "cat" }, { category: "not_supported" }],
      [{ stock: "in", period: "x" }, { stock: "not_supported", period: "invalid" }],
    ]) assert.deepEqual(await findProducts(closed, input, now), { ok: false, code: "invalid", errors });
  });

  await t.test("the right is needed in the service and again in the database", async () => {
    const without = { ...member(a, "shop-a", ["vendor.order.read"]), query: () => assert.fail("asked the database") };
    assert.deepEqual(await findProducts(without, {}, now), { ok: false, code: "denied" });
    assert.deepEqual(await findProducts(member(a, "shop-b"), {}, now), { ok: false, code: "denied" });
    // Only the app's login may call it, and calling it opens neither table.
    const grants = await admin(`SELECT r.rolname FROM pg_proc p, aclexplode(p.proacl) x LEFT JOIN pg_roles r ON r.oid = x.grantee
      WHERE p.oid = 'souqak.find_products(text,text,date,integer,integer)'::regprocedure AND x.grantee <> p.proowner`);
    assert.deepEqual(grants, [{ rolname: "sq_app" }]);
    await assert.rejects(seller.query("SELECT * FROM souqak.product_history", []), /permission denied/);
    assert.deepEqual(await snapshot(), before, "nothing above changed a product or its history");

    // An id that was used before: the product that is there now was created by the newest line, and is one row.
    await admin(`INSERT INTO souqak.product_history (product_id, merchant_id, actor, action, revision, at)
      VALUES ('ven-013-before90','shop-a','test','create',1,$1)`, [first("2026-03-01")]);
    await check({ period: "7d" }, [...week, "before90"], counts(2, 0, 1, 1), 3);

    // Each right is withdrawn after the page had read the person's rights: `seller` still has them.
    for (const right of ["vendor.order.read", "vendor.catalog.read"]) {
      assert.equal((await findProducts(seller, {}, now)).ok, true);
      await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, $2) WHERE user_id=$1", [a.id, right]);
      assert.deepEqual(await findProducts(seller, {}, now), { ok: false, code: "denied" }, right);
      await admin("UPDATE souqak.memberships SET permissions = array_append(permissions, $2) WHERE user_id=$1", [a.id, right]);
    }
  });
});
