// VEN-064 on the real PostgreSQL 17, through a connection of the app: the category, marking the chosen notices as read,
// and what must stay as it was. There is no new database function: this shows that the ones of the bell do what the page needs.
//
//   SOUQAK_PG_BIN=<PostgreSQL 17 bin folder> node --test tests/ven-064-notices-native.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { createDatabase } from "../lib/server/db.ts";
import { listNotices, markNotices } from "../lib/server/notifications.ts";
import { createHomeNoticeMarks, listHomeNotices, noticeTopics } from "../lib/server/vendor-notices.ts";
import { customers, prepare } from "./fixtures/app-database.mjs";
import { openNativePostgres } from "./fixtures/native-postgres.mjs";

const rights = ["vendor.order.read", "vendor.catalog.read"];
const origin = "http://127.0.0.1:3000";

test("VEN-064 filters and marks the notices of one inbox on native PostgreSQL", { timeout: 120_000 }, async t => {
  assert.ok(process.env.SOUQAK_PG_BIN, "Set SOUQAK_PG_BIN to the PostgreSQL 17 bin folder");
  const native = await openNativePostgres(process.env.SOUQAK_PG_BIN);
  let pool;
  t.after(async () => {
    try {
      await pool?.end();
    } finally {
      await native.close();
    }
  });
  assert.match(native.version, /^17\./);
  const { a, b } = customers();
  await prepare(native, a.id, b.id);
  // Both people work in both stores, so that only the inbox itself keeps them apart.
  for (const person of [a, b]) for (const store of ["shop-a", "shop-b"])
    await native.query(`INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)
      ON CONFLICT (user_id, merchant_id) DO UPDATE SET active=true, permissions=excluded.permissions`, [person.id, store, rights]);
  await native.query("DELETE FROM souqak.notifications");

  async function notice(person, store, kind, permission, vals) {
    const subject = randomUUID();
    await native.query("SELECT souqak.notify($1, $2, person => $3, business => $4, permission => $5, vals => $6::jsonb)",
      [kind, subject, person.id, store, permission, JSON.stringify(vals)]);
    return (await native.query("SELECT id FROM souqak.notifications WHERE subject_id=$1", [subject])).rows[0].id;
  }
  const order = (person, store, number) => notice(person, store, "vendor.order.new", rights[0], { number });
  const first = await order(a, "shop-a", "1001");
  const stock = await notice(a, "shop-a", "vendor.stock.low", rights[1], { count: "3" });
  const second = await order(a, "shop-a", "1002");
  const third = await order(a, "shop-a", "1003");
  const otherStore = await order(a, "shop-b", "2001");
  const colleague = await order(b, "shop-a", "1001");

  pool = new pg.Pool({ connectionString: native.url("souqak_app"), max: 2 });
  const db = createDatabase(pool);
  const member = (person, store) => ({
    accountId: person.id, merchantId: store,
    memberships: [{ userId: person.id, merchantId: store, active: true, permissions: rights }],
    query: (sql, values) => db.query({ personId: person.id, businessId: store }, sql, values),
  });
  const own = member(a, "shop-a");
  const ids = async input => {
    const answer = await listHomeNotices(own, input);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.items.map(({ id }) => id);
  };
  const stored = async () => Object.fromEntries((await native.query("SELECT id, read_at::text AS at FROM souqak.notifications")).rows
    .map(({ id, at }) => [id, at]));
  const handle = createHomeNoticeMarks(async (_headers, store) => member(a, store), origin);
  async function mark(chosen, store = "shop-a") {
    const response = await handle(new Request(`${origin}/api/vendor/notices/${store}/read`, { method: "POST",
      headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" }, body: JSON.stringify({ ids: chosen }) }), store);
    return { status: response.status, ...await response.json() };
  }

  await t.test("a category holds its own notices only, alone and together with the state", async () => {
    assert.deepEqual(await ids(), [third, second, stock, first]);
    assert.deepEqual(await ids({ topic: "orders" }), [third, second, first]);
    assert.deepEqual(await ids({ topic: "stock", state: "unread" }), [stock]);
    assert.deepEqual(await ids({ topic: "stock", state: "read" }), []);
    assert.deepEqual(await ids({ topic: "orders", size: "1", before: third }), [second]);
  });

  await t.test("the page names every category that a vendor's notice can have", async () => {
    const { rows } = await native.query("SELECT DISTINCT topic FROM souqak.notification_kinds WHERE area IN ('vendor','account') ORDER BY 1");
    assert.deepEqual(rows.map(({ topic }) => topic), Object.keys(noticeTopics).sort());
  });

  await t.test("marking reaches the chosen notices of this inbox and nothing else", async () => {
    const before = await stored();
    assert.ok(Object.values(before).every(at => at === null));
    // Include a repeated ID and notices from another person and store.
    const chosen = [first, third, first, colleague, otherStore];
    assert.deepEqual(await mark(chosen), { status: 200, result: { marked: 2, unread: 2 } });
    const after = await stored();
    assert.deepEqual(Object.keys(after).filter(id => after[id]).sort(), [first, third].sort());
    assert.deepEqual(await ids({ topic: "orders", state: "unread" }), [second]);
    assert.deepEqual(await mark(chosen), { status: 200, result: { marked: 0, unread: 2 } });
    assert.deepEqual(await stored(), after, "replaying duplicate IDs keeps the first read timestamps");
  });

  await t.test("notices of others alone are answered like ones that do not exist", async () => {
    const before = await stored();
    for (const chosen of [[colleague], [otherStore], [randomUUID()]]) assert.equal((await mark(chosen)).status, 404);
    assert.deepEqual(await stored(), before);
  });

  await t.test("an account notice is read in every store of its person, and stays unread for everybody else", async () => {
    // The recorded exception: it is one notice to one person and belongs to no store. A store's own notice is tested above.
    const mine = await notice(a, null, "account.sign-in.new", null, {});
    const theirs = await notice(b, null, "account.sign-in.new", null, {});
    const seen = async (person, store) => {
      const answer = await listHomeNotices(member(person, store), { topic: "security" });
      assert.ok(answer.ok, JSON.stringify(answer));
      return answer.value.items.map(({ id, read }) => [id, read]);
    };
    const before = await stored();
    for (const store of ["shop-a", "shop-b"]) assert.deepEqual(await seen(a, store), [[mine, false]]);
    assert.equal((await mark([theirs])).status, 404);
    assert.deepEqual(await mark([mine, theirs]), { status: 200, result: { marked: 1, unread: 2 } });
    for (const store of ["shop-a", "shop-b"]) {
      assert.deepEqual(await seen(a, store), [[mine, true]]);
      assert.deepEqual(await seen(b, store), [[theirs, false]]);
    }
    const after = await stored();
    assert.deepEqual(Object.keys(after).filter(id => after[id] !== before[id]), [mine], "nothing else changed, in either store");
  });

  await t.test("a store that is switched off after the page's check shows nothing and marks nothing", async () => {
    // The membership is still active and holds both rights, and the bell alone does not ask whether the store is open.
    const before = await stored();
    await native.query("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.deepEqual(await listHomeNotices(own), { ok: false, code: "denied" });
    for (const chosen of [second, stock]) assert.equal((await mark([chosen])).status, 403);
    assert.deepEqual(await stored(), before);
    assert.equal((await listNotices(own)).ok, true);
    await native.query("UPDATE souqak.stores SET active=true WHERE id='shop-a'");
    assert.equal((await listHomeNotices(own)).ok, true);
  });

  await t.test("either right of the home withdrawn after the page's check shows nothing and marks nothing", async () => {
    const hold = kept => native.query("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1 AND merchant_id='shop-a'", [a.id, kept]);
    const before = await stored();
    // `own` still says that the person holds both, like a page that is open. The right behind the notice itself is kept.
    for (const [kept, chosen] of [[rights[0], second], [rights[1], stock]]) {
      await hold([kept]);
      assert.deepEqual(await listHomeNotices(own), { ok: false, code: "denied" });
      assert.equal((await mark([chosen])).status, 403, `marked with ${kept} alone`);
      assert.deepEqual(await stored(), before);
    }
    await native.query("UPDATE souqak.memberships SET active=false WHERE user_id=$1 AND merchant_id='shop-a'", [a.id]);
    assert.equal((await mark([stock])).status, 403);
    assert.deepEqual(await stored(), before);
    // The bell asks less and still marks it, so it was the home's own question that refused above.
    await native.query("UPDATE souqak.memberships SET active=true WHERE user_id=$1 AND merchant_id='shop-a'", [a.id]);
    await hold([rights[0]]);
    assert.equal((await markNotices(own, { ids: [second] })).value?.marked, 1);
  });
});
