// The calls of the basket page against the real routes and the embedded database.
// Run with: node --test tests/basket-page.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { GET, POST } from "../app/api/shopper/basket/route.ts";
import { POST as checkout } from "../app/api/shopper/checkout/route.ts";
import { GET as listings } from "../app/api/shopper/basket/listings/route.ts";
import { forAccount } from "../lib/for-account.ts";
import { changeStored, payable, readListings, readStored, storedLines } from "../lib/shop-basket.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000";

test("a basket is saved for its own person only, and refusals change nothing", async t => {
  const { people, as, close } = await openTestPeople({ origin });
  t.after(close);
  const enter = async ({ email, password }) => (await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
    headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }))).headers.get("set-cookie").split(";")[0];
  const [shopper, other] = [await enter(people.shopper), await enter(people.vendor)];
  const send = (cookie, from = origin) => (address, init = {}) => {
    const request = new Request(origin + address, { ...init, headers: { ...init.headers, host, cookie, ...(init.method && { origin: from }) } });
    return address.includes("/listings") ? listings(request) : init.method ? POST(request) : GET(request);
  };
  const mine = send(shopper), me = people.shopper.accountId;
  const [a, b, c] = (await as(null, "SELECT slug FROM souqak.public_catalog ORDER BY slug LIMIT 3")).map(row => row.slug);
  const change = async (revision, wish, by = mine, openedFor = me) => await changeStored(revision, wish, by, openedFor);
  const saved = async (by = mine) => (await readStored(by)).value;

  assert.deepEqual((await saved()).items, []);
  let { value } = await change("0", { type: "quantity", slug: a, quantity: 2 });
  assert.equal(value.count, 2);
  assert.ok(value.items[0].priceMinor > 0 && value.items[0].storeName);
  assert.deepEqual(await change("0", { type: "quantity", slug: a, quantity: 9 }), { refused: "stale" });
  ({ value } = await change(value.revision, { type: "save", slug: b, saved: true }));
  assert.equal(value.count, 2, "a favourite is not in the basket");
  assert.deepEqual(await change(value.revision, { type: "quantity", slug: "nothing-here", quantity: 1 }), { refused: "not_for_sale", field: "nothing-here" });
  assert.equal((await saved()).revision, value.revision);

  assert.deepEqual((await saved(send(other))).items, [], "another person has their own basket");
  assert.deepEqual(await readStored(send("souqak-session=nobody")), { refused: "signed_out" });
  assert.deepEqual(await change(value.revision, { type: "clear" }, send(shopper, "https://evil.example")), { refused: "denied" });

  // The basket of the device: what is there already stays, and the same request never counts twice.
  const { value: { listings: offered } } = await readListings([a, c, "nothing-here"], mine);
  assert.deepEqual(offered.map(({ slug }) => slug), [a, c]);
  const merge = { type: "merge", id: randomUUID(), items: offered.map(({ slug, productId, merchantId }) => ({ slug, quantity: 5, saved: false, selection: { productId, merchantId } })) };
  ({ value } = await change(value.revision, merge));
  assert.deepEqual(Object.fromEntries(value.items.map(({ slug, quantity }) => [slug, quantity])), { [a]: 2, [b]: null, [c]: 5 });
  assert.deepEqual(await change(value.revision, merge), { refused: "used" });

  ({ value } = await change(value.revision, { type: "quantity", slug: a, quantity: null }));
  assert.equal(value.count, 5);
  await as(null, "UPDATE souqak.products SET published = false WHERE slug = $1", [c]);
  value = await saved();
  assert.deepEqual([value.count, value.items.find(({ slug }) => slug === c).priceMinor], [0, null], "no longer for sale");
  ({ value } = await change(value.revision, { type: "clear" }));
  assert.deepEqual(value.items.map(({ slug, quantity, saved }) => [slug, quantity, saved]), [[b, null, true]], "favourites stay");
  // The page and the order have one rule for what can be ordered.
  for (const [stock, sold] of [[3, true], [2, true], [1, false], [0, false], [null, false]]) {
    await as(null, "DELETE FROM inventory.stock WHERE product_id = (SELECT id FROM souqak.products WHERE slug = $1)", [a]);
    if (stock !== null) await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, $2, 1 FROM souqak.products WHERE slug = $1", [a, stock]);
    ({ value } = await change((await saved()).revision, { type: "quantity", slug: a, quantity: 2 }));
    const [line] = storedLines(await saved(), "en");
    const response = await checkout(new Request(origin + "/api/shopper/checkout", { method: "POST",
      headers: { host, origin, cookie: shopper, "content-type": "application/json", ...forAccount(me) }, body: JSON.stringify({ delivery: "standard" }) }));
    const { result } = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual([payable(line), result.lines[0].availability === "sufficient", result.review !== null], [sold, sold, sold], `stock ${stock}`);
  }
  // The store gives the product options after it lies in the basket: neither the page nor the order takes it like that.
  await as(null, "INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) SELECT id, merchant_id, 5, 1 FROM souqak.products WHERE slug = $1", [a]);
  await as(null, `INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas, original_halalas, currency, on_hand, position)
    SELECT 'v-00000000-0000-4000-8000-000000000001', id, merchant_id, 'x', 300, 300, 'SAR', 5, 1 FROM souqak.products WHERE slug = $1`, [a]);
  {
    const [line] = storedLines(await saved(), "en");
    const response = await checkout(new Request(origin + "/api/shopper/checkout", { method: "POST",
      headers: { host, origin, cookie: shopper, "content-type": "application/json", ...forAccount(me) }, body: JSON.stringify({ delivery: "standard" }) }));
    const { result } = await response.json();
    assert.deepEqual([line.short, payable(line), result.review], ["options", false, null]);
  }
  ({ value } = await change((await saved()).revision, { type: "clear" }));
  const strange = await mine("/api/shopper/basket", { method: "POST", headers: { "content-type": "application/json", ...forAccount(me) }, body: JSON.stringify({ revision: value.revision, change: { type: "clear", all: true } }) });
  assert.deepEqual([strange.status, (await strange.json()).fields], [400, { change: "invalid" }]);

  // Somebody else signed in in another tab, and their basket happens to be at the same revision.
  const theirs = send(other), them = people.vendor.accountId;
  const last = Number(value.revision);
  for (let { revision } = await saved(theirs); Number(revision) < last;)
    ({ value: { revision } } = await change(revision, { type: "quantity", slug: c === a ? b : a, quantity: null }, theirs, them));
  const before = await saved(theirs), [offer] = offered;
  assert.equal(before.revision, value.revision);
  const wishes = [{ type: "quantity", slug: b, quantity: 3 }, { type: "clear" },
    { type: "merge", id: randomUUID(), items: [{ slug: offer.slug, quantity: 1, saved: false, selection: { productId: offer.productId, merchantId: offer.merchantId } }] }];
  for (const wish of wishes) assert.deepEqual(await change(before.revision, wish, theirs, me), { refused: "other_account" }, wish.type);
  assert.deepEqual(await readStored(theirs, me), { refused: "other_account" }, "nor is their basket shown");
  assert.deepEqual(await readListings([b], theirs, me), { refused: "other_account" });
  assert.deepEqual(await changeStored(before.revision, wishes[0], theirs), { refused: "unavailable" }, "a write that says nobody is refused too");
  assert.deepEqual(await saved(theirs), before, "nothing was written");
  assert.equal((await change(before.revision, wishes[0], theirs, them)).value.items[0].quantity, 3, "their own page still works");
});
