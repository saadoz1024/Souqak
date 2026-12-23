// The invented people of tests/fixtures/test-people.mjs, through the real route files.
// Run with: node --test tests/test-people.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as signOut } from "../app/api/account/sign-out/route.ts";
import { GET as whoAmI } from "../app/api/account/route.ts";
import { GET as listRoute } from "../app/api/vendor/products/[store]/route.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000";

function ask(route, body, cookie) {
  return route(new Request(origin + "/api/account", {
    method: route === whoAmI ? "GET" : "POST",
    headers: { host: "127.0.0.1:3000", ...(route !== whoAmI && { origin }), "content-type": "application/json", ...(cookie && { cookie }) },
    ...(route !== whoAmI && { body: JSON.stringify(body ?? {}) }),
  }));
}

test("each test person signs in through the app's routes and sees only their own stores", async t => {
  const { people, close } = await openTestPeople({ origin });
  t.after(close);
  await assert.rejects(openTestPeople({ origin }), /without a database/);
  const expected = {
    shopper: [], vendor: [["test-one", true]],
    twoStores: [["test-three", true], ["test-two", true]], closedStore: [["test-closed", false]],
  };
  assert.deepEqual(Object.keys(people), Object.keys(expected));
  for (const [name, { email, password, accountId, stores }] of Object.entries(people)) {
    assert.match(email, /@example\.test$/);
    assert.equal((await ask(signIn, { email, password: password + "x" })).status, 401);
    const entered = await ask(signIn, { email, password });
    assert.equal(entered.status, 200, name);
    const cookie = entered.headers.get("set-cookie").split(";")[0];
    const me = await (await ask(whoAmI, undefined, cookie)).json();
    const { accountId: id, businesses, staff } = me.result ?? me;
    assert.deepEqual([id, staff, businesses.map(store => [store.id, store.active])], [accountId, [], expected[name]]);
    assert.deepEqual([...stores].sort(), expected[name].map(([store]) => store));
    if (name === "twoStores") assert.deepEqual(businesses[0].permissions, ["vendor.catalog.read"]);
    if (name === "vendor") assert.ok(businesses[0].permissions.includes("vendor.catalog.write"));
    const list = async (store, search = "") => {
      const response = await listRoute(new Request(`${origin}/api/vendor/products/${store}${search}`,
        { headers: { host: "127.0.0.1:3000", cookie } }), { params: Promise.resolve({ store }) });
      return [response.status, (await response.json()).result];
    };
    if (name === "vendor") {
      const [status, first] = await list("test-one");
      assert.deepEqual([status, first.items.length, first.total], [200, 10, 11]);
      assert.deepEqual(first.counts, { all: 11, published: 10, waiting: 0, draft: 1, archived: 1, outOfStock: 2 });
      assert.equal((await list("test-one", "?stock=in"))[1].total, 8);
    }
    if (name === "twoStores") assert.deepEqual([(await list("test-two"))[1].total, (await list("test-three"))[0]], [0, 200]);
    if (name !== "vendor") assert.equal((await list("test-one"))[0], 403, name);
    assert.equal((await ask(signOut, undefined, cookie)).status, 200);
    assert.equal((await ask(whoAmI, undefined, cookie)).status, 401);
  }
});

test("passwords are new at each start, and without an origin the app stays closed", async t => {
  const [one, two] = [await openTestPeople(), await openTestPeople()];
  t.after(async () => { await one.close(); await two.close(); });
  assert.notEqual(one.people.vendor.password, two.people.vendor.password);
  assert.equal((await ask(whoAmI)).status, 404);
});
