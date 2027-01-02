import assert from "node:assert/strict";
import { test } from "node:test";
import { createVendorProductExport } from "../lib/server/vendor-product-export.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const origin = "http://127.0.0.1:4000";
const rights = ["vendor.order.read", "vendor.catalog.read", "vendor.catalog.export"];
const filters = { search: "Export Oak", status: "published", period: "7d" };
const filtered = { mode: "filtered", filters };
const heading = "\uFEFFnumber,name_ar,name_en,price,currency,status\r\n";

test("VEN-070 exports only authorized product rows and fields", async t => {
  const { a, b, admin, db } = await embeddedApp(t);
  const seller = (account = a, store = "shop-a", permissions = rights) => ({
    accountId: account.id, merchantId: store,
    memberships: [{ userId: account.id, merchantId: store, active: true, permissions }],
    query: (sql, params) => db.query({ personId: account.id, businessId: store }, sql, params),
  });
  const grant = (account, store, permissions) => admin(
    "UPDATE souqak.memberships SET permissions=$3 WHERE user_id=$1 AND merchant_id=$2", [account.id, store, permissions]);
  await grant(a, "shop-a", rights.slice(0, 2));
  await grant(b, "shop-b", rights);
  const products = await admin(`INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
      description_ar, description_en, category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas)
    SELECT 'export-' || n, CASE WHEN n = 16 THEN 'shop-b' ELSE 'shop-a' END, 'export-' || n,
      n <> 15, 'بلوط', CASE WHEN n = 1 THEN '=1+1 Export Oak, "cup"' ELSE 'Export Oak ' || n END,
      'Hidden AR description', 'Hidden EN description', 'hidden-category', 'hidden-brand', 105, 900, 4, 'store', 3
    FROM generate_series(1,16) n ORDER BY n RETURNING id, number::int`);
  const number = n => products.find(product => product.id === "export-" + n).number;
  await admin("UPDATE souqak.products SET archived_at=now(),published=false WHERE id='export-14'");
  await admin("UPDATE souqak.product_history SET at='2026-12-25 23:59:59+03' WHERE product_id='export-13' AND action='create'");
  await admin("UPDATE souqak.product_history SET at='2026-12-26 00:00:00+03' WHERE product_id LIKE 'export-%' AND product_id <> 'export-13' AND action='create'");

  const run = (body, { actor = seller(), store = "shop-a", headers = {}, method = "POST", suffix = "" } = {}) => {
    const handle = createVendorProductExport(async () => actor, origin, () => Date.parse("2027-01-01T12:00:00Z"));
    return handle(new Request(origin + "/api/vendor/catalog-export/" + store + suffix, {
      method, headers: { host: new URL(origin).host, origin, "content-type": "application/json", ...headers },
      ...(method === "POST" && { body: JSON.stringify(body) }),
    }), store);
  };
  const selected = (...numbers) => ({ mode: "selected", numbers });
  const snapshot = () => admin(`SELECT (SELECT jsonb_agg(p ORDER BY id) FROM souqak.products p) products,
    (SELECT jsonb_agg(h ORDER BY id) FROM souqak.product_history h) history`);
  const before = await snapshot();

  await t.test("denies by default and rechecks the current membership and active vendor store in the database", async () => {
    assert.equal((await run(filtered, { actor: null })).status, 401);
    for (const omitted of rights) {
      const remaining = rights.filter(right => right !== omitted);
      assert.equal((await run(filtered, { actor: { ...seller(a, "shop-a", remaining), query: () => assert.fail("queried") } })).status, 403);
      await grant(a, "shop-a", remaining);
      assert.equal((await run(filtered)).status, 403, "stale app permissions");
    }
    await grant(a, "shop-a", rights);
    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.equal((await run(filtered)).status, 403);
    await admin("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
    assert.equal((await run(filtered, { store: "shop-b" })).status, 403);
    assert.equal((await run(filtered, { store: "shop-b", actor: seller(a, "shop-b") })).status, 403);
  });

  await t.test("applies search, status and Riyadh dates across all pages with an exact CSV allowlist", async () => {
    const response = await run(filtered);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="products.csv"');
    assert.equal(response.headers.get("cache-control"), "no-store");
    const expected = Array.from({ length: 12 }, (_, i) => {
      const n = 12 - i;
      const name = n === 1 ? `"'=1+1 Export Oak, ""cup"""` : `"Export Oak ${n}"`;
      return `${number(n)},"بلوط",${name},1.05,SAR,published\r\n`;
    }).join("");
    assert.equal(Buffer.from(await response.arrayBuffer()).toString("utf8"), heading + expected);
    const { rows } = await seller().query("SELECT souqak.export_vendor_products(NULL,$1,$2,$3) AS answer",
      [filters.search, filters.status, "2026-12-26"]);
    assert.equal(rows[0].answer.items.length, 12);
    assert.deepEqual(Object.keys(rows[0].answer.items[0]).sort(), ["currency", "nameAr", "nameEn", "number", "priceMinor", "status"]);
  });

  await t.test("an explicit selection includes picked rows and rejects a foreign or missing product with no partial file", async () => {
    const response = await run(selected(number(15), number(1)));
    const csv = await response.text();
    assert.match(csv, new RegExp(`^${heading.slice(1)}${number(15)},"بلوط","Export Oak 15",1.05,SAR,draft`));
    assert.equal(csv.trim().split("\r\n").length, 3);
    for (const unknown of [number(16), 99999999]) {
      const denied = await run(selected(number(1), unknown));
      assert.equal(denied.status, 404);
      assert.deepEqual(await denied.json(), { error: "missing" });
    }
  });

  await t.test("requires an explicit mode, validates input and refuses requests from other origins", async () => {
    for (const input of [{}, selected(), selected(1, 1), selected("1"), selected(...Array.from({ length: 101 }, (_, i) => i + 1)),
      { ...filtered, numbers: [1] }, { mode: "filtered", filters: { page: 1 } },
      { mode: "filtered", filters: { period: "year" } }, { mode: "filtered", filters: { search: ["a", "b"] } }]) {
      assert.equal((await run(input)).status, 400, JSON.stringify(input));
    }
    assert.equal((await run(filtered, { suffix: "?page=2" })).status, 400);
    assert.equal((await run(filtered, { headers: { origin: "http://127.0.0.1:4001" } })).status, 403);
    assert.equal((await run(filtered, { method: "GET" })).status, 405);
  });
  assert.deepEqual(await snapshot(), before);
});
