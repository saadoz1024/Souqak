import assert from "node:assert/strict";
import test from "node:test";
import { createDocuments } from "../lib/server/documents.ts";

const order = { kind: "order", id: "p" } as const;
const request = { kind: "request", id: "p" } as const;
const meta = { mediaType: "application/pdf", bytes: 1, expiresAt: 20, retainUntil: 30 };

function setup() {
  let now = 1;
  const member = { merchantId: "a", userId: "u", active: true, permissions: [
    "supplier.document.read", "supplier.order.read", "factory.request.read", "factory.attachment.read",
  ] };
  const parent = { id: "p", merchantId: "a", status: "open" };
  const file = { merchantId: "a", id: "d", kind: "supplier-document", parentId: "p",
    key: "a/supplier-document/p/d" };
  const data = { memberships: [member], orders: [parent, { ...parent, id: "q" }],
    requests: [{ ...parent }], products: [], files: [file,
      { ...file, id: "f", kind: "factory-attachment", key: "a/factory-attachment/p/f" }] };
  const docs = createDocuments({ resolve: s => s === "login" && now < 18
    ? { accountId: "u", expiresAt: 18 } : null }, () => data, () => now);
  const gen = docs.select("login", "a");
  const read = () => docs.read("login", gen, order, "d");
  function ready() {
    assert.ok(docs.insert("a", order, "d", meta));
    assert.ok(docs.finish("d", "clean"));
  }
  return { docs, gen, data, file, member, ready, read, tick: (t: number) => { now = t; } };
}

test("only completed clean references project safe fields for the exact parent", () => {
  const { docs, gen, read } = setup();
  assert.ok(docs.insert("a", order, "d", meta));
  assert.equal(read(), null);
  assert.deepEqual(docs.list("login", gen, order), []);
  assert.equal(docs.insert("a", order, "d", meta), false);
  assert.ok(docs.finish("d", "clean"));
  const safe = { id: "d", bytes: 1, mediaType: meta.mediaType };
  assert.deepEqual(read(), safe);
  assert.deepEqual(docs.list("login", gen, order), [safe]);
  assert.equal(docs.read("login", gen, request, "d"), null);
  assert.equal(docs.read("login", gen, { ...order, id: "q" }, "d"), null);
  assert.ok(docs.insert("a", request, "f", meta));
  assert.ok(docs.finish("f", "clean"));
  assert.deepEqual(docs.list("login", gen, request), [{ ...safe, id: "f" }]);
});

test("wrong links, owner, key and ambiguous sources fail closed", () => {
  const { docs, file, data, ready, read } = setup();
  assert.equal(docs.insert("b", order, "d", meta), false);
  assert.equal(docs.insert("a", request, "d", meta), false);
  assert.equal(docs.insert("a", { ...order, id: "q" }, "d", meta), false);
  ready();
  data.files.push({ ...file, merchantId: "b" });
  assert.equal(read(), null);
  data.files.pop();
  file.key += "x";
  assert.equal(read(), null);
  file.key = "a/supplier-document/p/d";
  data.orders[0]!.merchantId = "b";
  assert.equal(read(), null);
});

test("recheck both permissions, selection and login after listing", () => {
  const { docs, member, gen, ready, read, tick } = setup();
  ready();
  assert.equal(docs.list("login", gen, order).length, 1);
  for (const grant of member.permissions.slice(0, 2)) {
    const saved = member.permissions;
    member.permissions = saved.filter(p => p !== grant);
    assert.equal(read(), null);
    member.permissions = saved;
  }
  member.active = false;
  assert.equal(read(), null);
  member.active = true;
  assert.equal(docs.read("invalid", gen, order, "d"), null);
  const next = docs.select("login", "a");
  assert.equal(read(), null);
  assert.ok(docs.read("login", next, order, "d"));
  tick(18);
  assert.equal(docs.read("login", next, order, "d"), null);
});

test("failed scan and revocation cannot be undone by completion or retry", () => {
  for (const failed of [true, false]) {
    const { docs, read } = setup();
    assert.ok(docs.insert("a", order, "d", meta));
    if (failed) assert.ok(docs.finish("d", "failed"));
    else assert.ok(docs.revoke("d"));
    assert.equal(docs.finish("d", "clean"), false);
    assert.equal(docs.insert("a", order, "d", meta), false);
    assert.equal(read(), null);
  }
  const { ready, docs, read } = setup();
  ready();
  assert.ok(read());
  assert.ok(docs.revoke("d"));
  assert.equal(read(), null);
});

test("expiry is exclusive, retention prunes metadata and preserves duplicate denial", () => {
  const { docs, tick, read } = setup();
  assert.ok(docs.insert("a", order, "d", { ...meta, expiresAt: 5 }));
  assert.ok(docs.finish("d", "clean"));
  assert.ok(read());
  tick(5);
  assert.equal(read(), null);
  assert.equal(docs.prune(), 0);
  tick(30);
  assert.equal(docs.prune(), 1);
  assert.equal(docs.insert("a", order, "d", { ...meta, expiresAt: 40, retainUntil: 50 }), false);
});

test("validate size, type, lifetime and incomplete work", () => {
  const { docs, tick } = setup();
  for (const patch of [{ mediaType: "image/svg+xml" }, { bytes: 0 }, { bytes: 1.5 },
    { bytes: 5242881 }, { expiresAt: 1 }, { retainUntil: 19 }, { expiresAt: NaN }])
    assert.equal(docs.insert("a", order, "d", { ...meta, ...patch }), false);
  assert.ok(docs.insert("a", order, "d", { ...meta, bytes: 5242880, mediaType: "image/png" }));
  tick(20);
  assert.equal(docs.finish("d", "clean"), false);
});

test("switching to a second authorized merchant cannot reuse the first reference", () => {
  const { docs, data, member, gen, ready } = setup();
  data.memberships.push({ ...member, merchantId: "b" });
  data.orders.push({ id: "p", merchantId: "b", status: "open" });
  data.files.push({ id: "b-doc", merchantId: "b", parentId: "p", kind: "supplier-document",
    key: "b/supplier-document/p/b-doc" });
  ready();
  assert.ok(docs.insert("b", order, "b-doc", meta));
  assert.ok(docs.finish("b-doc", "clean"));
  assert.deepEqual(docs.list("login", gen, order).map(row => row.id), ["d"]);
  const other = docs.select("login", "b");
  assert.deepEqual(docs.list("login", other, order).map(row => row.id), ["b-doc"]);
  assert.equal(docs.read("login", other, order, "d"), null);
});
