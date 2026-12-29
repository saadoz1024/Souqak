// Orders per Riyadh day for the vendor overview: db/migrations/2026-12-29-store-orders-by-day.sql.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countOrdersByDay } from "../lib/server/store-order-days.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { addVendorOverview } from "./fixtures/vendor-overview.mjs";

const signature = "souqak.store_orders_by_day(date,date)";
const chart = "SELECT souqak.store_orders_by_day($1::date,$2::date) AS answer";
const fromDay = "2026-12-01";
const toDay = "2026-12-03";

function series(firstDay, counts) {
  const first = Date.parse(firstDay + "T00:00:00Z");
  return {
    outcome: "ok",
    days: Array.from(counts, (orders, index) => ({
      day: new Date(first + index * 86_400_000).toISOString().slice(0, 10),
      orders,
    })),
  };
}

test("stored vendor order days", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  const shopA = { personId: a.id, businessId: "shop-a" };
  const shopB = { personId: b.id, businessId: "shop-b" };

  async function read(scope = shopA, from = fromDay, to = toDay, options = { readOnly: true }) {
    const { rows } = await db.query(scope, chart, [from, to], options);
    return rows[0].answer;
  }

  await admin(`UPDATE souqak.memberships
    SET permissions = array_append(permissions, 'vendor.order.read')
    WHERE (user_id, merchant_id) IN (($1, 'shop-a'), ($2, 'shop-b'))`, [a.id, b.id]);

  // Straight into the tables, so that the moments of placing and paying are exact.
  await admin(`
    WITH fixture(id, store, part_status, placed_at) AS (
      VALUES
        ('ord-261130-00000001', 'shop-a', 'new',       TIMESTAMPTZ '2026-11-30 20:59:59+00'),
        ('ord-261201-00000002', 'shop-a', 'new',       TIMESTAMPTZ '2026-12-01 20:59:00+00'),
        ('ord-261202-00000003', 'shop-a', 'cancelled', TIMESTAMPTZ '2026-12-01 21:01:00+00'),
        ('ord-261202-00000004', 'shop-a', 'unpaid',    TIMESTAMPTZ '2026-12-02 12:00:00+00'),
        ('ord-261203-00000005', 'shop-b', 'new',       TIMESTAMPTZ '2026-12-03 12:00:00+00'),
        ('ord-261204-00000006', 'shop-a', 'new',       TIMESTAMPTZ '2026-12-03 21:00:00+00')
    ), orders AS (
      INSERT INTO souqak.shopper_orders
        (id, account_id, request_key, request_digest, basket_revision, status,
         held_until, delivery, ship_to, bill_to, items_minor, savings_minor,
         discount_minor, shipping_minor, tax_minor, total_minor, placed_at, paid_at)
      SELECT id, $1, gen_random_uuid(), 'synthetic-order-days', 1,
             CASE WHEN part_status = 'unpaid' THEN 'awaiting_payment' ELSE 'paid' END,
             placed_at + interval '15 minutes', 'standard', '{}', '{}',
             100, 0, 0, 0, 0, 100, placed_at,
             CASE WHEN part_status <> 'unpaid' THEN placed_at + interval '2 minutes' END
      FROM fixture
      RETURNING id, placed_at
    )
    INSERT INTO souqak.shopper_order_stores
      (order_id, merchant_id, store_name_ar, store_name_en, status,
       items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor,
       expected_on, placed_at)
    SELECT o.id, f.store, f.store, f.store, f.part_status,
           100, 0, 0, 0, 0, 100, DATE '2026-12-15', o.placed_at
    FROM orders o JOIN fixture f USING (id)`, [a.id]);

  await t.test("Riyadh placement dates, inclusive bounds, and store isolation", async () => {
    // Both boundary orders share a UTC date. The first is paid after Riyadh midnight.
    // Dec 2 includes the cancelled part. Dec 3 only has an order at the other store.
    assert.deepEqual(await read(), series(fromDay, [1, 1, 0]));
    assert.deepEqual(await read(shopB), series(fromDay, [0, 0, 1]));
    assert.deepEqual(await read(shopA, fromDay, fromDay), series(fromDay, [1]));
    assert.deepEqual(await read(shopA, "2026-12-02", "2026-12-02"), series("2026-12-02", [1]));
    assert.deepEqual(await read(shopA, "2026-12-10", "2026-12-12"), series("2026-12-10", [0, 0, 0]));
  });

  await t.test("missing, endless or reversed bounds fail and the 92-day limit is inclusive", async () => {
    for (const [from, to] of [
      [null, toDay],
      [fromDay, null],
      [null, null],
      ["-infinity", toDay],
      [fromDay, "infinity"],
      [toDay, fromDay],
      ["2026-01-01", "2026-04-03"],
      ["infinity", "infinity"],
      ["-infinity", "infinity"],
      ["1999-12-31", "2000-01-01"],
      ["2099-12-31", "2100-01-01"],
      // The largest day there is, and one that is a date but too late for a time.
      ["5874897-12-31", "5874897-12-31"],
      ["300000-01-01", "300000-01-01"],
    ]) {
      assert.deepEqual(await read(shopA, from, to), { outcome: "invalid" }, `${from} to ${to}`);
    }
    assert.deepEqual(await read(shopA, "2026-01-01", "2026-04-02"), series("2026-01-01", Array(92).fill(0)));
    for (const day of ["2000-01-01", "2099-12-31"]) assert.deepEqual(await read(shopA, day, day), series(day, [0]));
  });

  await t.test("both rights are required on the active membership for the selected store", async () => {
    assert.deepEqual(await read({ personId: a.id, businessId: "shop-b" }), { outcome: "denied" });

    for (const right of ["vendor.order.read", "vendor.catalog.read"]) {
      await admin(`UPDATE souqak.memberships SET permissions = array_remove(permissions, $2)
        WHERE user_id = $1 AND merchant_id = 'shop-a'`, [a.id, right]);
      try {
        assert.deepEqual(await read(), { outcome: "denied" }, "without " + right);
      } finally {
        await admin(`UPDATE souqak.memberships SET permissions = array_append(permissions, $2)
          WHERE user_id = $1 AND merchant_id = 'shop-a'`, [a.id, right]);
      }
    }

    await admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1 AND merchant_id = 'shop-a'", [a.id]);
    try {
      assert.deepEqual(await read(), { outcome: "denied" });
    } finally {
      await admin("UPDATE souqak.memberships SET active = true WHERE user_id = $1 AND merchant_id = 'shop-a'", [a.id]);
    }

    assert.deepEqual(await read(), series(fromDay, [1, 1, 0]));
  });

  await t.test("a store that is not active is refused, though the membership and both rights still are", async () => {
    await admin("UPDATE souqak.stores SET active = false WHERE id = 'shop-a'");
    try {
      assert.deepEqual(await read(), { outcome: "denied" });
      assert.deepEqual(await read(shopB), series(fromDay, [0, 0, 1]));
    } finally {
      await admin("UPDATE souqak.stores SET active = true WHERE id = 'shop-a'");
    }

    assert.deepEqual(await read(), series(fromDay, [1, 1, 0]));
  });

  await t.test("only sq_app has an execute grant apart from the owner", async () => {
    await admin("CREATE ROLE order_days_guest LOGIN IN ROLE sq_guest");
    assert.deepEqual(await admin(`
      SELECT CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
                  ELSE pg_get_userbyid(acl.grantee) END AS grantee
      FROM pg_proc p
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
      WHERE p.oid = $1::regprocedure AND acl.privilege_type = 'EXECUTE'
        AND acl.grantee <> p.proowner
      ORDER BY 1`, [signature]), [{ grantee: "sq_app" }]);
    await assert.rejects(admin(chart, [fromDay, toDay], "order_days_guest"), { code: "42501" });
  });

  await t.test("reading leaves order, payment and history rows unchanged", async () => {
    const snapshot = () => admin(`
      SELECT
        (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM souqak.shopper_orders o) AS orders,
        (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.order_id, s.merchant_id)
          FROM souqak.shopper_order_stores s) AS parts,
        (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.order_id)
          FROM souqak.shopper_order_payments p) AS payments,
        (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.id)
          FROM souqak.shopper_order_history h) AS history
    `);
    const before = await snapshot();
    assert.deepEqual(await read(shopA, fromDay, toDay, { readOnly: false }), series(fromDay, [1, 1, 0]));
    assert.deepEqual(await snapshot(), before);
  });
});

test("the last 30 days of orders made through the app", async t => {
  const site = await openTestPeople({ origin: "http://localhost:3000" });
  t.after(() => site.close());
  const { vendor, store, today, expected } = await addVendorOverview(site);
  const permissions = ["vendor.order.read", "vendor.catalog.read"];
  const member = {
    accountId: vendor.accountId, merchantId: store,
    memberships: [{ userId: vendor.accountId, merchantId: store, active: true, permissions }],
    query: (sql, values) => site.database.query({ personId: vendor.accountId, businessId: store }, sql, values),
  };
  // 23:59 and then midnight in Riyadh, on the day the orders were made.
  const midnight = Date.parse(today + "T21:00:00Z");
  assert.deepEqual(await countOrdersByDay(member, 30, midnight - 60_000), { ok: true, value: expected.perDay });
  const next = await countOrdersByDay(member, 30, midnight);
  assert.deepEqual(next.value.slice(0, -1), expected.perDay.slice(1));
  assert.equal(next.value.at(-1).orders, 0);

  for (const length of [0, 93, -1, 1.5, NaN, Infinity, "30"])
    assert.equal((await countOrdersByDay(member, length, midnight)).code, "invalid", String(length));
  assert.deepEqual((await countOrdersByDay(member, 1, midnight - 60_000)).value, expected.perDay.slice(-1));
  assert.equal((await countOrdersByDay(member, 92, midnight)).value.length, 92);

  for (const right of permissions) {
    const refused = await countOrdersByDay({ ...member, memberships: [{ ...member.memberships[0], permissions: [right] }] }, 30);
    assert.equal(refused.code, "denied", "only " + right);
  }
});
