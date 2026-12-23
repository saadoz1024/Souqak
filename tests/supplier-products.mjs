// A supplier's products on embedded PostgreSQL: hidden from everybody who shops, and kept by the
// supplier with rights of its own. Run with: node --test tests/supplier-products.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { publicCatalogSql } from "../lib/database-contract.ts";
import { changeProduct, createProduct, listProducts, readProduct } from "../lib/server/products.ts";
import { createShopperBasket } from "../lib/server/shopper-basket.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

const steps = ["read", "write", "publish", "archive"];
const rights = kind => steps.map(step => `${kind}.catalog.${step}`);
const input = { nameAr: "كوب جملة", nameEn: "Wholesale cup", descriptionAr: "وصف", descriptionEn: "Fictional",
  priceMinor: 1200, currency: "SAR" };
const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };

// Each call is a new form, unless a test sends the same key again.
const create = (who, product, key = randomUUID()) => createProduct(who, product, key);

test("products of a supplier", async t => {
  const app = await embeddedApp(t);
  const { admin, db, auth, a: shopper } = app;
  const one = async (sql, values) => (await admin(sql, values))[0];
  const ask = async (sql, values) => (await db.query({ personId: shopper.id }, sql, values)).rows[0].answer;

  // The stores "maker" and "stall", each with a member for the rights of either kind.
  await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('maker',true,'vendor'),('stall',true,'vendor')");
  for (const store of ["maker", "stall"]) for (const kind of ["vendor", "supplier"]) {
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [`${store}-${kind}`]);
    await admin("INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [`${store}-${kind}`, store, rights(kind)]);
  }
  const member = (store, kind) => ({
    accountId: `${store}-${kind}`, merchantId: store,
    memberships: [{ userId: `${store}-${kind}`, merchantId: store, active: true, permissions: rights(kind) }],
    query: (sql, values) => db.query({ personId: `${store}-${kind}`, businessId: store }, sql, values),
  });
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const setKind = kind => admin("UPDATE souqak.stores SET kind=$1 WHERE id='maker'", [kind]);

  // First "maker" is a vendor, and a shopper puts its cup in the basket and looks at the checkout.
  const made = good(await create(member("maker", "vendor"), input));
  good(await changeProduct(member("maker", "vendor"), made.id, "publish", "1"));
  await admin("INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES ($1,'maker',9,1)", [made.id]);
  for (const right of ["shopper.stock.reserve", "shopper.stock.release", "shopper.checkout.submit"])
    await admin("INSERT INTO inventory.basket_stock_entitlements VALUES ($1,'maker',$2)", [shopper.id, right]);
  const basket = createShopperBasket(auth, () => true, db.forAccount());
  async function put() {
    const { revision } = await basket.read(shopper.session);
    return basket.write(shopper.session, revision, { type: "quantity", slug: made.slug, quantity: 2,
      selection: await basket.select(shopper.session, made.slug) });
  }
  const addressId = randomUUID();
  await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [addressId, JSON.stringify(home)]);
  const choice = JSON.stringify({ delivery: "express", method: "card", address: { id: addressId, revision: "1" } });
  const review = async () => (await ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice])).review;
  const place = seen => ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), seen, choice]);
  const revision = async () => (await one("SELECT revision FROM souqak.shopper_baskets WHERE account_id=$1", [shopper.id])).revision;
  const reserve = async key => ask("SELECT souqak.reserve_basket_stock($1,'maker',$2,$3,$4,2,$5) AS answer",
    [shopper.id, made.id, made.slug, await revision(), key]);
  const submit = async () => ask("SELECT souqak.submit_basket_checkout($1,'maker',$2,$3) AS answer",
    [shopper.id, await revision(), randomUUID()]);
  // Everybody who may read the catalogue, in the list and by its address.
  async function shown() {
    const guest = (await db.query(null, publicCatalogSql)).rows.map(row => row.slug);
    const signedIn = (await db.query({ personId: shopper.id }, publicCatalogSql)).rows.map(row => row.slug);
    const bySlug = (await db.query(null, "SELECT slug FROM souqak.public_catalog WHERE slug=$1", [made.slug])).rows;
    const forBasket = (await db.query({ personId: shopper.id },
      "SELECT slug FROM souqak.shopper_catalog WHERE slug=$1", [made.slug])).rows;
    assert.ok(guest.includes("shop-a-cup") && signedIn.includes("shop-a-cup"), "a vendor's product stays");
    return [guest.includes(made.slug), signedIn.includes(made.slug), bySlug.length, forBasket.length];
  }

  await put();
  const seen = await review();
  assert.match(seen.review, /^[0-9a-f]{64}$/);
  assert.deepEqual(await shown(), [true, true, 1, 1]);
  const oldHold = randomUUID();
  assert.equal(await reserve(oldHold), "reserved");

  await t.test("a store with a published product keeps its kind, and no app role changes it", async () => {
    await assert.rejects(setKind("supplier"), { code: "23514" });
    for (const login of ["souqak_app", "sq_member", "sq_publish"])
      await assert.rejects(admin("UPDATE souqak.stores SET kind='vendor'", [], login), /permission denied for table/);
    await assert.rejects(admin("UPDATE souqak.stores SET kind='shop' WHERE id='stall'"), { code: "23514" });
    assert.equal((await one("SELECT kind FROM souqak.stores WHERE id='maker'")).kind, "vendor");
  });

  // Now the same store is a supplier, and its own member shows the same product to traders.
  good(await changeProduct(member("maker", "vendor"), made.id, "unpublish", "2"));
  await setKind("supplier");
  good(await changeProduct(member("maker", "supplier"), made.id, "publish", "3"));
  await assert.rejects(setKind("vendor"), { code: "23514" }, "back would put it in the shop");

  await t.test("guests and shoppers do not find it", async () => {
    assert.deepEqual(await shown(), [false, false, 0, 0]);
  });

  await t.test("nobody can put it in a basket, and a line from before is not for sale", async () => {
    const [line] = (await basket.read(shopper.session)).items;
    assert.equal(line.slug, made.slug);
    assert.deepEqual((await db.query({ personId: shopper.id }, "SELECT * FROM souqak.shopper_basket_availability()")).rows, []);
    assert.equal(await basket.select(shopper.session, made.slug).catch(() => null) ?? null, null);
    const before = await revision();
    await put().catch(() => {});
    assert.equal(await revision(), before);
  });

  await t.test("no order comes of it, also with a checkout page from before", async () => {
    const now = await review();
    assert.deepEqual([now.review, now.totalMinor, now.lines.map(l => [l.availability, l.unitPriceMinor, l.nameEn])],
      [null, null, [["unavailable", null, null]]]);
    const placed = await place(seen.review);
    assert.equal(placed.outcome, "changed");
    assert.equal((await one("SELECT count(*)::int AS n FROM souqak.shopper_orders")).n, 0);
  });

  await t.test("the older checkout neither holds nor sells it", async () => {
    assert.equal(await submit(), "unavailable", "the hold is from before");
    assert.equal(await ask("SELECT souqak.release_basket_stock($1,'maker',$2) AS answer", [shopper.id, oldHold]), "released");
    assert.equal(await reserve(randomUUID()), "unavailable");
    assert.deepEqual(await one("SELECT on_hand::int, held::int FROM inventory.stock WHERE product_id=$1", [made.id]),
      { on_hand: 9, held: 0 });
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory.checkout_orders")).n, 0);
  });

  await t.test("the supplier sees and changes its own products", async () => {
    const maker = member("maker", "supplier");
    const { items, counts } = good(await listProducts(maker));
    assert.deepEqual([items.map(item => item.id), counts.published], [[made.id], 1]);
    // The answer to Create gets lost. The page sends the same key again and finds the one product.
    const key = randomUUID();
    app.loseNextCommit = true;
    assert.equal((await create(maker, { ...input, nameEn: "Second" }, key)).code, "unconfirmed");
    const second = good(await create(maker, { ...input, nameEn: "Second" }, key));
    assert.equal(good(await listProducts(maker, { search: "second" })).total, 1);
    assert.equal(good(await changeProduct(maker, second.id, "edit", "1", { ...input, nameEn: "Changed" })).nameEn, "Changed");
    assert.equal(good(await readProduct(maker, second.id)).history.length, 2);
    good(await changeProduct(maker, second.id, "publish", "2"));
    good(await changeProduct(maker, second.id, "unpublish", "3"));
    good(await changeProduct(maker, second.id, "archive", "4"));
    const third = good(await create(maker, input));
    good(await changeProduct(maker, third.id, "delete", "1"));
  });

  await t.test("a right opens only a store of its own kind", async () => {
    const theirs = good(await create(member("stall", "vendor"), input));
    for (const [who, id] of [[member("maker", "vendor"), made.id], [member("stall", "supplier"), theirs.id]]) {
      const kept = await admin("SELECT * FROM souqak.products ORDER BY id");
      const { revision: version } = await one("SELECT revision::text FROM souqak.products WHERE id=$1", [id]);
      assert.equal((await listProducts(who)).code, "denied");
      assert.equal((await readProduct(who, id)).code, "denied");
      assert.equal((await create(who, input)).code, "denied");
      for (const step of ["edit", "publish", "unpublish", "archive", "delete"])
        assert.equal((await changeProduct(who, id, step, version, step === "edit" ? input : undefined)).code, "denied", step);
      // Past those functions: the row rules, and the publish function itself.
      assert.deepEqual((await who.query("SELECT id FROM souqak.products")).rows, []);
      assert.equal((await who.query("SELECT souqak.publish_product($1) AS done", [id])).rows[0].done, false);
      assert.deepEqual(await admin("SELECT * FROM souqak.products ORDER BY id"), kept);
    }
    // A factory or an investor keeps no products this way, whatever rights a member holds.
    await admin("UPDATE souqak.stores SET kind='factory' WHERE id='stall'");
    for (const kind of ["vendor", "supplier"])
      assert.equal((await listProducts(member("stall", kind))).code, "denied");
  });
});
