import test from "node:test";
import assert from "node:assert/strict";
import { createDocuments } from "../lib/server/documents.ts";
import { createDocumentProcessor, createDocumentReader, type Transaction } from "../lib/server/document-repository.ts";

const parent = { kind: "order", id: "o" } as const;
const meta = { mediaType: "image/jpeg", bytes: 1, expiresAt: 101, retainUntil: 102 };
const file = { id: "d", merchantId: "m", kind: "supplier-document", parentId: "o", key: "m/supplier-document/o/d" };
const data = { files: [file], orders: [{ id: "o", merchantId: "m", status: "open" }],
  memberships: [], products: [], requests: [] };

test("both writers reject invalid inputs before conversion or transaction", async () => {
  const tx: Transaction = () => assert.fail("unexpected SQL");
  const local = createDocuments({ resolve: () => null }, () => data, () => 100);
  const sql = createDocumentProcessor(tx, () => 100);
  for (const patch of [{ bytes: 1.5 }, { bytes: 0 }, { bytes: 5242881 }, { bytes: "1" },
    { mediaType: "text/plain" }, { expiresAt: 100 }, { expiresAt: 100.001 }, { retainUntil: 101.5 },
    { retainUntil: 100 }, { retainUntil: 2 ** 53 }, { expiresAt: Infinity }, { retainUntil: NaN },
    { complete: true }, { scan: "clean" }, { revoked: true }, { expiresAt: "101" }]) {
    const input = { ...meta, ...patch } as typeof meta;
    assert.equal(local.insert("m", parent, "d", input), false);
    assert.equal(await sql.insert("m", parent, "d", input), false);
  }
  assert.equal(await sql.finish("d", "unknown" as never), false);
  assert.equal(await sql.insert("m", { ...parent, kind: "other" as never }, "d", meta), false);
  assert.equal(await sql.insert("m", parent, "", meta), false);
});

test("only projected metadata, no unscoped read or retry on denial", async () => {
  let calls = 0;
  const tx: Transaction = work => work(async (sql, args) => {
    calls++;
    assert.doesNotMatch(sql, /storage_key|souqak\.documents|select\s+\*/i);
    assert.deepEqual(args, ["m", "o", null, "d"]);
    return { rowCount: 1, rows: [{ id: "d", mediaType: "image/jpeg", bytes: 1, extra: "ignored" }] };
  });
  const reader = createDocumentReader(tx, "m");
  assert.equal(await reader.read(parent, undefined as never), null);
  assert.deepEqual(await reader.read(parent, "d"), { id: "d", mediaType: "image/jpeg", bytes: 1 });
  assert.equal(calls, 1);
  const denied = createDocumentReader(async () => { calls++; throw new Error("denied"); }, "m");
  await assert.rejects(denied.read(parent, "d"), /denied/);
  assert.equal(calls, 2);
});
