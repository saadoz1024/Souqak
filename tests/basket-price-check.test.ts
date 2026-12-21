import assert from "node:assert/strict";
import test from "node:test";
import { createBasketPriceCheck } from "../lib/server/basket-price-check.ts";

const account = "shopper-a";
const session = "synthetic-session";
const binding = { shopper_id: account, revision: "7" };
const empty = {
  ...binding, slug: null, product_id: null, merchant_id: null, quantity: null,
  current_product_id: null, current_merchant_id: null, price: null, availability: null,
};
const row = {
  ...binding, slug: "blue-cup", product_id: "product-a", merchant_id: "store-a", quantity: 2,
  current_product_id: "product-a", current_merchant_id: "store-a", price: "120", availability: "unknown",
};
const evidence = { slug: row.slug, productId: row.product_id, merchantId: row.merchant_id, priceHalalas: 110 };

function fixture(rows: unknown[]) {
  const state = {
    accountId: account, allowed: true, alive: true,
    afterRead: () => {}, afterTransaction: () => {},
    calls: [] as { sql: string; params: unknown[] }[],
  };
  const auth = { resolve: (value: string) => state.alive && value === session
    ? { accountId: state.accountId, expiresAt: Number.MAX_SAFE_INTEGER } : null };
  const api = createBasketPriceCheck(auth, (id, permission) =>
    state.allowed && id === account && permission === "shopper.basket.own",
  async (id, work) => {
    assert.equal(id, account);
    const result = await work(async (sql, params) => {
      state.calls.push({ sql, params });
      state.afterRead();
      return rows;
    });
    state.afterTransaction();
    return result;
  });
  return { state, ...api };
}

test("one authorized read prices persisted quantities from the visible catalog", async () => {
  const longSlug = "a".repeat(129);
  const free = { ...row, slug: longSlug, price: "0" };
  const f = fixture([row, free]);
  const result = await f.check(session, "7", [evidence]);
  assert.deepEqual(result, {
    revision: "7", totalHalalas: 240, items: [
      { slug: row.slug, quantity: 2, status: "repriced", availability: "unknown", unitHalalas: 120, lineHalalas: 240 },
      { slug: longSlug, quantity: 2, status: "current", availability: "unknown", unitHalalas: 0, lineHalalas: 0 },
    ],
  });
  assert.equal(f.state.calls.length, 1);
  const [{ sql, params }] = f.state.calls;
  assert.deepEqual(params, [account, null]);
  assert.match(sql, /souqak\.shopper_id\(\)/);
  assert.match(sql, /souqak\.shopper_items[\s\S]+quantity IS NOT NULL/i);
  assert.match(sql, /souqak\.shopper_catalog/);
  assert.doesNotMatch(sql, /\b(?:insert|update|delete|lock)\b/i);
});

test("missing and replaced listings suppress the total without exposing replacement prices", async () => {
  const f = fixture([
    { ...row, current_merchant_id: "store-b", price: null, availability: null },
    { ...row, slug: "new-cup", current_product_id: "product-b", price: null, availability: null },
    { ...row, slug: "old-cup", current_product_id: null, current_merchant_id: null, price: null, availability: null },
  ]);
  assert.deepEqual(await f.check(session, "7"), {
    revision: "7", totalHalalas: null, items: [
      { slug: "blue-cup", quantity: 2, status: "replaced", availability: null, unitHalalas: null, lineHalalas: null },
      { slug: "new-cup", quantity: 2, status: "replaced", availability: null, unitHalalas: null, lineHalalas: null },
      { slug: "old-cup", quantity: 2, status: "unavailable", availability: null, unitHalalas: null, lineHalalas: null },
    ],
  });
});

test("empty or saved-only selection yields an empty price check", async () => {
  assert.deepEqual(await fixture([{ ...empty, revision: "0" }]).check(session, "0"), {
    revision: "0", items: [], totalHalalas: 0,
  });
});

test("comparison evidence cannot supply scope, quantities or prices", async () => {
  const f = fixture([row]);
  const result = await f.check(session, "7", [{ ...evidence, merchantId: "store-b" }]);
  assert.equal(result.totalHalalas, 240);
  assert.equal(result.items[0].status, "current");
  assert.equal((await f.check(session, "7", [{ ...evidence, priceHalalas: 120 }])).items[0].status, "current");
});

test("denies stale revisions, wrong database principal and session loss", async () => {
  const f = fixture([row]);
  await assert.rejects(f.check(session, "6"), /Stale/);
  await assert.rejects(f.check(session, "07"), /Invalid/);
  await assert.rejects(f.check(session, "9223372036854775808"), /Invalid/);
  await assert.rejects(fixture([{ ...row, shopper_id: "shopper-b" }]).check(session, "7"), /Denied/);
  f.state.afterRead = () => { f.state.allowed = false; };
  await assert.rejects(f.check(session, "7"), /Denied/);
  f.state.allowed = true;
  f.state.afterRead = () => {};
  f.state.afterTransaction = () => { f.state.alive = false; };
  await assert.rejects(f.check(session, "7"), /Denied/);
  await assert.rejects(f.check(session, "7"), /Denied/);
});

test("rejects invalid data and overflow instead of returning a partial estimate", async () => {
  const max = String(Number.MAX_SAFE_INTEGER);
  for (const rows of [
    [], [row, row], [row, { ...row, slug: "other", revision: "8" }], [row, empty],
    [{ ...row, quantity: 100 }], [{ ...row, quantity: null }], [{ ...row, price: "1.5" }],
    [{ ...row, price: null }], [{ ...row, price: "9007199254740992" }],
    [{ ...row, current_product_id: null }], [{ ...row, price: max }],
    [{ ...row, availability: 99 }], [{ ...row, availability: null }],
    [{ ...row, price: null, current_product_id: "replacement", availability: "sufficient" }],
    [{ ...row, quantity: 1, price: max }, { ...row, slug: "other" }],
  ]) {
    await assert.rejects(fixture(rows).check(session, "7"), /Denied|Unavailable/);
  }
  assert.equal((await fixture([{ ...row, quantity: 1, price: max }]).check(session, "7")).totalHalalas,
    Number.MAX_SAFE_INTEGER);
});

test("an adapter failure after the snapshot never returns prices or private diagnostics", async () => {
  const f = fixture([row]);
  f.state.afterTransaction = () => { throw Error("private adapter diagnostic"); };
  await assert.rejects(f.check(session, "7"), { message: "Unavailable" });
});
