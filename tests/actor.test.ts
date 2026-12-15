import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createActorResolver } from "../lib/server/actor.ts";
import { createAuth, limits } from "../lib/server/auth.ts";
import type { MerchantData } from "../lib/merchant.ts";

const vendor = { action: "vendor.catalog.read", id: "same" };
const supplier = { action: "supplier.order.read", id: "same" };
const investor = { action: "investor.metrics.read" };
const factory = { action: "factory.request.read", id: "same" };
const publish = { ...vendor, action: "vendor.catalog.publish" };
const roles = [vendor, supplier, investor, factory];

function setup() {
  let time = 1;
  let code = "";
  const auth = createAuth(() => time, (_, __, value) => { code = value; });
  function account() {
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    assert.ok(auth.register(email, password).ok);
    assert.ok(auth.confirm(code).ok);
    function login() {
      const result = auth.signIn(email, password);
      assert.ok(result.ok);
      return result.session;
    }
    const key = login();
    const userId = auth.resolve(key)!.accountId;
    function grant(merchantId: string, ...permissions: string[]) {
      return { userId, merchantId, active: true, permissions };
    }
    function reset() {
      assert.ok(auth.requestRecovery(email).ok);
      assert.ok(auth.reset(code, randomUUID()).ok);
    }
    return { login, key, grant, reset };
  }
  const text = { ar: "س", en: "sample" };
  const product = {
    id: "same", merchantId: "one", slug: "sample", published: false, activeStore: true,
    name: text, description: text, category: "c", brand: "b", priceHalalas: 1,
    originalHalalas: 1, image: "", rating: 1, store: "one",
  };
  const own = { id: "same", merchantId: "one", status: "open" };
  const data: MerchantData = {
    memberships: [], products: [product], files: [], requests: [own],
    orders: [own, { ...own, merchantId: "two", status: "closed" }],
  };
  return { ...createActorResolver(auth, () => data), auth, account, data, product, own,
    expire() { time += limits.sessionMs; } };
}

test("guest and confirmed account without membership have no grants", () => {
  const { select, dispatch, account, data } = setup();
  const a = account();
  assert.equal(select(a.key, "one"), null);
  data.memberships = [a.grant("one", supplier.action)];
  assert.equal(select("", "one"), null);
  assert.equal(dispatch("", select(a.key, "one"), supplier), null);
  assert.equal(select(account().key, "one"), null);
});

test("each role alone and explicit dual grants", () => {
  const { select, dispatch, account, data, product } = setup();
  const { key, grant } = account();
  for (const role of roles) {
    data.memberships = [grant("one", role.action)];
    const selection = select(key, "one");
    for (const command of roles) {
      assert.equal(dispatch(key, selection, command) !== null, command === role);
    }
    assert.equal(dispatch(key, selection, publish), null);
  }
  assert.equal(product.published, false);
  data.memberships = [grant("one", vendor.action, investor.action)];
  const selection = select(key, "one");
  assert.ok(dispatch(key, selection, vendor));
  assert.deepEqual(dispatch(key, selection, investor), { orderCount: 1 });
  assert.equal(dispatch(key, selection, factory), null);
});

test("sessions stay independent across sign-ins, tenants and switch back", () => {
  const { select, dispatch, account, data } = setup();
  const a = account();
  const b = account();
  const other = a.login();
  data.memberships = [a.grant("one", supplier.action), a.grant("two", supplier.action),
    b.grant("one", factory.action)];
  const old = select(a.key, "one");
  const parallel = select(other, "one");
  const separate = select(b.key, "one");
  assert.equal(dispatch(other, old, supplier), null);
  assert.equal(dispatch(b.key, old, supplier), null);
  assert.equal(dispatch(b.key, separate, supplier), null);
  assert.ok(dispatch(b.key, separate, factory));
  const middle = select(a.key, "two");
  assert.equal(dispatch(a.key, old, supplier), null);
  assert.deepEqual(dispatch(a.key, middle, supplier), { id: "same", status: "closed" });
  const current = select(a.key, "one");
  assert.equal(dispatch(a.key, middle, supplier), null);
  assert.equal(dispatch(a.key, old, supplier), null);
  assert.deepEqual(dispatch(a.key, current, supplier), { id: "same", status: "open" });
  assert.ok(dispatch(other, parallel, supplier));
});

test("membership and permissions are fresh on every command", () => {
  const { select, dispatch, account, data, own } = setup();
  const { key, grant } = account();
  const active = grant("one", supplier.action);
  const inactive = { ...active, active: false };
  for (const rows of [[], [inactive], [active, active], [inactive, active], [grant("one", "*")]]) {
    data.memberships = [active];
    const selection = select(key, "one");
    assert.ok(dispatch(key, selection, supplier));
    data.memberships = rows;
    assert.equal(dispatch(key, selection, supplier), null);
    assert.equal(select(key, "one"), null);
  }
  data.memberships = [active];
  const selection = select(key, "one");
  data.memberships = [grant("one", investor.action)];
  assert.equal(dispatch(key, selection, supplier), null);
  assert.ok(dispatch(key, selection, investor));
  data.memberships = [active];
  data.orders = [own, own];
  assert.equal(dispatch(key, selection, supplier), null);
  data.orders = [{ ...own, merchantId: "two" }];
  assert.equal(dispatch(key, selection, supplier), null);
});

test("logout, replacement, password reset and expiry", () => {
  const { select, dispatch, account, data, auth, expire } = setup();
  const a = account();
  const b = account();
  data.memberships = [a.grant("one", supplier.action), b.grant("one", supplier.action)];
  const old = select(a.key, "one");
  assert.ok(dispatch(a.key, old, supplier));
  assert.ok(auth.signOut(a.key).ok);
  const next = a.login();
  assert.equal(dispatch(next, old, supplier), null);
  assert.equal(dispatch(a.key, old, supplier), null);
  assert.equal(select(a.key, "one"), null);
  const current = select(next, "one");
  assert.ok(dispatch(next, current, supplier));
  a.reset();
  assert.equal(dispatch(next, current, supplier), null);
  const independent = select(b.key, "one");
  assert.ok(dispatch(b.key, independent, supplier));
  expire();
  assert.equal(dispatch(b.key, independent, supplier), null);
  assert.equal(select(b.key, "one"), null);
});

test("caller cannot supply identity, owner, grants or generation", () => {
  const { select, dispatch, account, data } = setup();
  const { key, grant } = account();
  data.memberships = [grant("one", supplier.action)];
  const selection = select(key, "one");
  assert.equal(select(key, { merchantId: "one" }), null);
  assert.equal(dispatch(key, { merchantId: "one" }, supplier), null);
  for (const input of [null, { ...supplier, merchantId: "two" }, { ...supplier, userId: "a" },
    { ...supplier, permissions: [supplier.action] }, { ...supplier, action: "*" },
    { get action() { throw Error(); }, id: "same" }]) {
    assert.equal(dispatch(key, selection, input), null);
  }
});

test("publishing preserves global slug uniqueness and merchant ownership", () => {
  const { select, dispatch, account, data, product } = setup();
  const { key, grant } = account();
  data.memberships = [grant("one", publish.action)];
  const selection = select(key, "one");
  const foreign = { ...product, merchantId: "two", published: true };
  data.products = [product, foreign];
  assert.equal(dispatch(key, selection, publish), null);
  assert.equal(product.published, false);
  foreign.published = false;
  assert.ok(dispatch(key, selection, publish));
  assert.equal(product.published, true);
  assert.equal(foreign.published, false);
});

test("private files require both grants and the selected merchant's parent", () => {
  const { select, dispatch, account, data, own } = setup();
  const { key, grant } = account();
  for (const [kind, action, parent] of [
    ["supplier-document", "supplier.document.read", supplier.action],
    ["factory-attachment", "factory.attachment.read", factory.action],
  ] as const) {
    const command = { action, id: "file" };
    data.files = ["one", "two"].map(merchantId => ({
      ...command, merchantId, parentId: "same", kind, key: merchantId + "/" + kind + "/same/file",
    }));
    data.orders = data.requests = [own, { ...own, merchantId: "two" }];
    data.memberships = [grant("one", action, parent)];
    const selection = select(key, "one");
    assert.deepEqual(dispatch(key, selection, command), { id: "file" });
    data.memberships = [grant("one", action)];
    assert.equal(dispatch(key, selection, command), null);
    data.memberships = [grant("one", parent)];
    assert.equal(dispatch(key, selection, command), null);
    data.memberships = [grant("one", action, parent)];
    data.orders = data.requests = [{ ...own, merchantId: "two" }];
    assert.equal(dispatch(key, selection, command), null);
  }
});
