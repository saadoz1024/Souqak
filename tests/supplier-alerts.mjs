// Embedded PostgreSQL. Run with: node --test tests/supplier-alerts.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { countNotices, listNotices } from "../lib/server/notifications.ts";
import { findAlert, isSupplier, subjectOf } from "../lib/server/supplier-alerts.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const reader = "alerts-reader", colleague = "alerts-colleague";
const store = "sup-one", otherStore = "sup-empty", vendorStore = "trader-1";
const orderRead = "supplier.order.read", quoteRead = "supplier.quote.read", catalogRead = "supplier.catalog.read";
const vendorRead = "vendor.catalog.read";
const supplierRights = [orderRead, quoteRead, catalogRead];
const midnight = "2026-03-02T00:00:00.000+03:00";
const justBefore = "2026-03-01T23:59:59.999+03:00";
const justAfter = "2026-03-02T00:00:00.001+03:00";

async function good(result) {
  const answer = await result;
  assert.equal(answer.ok, true, JSON.stringify(answer));
  return answer.value;
}

test("supplier alerts", async t => {
  const { admin, db } = await embeddedApp(t);
  const { quote, readQuote } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });

  // Accepting a quote already tells the supplier. Our people come after it, so every alert they have is made below.
  const { orderId } = await readQuote(await quote("accepted"));
  assert.ok(orderId);
  const quoteId = await quote("requested");

  await admin("INSERT INTO souqak.identities (user_id) VALUES ($1), ($2)", [reader, colleague]);
  for (const [person, business, permissions] of [
    [reader, store, supplierRights], [reader, otherStore, supplierRights],
    [reader, vendorStore, [vendorRead]], [colleague, store, supplierRights],
  ]) await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person, business, permissions]);

  const member = (personId, businessId, permissions) => ({
    accountId: personId, merchantId: businessId,
    memberships: [{ userId: personId, merchantId: businessId, active: true, permissions }],
    query: (sql, values) => db.query({ personId, businessId }, sql, values),
  });
  const actor = member(reader, store, supplierRights);
  const order = { kind: "supplier.order.new", subject: orderId, permission: orderRead, vals: { number: orderId } };
  const requested = { kind: "supplier.quote.requested", subject: quoteId, permission: quoteRead, vals: {} };
  const stock = { kind: "supplier.stock.low", subject: "oak-chair", permission: catalogRead, vals: { count: "2" } };

  const tell = async ({ kind, subject, permission, vals, person = reader, business = store }) =>
    (await admin("SELECT souqak.notify($1,$2,person => $3,business => $4,permission => $5,vals => $6::jsonb) AS told",
      [kind, subject, person, business, permission, JSON.stringify(vals)]))[0].told;
  async function seed(notice, at, readAt = null) {
    assert.equal(await tell(notice), 1);
    const [{ id }] = await admin(`UPDATE souqak.notifications SET at = $5::timestamptz, read_at = $6::timestamptz
      WHERE person_id = $1 AND merchant_id = $2 AND kind = $3 AND subject_id = $4 RETURNING id`,
    [notice.person ?? reader, notice.business ?? store, notice.kind, notice.subject, at, readAt]);
    return id;
  }

  const goneOrder = await seed({ ...order, subject: "so-2026-99999", vals: { number: "so-2026-99999" } }, "2026-03-01T23:50:00+03:00");
  const read = await seed({ ...stock, subject: "older-product" }, justBefore, "2026-03-02T00:05:00+03:00");
  const atMidnight = await seed(order, midnight);
  const quoteAlert = await seed(requested, "2026-03-02T00:01:00+03:00");
  const latest = await seed(stock, "2026-03-02T00:02:00+03:00");
  const all = [latest, quoteAlert, atMidnight, read, goneOrder];
  const ownUnread = [latest, quoteAlert, atMidnight, goneOrder];

  const colleagueAlert = await seed({ ...stock, person: colleague }, "2026-03-02T00:03:00+03:00");
  const otherAlert = await seed({ ...stock, business: otherStore, subject: "other-product" }, "2026-03-02T00:04:00+03:00");
  const vendorAlert = await seed({ ...stock, kind: "vendor.stock.low", permission: vendorRead, business: vendorStore, subject: "vendor-product" },
    "2026-03-02T00:05:00+03:00");

  async function check(input, ids, unread = 4, next = null) {
    const result = await good(listNotices(actor, input));
    assert.deepEqual(result.items.map(item => item.id), ids);
    assert.equal(result.unread, unread);
    assert.equal(result.next, next);
    return result;
  }
  const marks = () => admin("SELECT id, read_at::text FROM souqak.notifications ORDER BY id");

  await t.test("all, read and unread keep the count of the whole bell", async () => {
    const { items } = await check({}, all);
    assert.deepEqual(items.map(item => item.read), [false, false, false, true, false]);
    await check({ state: "read" }, [read]);
    await check({ state: "unread" }, ownUnread);
    assert.equal((await good(countNotices(actor))).unread, 4);
  });

  await t.test("a period holds its first moment, can be empty, and combines with state and paging", async () => {
    await check({ since: justBefore }, [latest, quoteAlert, atMidnight, read]);
    await check({ since: midnight }, [latest, quoteAlert, atMidnight]);
    await check({ since: justAfter }, [latest, quoteAlert]);
    await check({ since: "2026-03-03T00:00:00+03:00" }, []);
    await check({ since: justBefore, state: "read" }, [read]);
    await check({ since: midnight, state: "read" }, []);
    const input = { since: midnight, state: "unread", size: "2" };
    const first = await check(input, [latest, quoteAlert], 4, quoteAlert);
    await check({ ...input, before: first.next }, [atMidnight]);
  });

  await t.test("opening finds the alert and where it leads, and marks nothing", async () => {
    const before = await marks();
    for (const [id, subject] of [
      [atMidnight, { type: "order", id: orderId }], [quoteAlert, { type: "quote", id: quoteId }],
      // A product has no page of the supplier yet, and that order does not exist.
      [latest, null], [goneOrder, null],
    ]) {
      assert.equal((await findAlert(actor, id)).id, id);
      assert.deepEqual(await subjectOf(actor, id), subject);
    }
    assert.deepEqual(await marks(), before);
    assert.equal((await good(countNotices(actor))).unread, 4);
  });

  await t.test("a check that cannot answer is not told as a record that is gone", async t => {
    t.mock.method(console, "error", () => {});
    const broken = { ...actor, query: (sql, values) => sql.includes("read_fulfilment") ? Promise.reject(Error("no connection")) : actor.query(sql, values) };
    assert.equal(await subjectOf(broken, atMidnight), "failed");
    assert.equal(await findAlert({ ...actor, query: () => Promise.reject(Error("no connection")) }, atMidnight), "failed");
  });

  await t.test("a colleague's, another store's and a vendor store's alert stay out", async () => {
    for (const [id, owner] of [[colleagueAlert, member(colleague, store, supplierRights)],
      [otherAlert, member(reader, otherStore, supplierRights)], [vendorAlert, member(reader, vendorStore, [vendorRead])]]) {
      assert.deepEqual((await good(listNotices(owner))).items.map(item => item.id), [id]);
      assert.equal(await findAlert(actor, id), null);
      assert.equal(await subjectOf(actor, id), null);
    }
    await check({}, all);
  });

  await t.test("a store without a supplier's right, or a closed one, is no supplier's store", () => {
    const shop = (permissions, active = true) => ({ id: "x", name: { ar: "", en: "" }, active, permissions });
    assert.deepEqual([shop([catalogRead]), shop([catalogRead], false), shop([vendorRead]), shop(["business.message.read"]), shop([])].map(isSupplier),
      [true, false, false, false, false]);
  });

  await t.test("a person with only an unrelated supplier's right has no order alert, even a stored one", async () => {
    const person = "alerts-unrelated", held = ["supplier.stock.write"];
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [person]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [person, store, held]);
    assert.equal(await tell({ ...order, person }), 0);
    const [{ id }] = await admin(`INSERT INTO souqak.notifications (person_id, merchant_id, permission, kind, subject_id, vals, step, caused_by, at)
      SELECT $2, merchant_id, permission, kind, subject_id, vals, step, caused_by, at FROM souqak.notifications WHERE id = $1 RETURNING id`, [atMidnight, person]);
    const unrelated = member(person, store, held);
    assert.equal(isSupplier({ id: store, name: { ar: "", en: "" }, active: true, permissions: held }), true);
    assert.deepEqual(await good(listNotices(unrelated)), { items: [], next: null, unread: 0 });
    assert.equal((await good(countNotices(unrelated))).unread, 0);
    assert.equal(await findAlert(unrelated, id), null);
    assert.equal(await subjectOf(unrelated, id), null);
  });

  await t.test("without the right to orders, their alerts are gone and none are added", async () => {
    await admin("UPDATE souqak.memberships SET permissions = array_remove(permissions, $3::text) WHERE user_id = $1 AND merchant_id = $2", [reader, store, orderRead]);
    // The same member as before: the database looks at the rights of now.
    await check({}, [latest, quoteAlert, read], 2);
    assert.equal((await good(countNotices(actor))).unread, 2);
    assert.equal(await subjectOf(actor, atMidnight), null);
    assert.equal(await findAlert(actor, atMidnight), null);
    assert.equal(await tell({ ...order, subject: "after-withdrawal" }), 0);
  });
});
