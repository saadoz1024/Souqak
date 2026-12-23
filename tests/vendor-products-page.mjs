// The calls of the vendor's product list (V056) against the real routes and the embedded database.
// Run with: node --test tests/vendor-products-page.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET as listRoute } from "../app/api/vendor/products/[store]/route.ts";
import { POST as productRoute } from "../app/api/vendor/products/[store]/[product]/route.ts";
import { changeOne, listAddress, readAddress } from "../lib/vendor-products.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000";
const host = "127.0.0.1:3000";

test("publish, hide and delete from the page are saved, and refusals change nothing", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const enter = async ({ email, password }) => (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
    headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const [vendor, reader] = [await enter(people.vendor), await enter(people.twoStores)];
  // As the page asks: its own address is the search part of the route.
  const list = async (search = "", store = "test-one", cookie = vendor) => {
    const { store: _, ...wanted } = Object.fromEntries(new URL(listAddress(store, readAddress(new URLSearchParams(search)), {}), origin).searchParams);
    const response = await listRoute(new Request(`${origin}/api/vendor/products/${store}?${new URLSearchParams(wanted)}`, { headers: { host, cookie } }),
      { params: Promise.resolve({ store }) });
    return (await response.json()).result;
  };
  const send = cookie => (address, init) => {
    const [store, product] = address.split("/").slice(-2);
    return productRoute(new Request(origin + address, { ...init, headers: { ...init.headers, host, origin, cookie } }), { params: Promise.resolve({ store, product }) });
  };
  // The page was opened for the person of the cookie, unless `openedFor` says somebody else.
  const change = (product, action, cookie = vendor, store = "test-one", openedFor = cookie === reader ? people.twoStores.accountId : people.vendor.accountId) =>
    changeOne(openedFor, store, product, action, send(cookie));
  const find = async n => (await list("size=50")).items.find(({ id }) => id === "test-one-product-" + n);

  const draft = await find(12);
  assert.equal(draft.status, "draft");
  assert.equal(await change(draft, "publish"), null);
  assert.equal((await find(12)).status, "published");
  assert.equal(await change(draft, "unpublish"), "stale", "an old list never overwrites a newer change");
  assert.equal(await change(await find(12), "delete"), "stale", "a product in the store is not deleted");
  assert.equal(await change(await find(12), "unpublish"), null);
  assert.equal(await change(await find(12), "delete"), null);
  assert.equal(await find(12), undefined);
  assert.equal(await change(draft, "delete"), "missing");

  assert.equal((await list("stock=out")).total, 2);
  assert.equal((await list("search=product 3")).total, 1);
  assert.deepEqual((await list("status=archived")).items.map(({ id }) => id), ["test-one-product-11"]);

  const one = await find(1);
  assert.equal(await change(one, "unpublish", reader), "denied", "a member of other stores changes nothing here");
  assert.equal(await change(one, "unpublish", "souqak-session=nobody"), "signed_out");
  assert.equal((await find(1)).revision, one.revision);

  // Somebody else signed in in another tab. A person with rights in the same store changes nothing either from this page.
  await as(null, "INSERT INTO souqak.memberships SELECT $1, merchant_id, true, permissions FROM souqak.memberships WHERE user_id = $2", [people.shopper.accountId, people.vendor.accountId]);
  const shopper = await enter(people.shopper);
  assert.equal(await change(one, "unpublish", shopper), "other_account");
  assert.equal((await find(1)).revision, one.revision);
  assert.equal(await change(one, "unpublish", shopper, "test-one", people.shopper.accountId), null, "from a page of their own it works");

  // Seeing the list is not the right to change it.
  await as(null, `INSERT INTO souqak.products VALUES ('three-1','test-three','three-1',true,'منتج','Product','وصف','Text','home','brand',1000,1000,4,'store',1)`);
  const [theirs] = (await list("", "test-three", reader)).items;
  assert.equal(await change(theirs, "unpublish", reader, "test-three"), "denied");
});
