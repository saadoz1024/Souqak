// SUP-011: the reference of a document paired with a supplier's order. Run with: node --test tests/order-documents.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readSellerOrder } from "../lib/server/fulfilment.ts";
import { readOrderDocuments } from "../lib/server/order-documents.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";
import { orderDocuments } from "./fixtures/order-documents.mjs";
import { addSuppliers } from "./fixtures/supplier-people.mjs";

const store = "sup-one", other = "sup-empty";
const both = ["supplier.order.read", "supplier.document.read"];

test("references of order documents", async t => {
  const { admin, db } = await embeddedApp(t);
  const { member, quote, readQuote } = await addSuppliers({ as: (_identity, sql, values) => admin(sql, values), database: db });
  const { team, add } = orderDocuments(admin);
  const place = async () => (await readQuote(await quote("accepted"))).orderId;
  const [paired, bare, second] = [await place(), await place(), await place()];

  const give = (who, at, permissions) => admin("UPDATE souqak.memberships SET permissions = $3, active = true WHERE user_id = $1 AND merchant_id = $2",
    [who.accountId, at, permissions]);
  // What the server believed when the request began. The database decides again.
  const as = (who, permissions) => ({ ...who, memberships: [{ ...who.memberships[0], permissions }] });
  const ann = as(member("supplierTwo", store), both), abroad = as(member("supplierTwo", other), both);
  async function restore() {
    for (const at of [store, other]) {
      await team(at, [[ann.accountId, both]]);
      await give(ann, at, both);
    }
  }
  await restore();
  await add("doc-b-ready", store, paired);
  await add("doc-a-ready", store, paired);
  for (const state of ["pending", "failed", "revoked", "expired"]) await add("doc-" + state, store, paired, state);
  await add("doc-second", store, second);
  await admin("INSERT INTO souqak.requests (id, merchant_id, status) VALUES ('req-1',$1,'new')", [store]);
  await add("doc-request", store, "req-1", "ready", { request: true });

  await t.test("every ready reference of this order, sorted, and nothing else about it", async () => {
    let sent;
    const spy = { ...ann, query: async (...call) => (sent = await ann.query(...call)) };
    assert.deepEqual(await readOrderDocuments(spy, paired), ["doc-a-ready", "doc-b-ready"]);
    assert.deepEqual(sent.rows, [{ held: true, found: ["doc-a-ready", "doc-b-ready"] }], "the database sends no name, size or type");
    assert.deepEqual(await readOrderDocuments(ann, second), ["doc-second"], "each order has its own");
  });

  await t.test("none", async () => {
    assert.deepEqual(await readOrderDocuments(ann, bare), []);
    for (const state of ["pending", "failed", "revoked", "expired"]) {
      const only = await place();
      await add("only-" + state, store, only, state);
      assert.deepEqual(await readOrderDocuments(ann, only), [], state + " looks like none");
    }
  });

  await t.test("a wrong pairing gives nothing: another store, an unknown order, a request", async () => {
    assert.equal((await readSellerOrder(abroad, "supplier", paired)).code, "missing", "the page stops here");
    for (const id of [paired, "so-2026-99999", "req-1", "", "' OR true --"]) assert.deepEqual(await readOrderDocuments(abroad, id), [], id);
    for (const id of ["so-2026-99999", "req-1"]) assert.deepEqual(await readOrderDocuments(ann, id), [], id);
  });

  await t.test("without the document right nothing is asked, and the answer is the same with and without a document", async () => {
    const without = { ...as(ann, [both[0]]), query: () => assert.fail("nothing may be asked") };
    for (const id of [paired, bare]) assert.equal(await readOrderDocuments(without, id), "denied");
  });

  await t.test("a right that ended after the request began", async () => {
    const ends = {
      "the document right": () => give(ann, store, [both[0]]),
      "the order right": () => give(ann, store, [both[1]]),
      "the membership": () => admin("UPDATE souqak.memberships SET active = false WHERE user_id = $1", [ann.accountId]),
    };
    for (const [name, end] of Object.entries(ends)) {
      await end();
      for (const id of [paired, bare]) assert.equal(await readOrderDocuments(ann, id), "denied", name);
      await restore();
      assert.equal((await readOrderDocuments(ann, paired)).length, 2, "restored");
    }
  });

  // The older reader refuses these through its team reader. The membership row alone still holds both rights.
  await t.test("both rights in the membership, but not in the team record", async () => {
    const someone = member("supplier", store).accountId;
    const records = {
      "no record": () => admin("DELETE FROM team_private.state WHERE merchant_id = $1", [store]),
      "not in the team": () => team(store, [[someone, both]]),
      "without the document right": () => team(store, [[ann.accountId, [both[0]]]]),
      "without the order right": () => team(store, [[ann.accountId, [both[1]]]]),
      "without a version": () => admin("UPDATE team_private.state SET payload = payload #- '{members,0,1,membershipVersion}' WHERE merchant_id = $1", [store]),
    };
    for (const [name, change] of Object.entries(records)) {
      await change();
      await give(ann, store, both);
      assert.deepEqual((await admin("SELECT active, permissions FROM souqak.memberships WHERE user_id = $1 AND merchant_id = $2", [ann.accountId, store])),
        [{ active: true, permissions: both }], name);
      for (const id of [paired, bare]) assert.equal(await readOrderDocuments(ann, id), "denied", name);
      await restore();
    }
  });

  await t.test("a failed read is neither none nor a missing right, and the log keeps only the code", async t => {
    const log = t.mock.method(console, "error", () => {});
    const broken = answer => ({ ...ann, query: async () => answer() });
    assert.equal(await readOrderDocuments(broken(() => { throw Object.assign(Error("secret text"), { code: "57014" }); }), paired), "failed");
    for (const rows of [[], [{ held: null }], [{ held: true, found: null }]]) assert.equal(await readOrderDocuments(broken(() => ({ rows })), paired), "failed");
    assert.equal(log.mock.callCount(), 4);
    assert.ok(!JSON.stringify(log.mock.calls.map(call => call.arguments)).includes("secret text"));
  });
});
