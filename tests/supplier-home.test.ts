import assert from "node:assert/strict";
import { test } from "node:test";
import type { Member } from "../lib/server/request.ts";
import { readSupplierHome } from "../lib/server/supplier-home.ts";

const rights = ["supplier.quote.read", "supplier.order.read", "supplier.catalog.read"];
const lists = { quotes: "sourcing.list_quotes", orders: "souqak.find_wholesale", stock: "souqak.list_supplier_stock" };
type Name = keyof typeof lists;
const answers: Record<Name, unknown> = {
  quotes: { outcome: "ok", total: 2, counts: { requested: 2, offered: 3 }, quotes: [{ id: "q-2026-00001", number: "Q-2026-00001", status: "requested", startedBy: "vendor",
    partner: { id: "t", name: { ar: "تاجر", en: "Trader" } }, totalMinor: 500, createdAt: "2026-12-01T10:00:00Z", sentAt: null, validUntil: null }] },
  orders: { outcome: "ok", page: { page: 1, size: 1, total: 4, counts: { new: 4, shipped: 9 }, orders: [] } },
  stock: { outcome: "ok", threshold: 5, total: 1, page: 1, size: 4, counts: { all: 8, in: 4, low: 1, out: 1, unknown: 2 },
    items: [{ id: "p", number: 1, nameAr: "كرسي", nameEn: "Chair", stock: 5, state: "low", costMinor: 100 }] },
};
function member(permissions: readonly string[], changed: Partial<Record<Name, unknown>> = {}, now: readonly string[] | Error | null = permissions) {
  const asked: string[] = [];
  const query = async (sql: string) => {
    if (sql.includes("souqak.my_memberships")) {
      if (now instanceof Error) throw now;
      return { rows: now ? [{ permissions: now }] : [] };
    }
    const name = (Object.keys(lists) as Name[]).find(one => sql.includes(lists[one]))!;
    asked.push(name);
    const answer = name in changed ? changed[name] : answers[name];
    if (answer instanceof Error) throw answer;
    return { rows: [{ answer }] };
  };
  const person = { accountId: "me", merchantId: "sup-one", memberships: [{ userId: "me", merchantId: "sup-one", active: true, permissions }], query };
  return { person: person as unknown as Member, asked };
}

test("the home holds the counts of the three lists and only the fields that it shows", async () => {
  assert.deepEqual(await readSupplierHome(member(rights).person), {
    quotes: { requested: 2, offered: 3 },
    requests: [{ id: "q-2026-00001", number: "Q-2026-00001", partner: { id: "t", name: { ar: "تاجر", en: "Trader" } }, totalMinor: 500, createdAt: "2026-12-01T10:00:00Z" }],
    newOrders: 4,
    stock: { threshold: 5, low: 1, unknown: true, items: [{ id: "p", nameAr: "كرسي", nameEn: "Chair", stock: 5 }] },
  });
});

test("one missing right refuses everything, on the server and in the database", async () => {
  for (const right of rights) assert.equal(await readSupplierHome(member(rights.filter(one => one !== right)).person), "denied", right);
  // The stored stock entitlement is no right of the membership: only the database knows it.
  for (const name of Object.keys(lists)) assert.equal(await readSupplierHome(member(rights, { [name]: { outcome: "denied" } }).person), "denied", name);
});

test("one failed read shows nothing, and never a zero", async t => {
  t.mock.method(console, "error", () => {});
  for (const name of Object.keys(lists)) for (const bad of [new Error("gone"), undefined, { outcome: "surprise" }])
    assert.equal(await readSupplierHome(member(rights, { [name]: bad }).person), "failed", name);
  assert.equal(await readSupplierHome(member(rights, { quotes: new Error("gone"), stock: { outcome: "denied" } }).person), "denied", "a refusal says more than a failure");
});

test("the rights are read once more after the lists", async t => {
  t.mock.method(console, "error", () => {});
  for (const right of rights) assert.equal(await readSupplierHome(member(rights, {}, rights.filter(one => one !== right)).person), "denied", right);
  assert.equal(await readSupplierHome(member(rights, {}, null).person), "denied", "the membership is gone");
  assert.equal(await readSupplierHome(member(rights, {}, new Error("gone")).person), "failed");
});
