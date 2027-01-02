import assert from "node:assert/strict";
import { test } from "node:test";
import { createWalletReferenceDownload, listWallet, readWalletTransaction, walletReadRight } from "../lib/server/vendor-wallet.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const exportRight = "vendor.wallet-reference.export";
const rights = [walletReadRight, exportRight];
const origin = "http://127.0.0.1:3150";
const on = { SOUQAK_WALLET_REFERENCE_EXPORT: "1" };
const row = "00000000-0000-0000-0000-000000000021";
const denied = { ok: false, code: "denied" };

test("VEN-063 finance scope and exact reference download", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [a.id, rights]);
  await admin("UPDATE souqak.memberships SET permissions=$2 WHERE user_id=$1", [b.id, [walletReadRight]]);
  await admin(`INSERT INTO souqak.synthetic_wallet_transactions
    SELECT 'shop-a', lpad(i::text,32,'0')::uuid, 'earnings', i::text, 12345,
        '2026-12-28'::timestamptz - i * interval '1 hour', 'paid', 'SYN-A-' || i
    FROM generate_series(1,21) i
    UNION ALL SELECT 'shop-b', $1::uuid, 'fee', '900', -99, now(), 'rejected', 'SYN-B-900'`, [row]);

  const as = (accountId, merchantId, permissions) => ({ accountId, merchantId,
    memberships: [{ userId: accountId, merchantId, active: true, permissions }],
    query: (sql, values) => db.query({ personId: accountId, businessId: merchantId }, sql, values),
  });
  const finance = as(a.id, "shop-a", rights);
  const other = as(b.id, "shop-b", rights);
  const forged = as(b.id, "shop-a", rights);
  const download = (actor, env = on, { id = row, method = "GET", query = "", host = new URL(origin).host } = {}) =>
    createWalletReferenceDownload(() => actor, origin, env)(
      new Request(origin + "/reference" + query, { method, headers: { host } }), id);

  await t.test("the ledger filters and pages within one business; detail never carries the reference", async () => {
    const first = await listWallet(finance, { status: "paid" });
    assert.equal(first.value.items.length, 20);
    assert.equal(first.value.hasNext, true);
    const second = await listWallet(finance, { status: "paid", page: "2" });
    assert.deepEqual(second.value.items.map(item => item.id), [row]);
    assert.equal(second.value.hasNext, false);
    assert.deepEqual((await listWallet(finance, { status: "rejected" })).value.items, []);
    assert.deepEqual((await listWallet(other, {})).value.items.map(item => item.orderNumber), ["900"]);
    assert.deepEqual(await readWalletTransaction(finance, row, on), {
      ok: true, value: { transaction: second.value.items[0], exportAllowed: false },
    });
    assert.deepEqual(await listWallet(forged, {}), denied);
    assert.deepEqual(await readWalletTransaction(forged, row, on), denied);
    assert.deepEqual(await readWalletTransaction(as(a.id, "shop-b", rights), row, on), denied);
    assert.deepEqual(await readWalletTransaction(as(a.id, "shop-a", []), row), denied);
    assert.equal((await readWalletTransaction(finance, "invalid")).code, "invalid");
    await assert.rejects(finance.query("SELECT export_reference FROM souqak.synthetic_wallet_transactions"), { code: "42501" });
  });

  await t.test("capability, member export right, and business entitlement are independently required", async () => {
    assert.equal((await download(finance)).status, 403);
    await admin("INSERT INTO souqak.wallet_reference_entitlements VALUES ('shop-a'), ('shop-b')");
    assert.equal((await download(finance, {})).status, 403);
    assert.equal((await download(finance, { SOUQAK_WALLET_REFERENCE_EXPORT: "true" })).status, 403);
    assert.equal((await download(as(a.id, "shop-a", [walletReadRight]))).status, 403);
    assert.equal((await download(other)).status, 403, "database rechecks the member export right");
    assert.equal((await download(forged)).status, 403);
    assert.equal((await readWalletTransaction(finance, row, {})).value.exportAllowed, false);
    assert.equal((await readWalletTransaction(finance, row, on)).value.exportAllowed, true);

    const file = await download(finance);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("cache-control"), "private, no-store");
    assert.equal(file.headers.get("content-disposition"), 'attachment; filename="wallet-reference.txt"');
    assert.equal(await file.text(), "SYN-A-21\n", "same ID at two businesses yields only the current business reference");
    assert.equal((await download(null)).status, 401);
    assert.equal((await download(finance, on, { query: "?store=shop-b" })).status, 400);
    assert.equal((await download(finance, on, { method: "POST" })).status, 405);
    assert.equal((await download(finance, on, { host: "untrusted.example.test" })).status, 403);
    assert.equal((await download(finance, on, { id: "00000000-0000-0000-0000-000000000999" })).status, 404);

    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-a'");
    assert.deepEqual(await readWalletTransaction(finance, row, on), denied);
    assert.equal((await download(finance)).status, 403);
  });
});
