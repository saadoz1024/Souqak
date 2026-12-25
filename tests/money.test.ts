import assert from "node:assert/strict";
import { test } from "node:test";
import * as ledger from "../lib/server/ledger.ts";
import { changePlan, readPlan } from "../lib/server/plans.ts";

const silent = () => assert.fail("the database must not be asked");
const actor = (permissions: string[], merchantId = "shop-a"): ledger.Actor => ({
  accountId: "a", merchantId,
  memberships: [{ userId: "a", merchantId, active: true, permissions }],
  query: silent,
});
const confirm: ledger.Confirm = silent;
const bank = { label: "Main", bankName: "Example Bank", lastFour: "4821" };
const key = "00000000-0000-4000-8000-000000000000";

test("only the last four characters of an account are taken", () => {
  assert.deepEqual(ledger.validateDestination({ ...bank, lastFour: " ab١٢ " }),
    { fields: { ...bank, lastFour: "AB12" } });
  for (const [field, value] of [["label", "SA44 2000 0001 2345 6789 1234"], ["label", "12-34-5"], ["bankName", "1.2.3.4.5"],
    ["label", "sa44"], ["bankName", "۱۲۳۴۵"], ["lastFour", "12345"]]) {
    assert.deepEqual(ledger.validateDestination({ ...bank, [field]: value }), { errors: { [field]: "full_number" } }, value);
  }
  assert.deepEqual(ledger.validateDestination({ label: " ", bankName: 5, lastFour: "12" }),
    { errors: { label: "required", bankName: "invalid", lastFour: "invalid" } });
  assert.deepEqual(ledger.validateDestination({ ...bank, label: "x".repeat(61) }), { errors: { label: "too_long" } });
});

test("a cell of the statement never starts a formula", () => {
  for (const start of ["=", "+", "-", "@", "\t", "\r"]) assert.equal(ledger.csvCell(start + "x"), `"'${start}x"`);
  assert.equal(ledger.csvCell('a "b", c'), '"a ""b"", c"');
  const csv = ledger.statementCsv([
    { day: "2026-12-01", at: "t", kind: "fee", state: "available", number: "=1+1", withdrawalId: null, amountMinor: -5 },
    { day: "2026-12-01", at: "t", kind: "sale", state: "available", number: null, withdrawalId: "w", amountMinor: 123_456 }]);
  assert.match(csv, /"'=1\+1",-0\.05,SAR/);
  assert.match(csv, /"w",1234\.56,SAR,"available",yes/);
});

test("reading is not withdrawing, and nobody asks the database without a right", async () => {
  const reader = actor(["vendor.money.read"]);
  const nobody = actor([]);
  for (const result of [await ledger.readOverview(nobody), await ledger.listTransactions(nobody),
    await ledger.readWallet(nobody), await ledger.previewWithdrawal(reader, 5),
    await ledger.saveDestination(reader, confirm, { ...bank, revision: "0", password: "p" }),
    await ledger.requestWithdrawal(reader, confirm, { key, amountMinor: 5, password: "p", seen: null }),
    await readPlan(reader), await ledger.checkLedger({ granted: [], query: silent }),
    await ledger.closeRequest({ granted: ["staff.money.read"], query: silent }, { id: key, revision: "1", state: "paid" })]) {
    assert.deepEqual(result, { ok: false, code: "denied" });
  }
});

test("wrong input gets an answer for each field before anything is asked", async () => {
  const all = actor(["vendor.money.read", "vendor.money.withdraw", "business.plan.manage"]);
  const errors = async (result: Promise<unknown>) => (await result as { errors: unknown }).errors;
  assert.deepEqual(await errors(ledger.readOverview(all, { period: "decade" })), { period: "invalid" });
  assert.deepEqual(await errors(ledger.readOverview(all, { from: "2026-02-30", to: "2026-03-01" })), { from: "invalid" });
  assert.deepEqual(await errors(ledger.readOverview(all, { from: "2026-03-02", to: "2026-03-01" })), { to: "too_small" });
  assert.deepEqual(await errors(ledger.listTransactions(all, { size: "51", page: "0", month: "2026-13" })),
    { size: "invalid", page: "invalid", month: "invalid" });
  assert.deepEqual(await errors(ledger.requestWithdrawal(all, confirm, { key: "x", amountMinor: 0 })),
    { key: "invalid", amountMinor: "invalid", seen: "required" });
  for (const seen of ["", "x", 5, [], "00000000-0000-4000-A000-000000000000", { id: key }]) {
    assert.deepEqual(await errors(ledger.requestWithdrawal(all, confirm, { key, amountMinor: 5, password: "p", seen })), { seen: "invalid" });
  }
  assert.deepEqual(await errors(ledger.requestWithdrawal(all, confirm, { key, amountMinor: 5, seen: null })), { password: "required" });
  assert.deepEqual(await errors(ledger.requestWithdrawal(all, confirm, { key, amountMinor: 5, seen: null, iban: "x" })),
    { body: "not_supported" });
  assert.deepEqual(await errors(changePlan(all, { action: "choose", revision: "0", key })),
    { planId: "invalid", period: "invalid" });
});
