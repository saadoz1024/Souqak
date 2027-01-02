// Saved products, favourite suppliers and the watchlist on embedded PostgreSQL. Run with: node --test tests/lists.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  changeSearches, createWatchlist, listFavoriteFactories, listFavoriteProducts, listFavoriteSuppliers, listFollowed, listSaved, listSearches, listWatched,
  setFavoriteFactory, setFavoriteProduct, setFavoriteSupplier, setFollowed, setSaved, setWatched, storeFollowers,
} from "../lib/server/lists.ts";
import { accountHeader, createAccounts } from "../lib/server/request.ts";
import { start } from "./fixtures/people-lists.mjs";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const label = text => ({ ar: text, en: text });
const supplier = id => ({ id, name: label(id), city: label("City"), products: [], category: label("Food"),
  rating: 4, minimumHalalas: 100 });
const ask = (search = "") => new URLSearchParams(search);
const ok = answer => (assert.ok(answer.ok, JSON.stringify(answer)), answer.value);

test("lists", async t => {
  const { db, admin, person, member, a, b, auth, signIns } = await start(t, new PGlite());
  const rights = ["vendor.favorite.own", "supplier.favorite.own", "investor.watchlist.own"];
  await admin("UPDATE souqak.memberships SET permissions = permissions || $1::text[]", [rights]);
  const shopA = member(a.accountId, "shop-a", rights);
  const shopB = member(b.accountId, "shop-b", rights);
  const names = async who => ok(await listSaved(who, ask())).items.map(item => item.slug);
  const items = () => admin(`SELECT account_id, slug, quantity, saved, saved_at IS NOT NULL AS timed
    FROM souqak.shopper_items ORDER BY account_id, slug`);
  const basket = id => admin("SELECT revision::text FROM souqak.shopper_baskets WHERE account_id=$1", [id]);

  await t.test("saving twice keeps one line, newest first, and does not move the basket's version", async () => {
    ok(await setSaved(a, "shop-a-cup", true));
    ok(await setSaved(a, "shop-b-cup", true));
    ok(await setSaved(a, "shop-a-cup", true));
    assert.deepEqual(await names(a), ["shop-b-cup", "shop-a-cup"]);
    assert.equal((await items()).length, 2);
    assert.deepEqual(await basket(a.accountId), [{ revision: "0" }]);
    const list = ok(await listSaved(a, ask()));
    assert.deepEqual([list.total, list.hidden, list.page, list.size], [2, 0, 1, 10]);
    const { savedAt, image, ...first } = list.items[0];
    assert.match(savedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(image, "/design/shop-b-cup.webp");
    assert.deepEqual(first, { slug: "shop-b-cup", productId: "shop-b-cup", nameAr: "a", nameEn: "b",
      priceMinor: 101, originalMinor: 110, currency: "SAR", rating: 4, store: "store", storeId: "shop-b", storeAr: "store", storeEn: "store" });
    assert.deepEqual(await names(b), []);
    assert.deepEqual(ok(await listSaved(a, ask("page=2"))).items, []);
  });

  await t.test("a basket line stays in the basket when it is saved and unsaved", async () => {
    const [{ before }] = await admin("SELECT saved_at AS before FROM souqak.shopper_items WHERE slug='shop-a-cup'");
    await admin("UPDATE souqak.shopper_items SET quantity=3 WHERE slug='shop-a-cup'");
    const [{ after }] = await admin("SELECT saved_at AS after FROM souqak.shopper_items WHERE slug='shop-a-cup'");
    assert.deepEqual(after, before, "a new quantity keeps the time of saving");
    ok(await setSaved(a, "shop-a-cup", false));
    ok(await setSaved(a, "shop-b-cup", false));
    ok(await setSaved(a, "shop-b-cup", false));
    assert.deepEqual(await items(), [{ account_id: a.accountId, slug: "shop-a-cup", quantity: 3, saved: false, timed: false }]);
    ok(await setSaved(a, "shop-a-cup", true));
    assert.deepEqual(await items(), [{ account_id: a.accountId, slug: "shop-a-cup", quantity: 3, saved: true, timed: true }]);
  });

  await t.test("what is not on sale is left out, counted, and can still be removed", async () => {
    assert.deepEqual(await setSaved(a, "shop-a-draft", true), { ok: false, code: "missing", field: "slug" });
    assert.deepEqual(await setSaved(a, "nothing", true), { ok: false, code: "missing", field: "slug" });
    ok(await setSaved(a, "shop-b-cup", true));
    await admin("UPDATE souqak.products SET published=false WHERE id='shop-b-cup'");
    const list = ok(await listSaved(a, ask()));
    assert.deepEqual([list.items.map(x => x.slug), list.total, list.hidden], [["shop-a-cup"], 1, 1]);
    ok(await setSaved(a, "shop-b-cup", false));
    assert.equal(ok(await listSaved(a, ask())).hidden, 0);
    await admin("UPDATE souqak.products SET published=true WHERE id='shop-b-cup'");
  });

  await t.test("a listing with a new address is still saved once, and a full list accepts a repeat", async () => {
    await admin("UPDATE souqak.products SET slug='shop-a-mug' WHERE id='shop-a-cup'");
    ok(await setSaved(a, "shop-a-mug", true));
    assert.equal((await items()).length, 1);
    assert.deepEqual(await names(a), ["shop-a-mug"]);
    ok(await setSaved(b, "shop-b-cup", true));
    await admin(`INSERT INTO souqak.products
      SELECT 'many-' || n, 'shop-a', 'many-' || n, true, 'a','b','c','d','cat','brand',101,110,4,'store',7
      FROM generate_series(1, 500) n`);
    await admin(`INSERT INTO souqak.shopper_items
      (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
      SELECT $1, 'many-' || n, NULL, true, 'many-' || n, 'shop-a', true FROM generate_series(1, 499) n`, [b.accountId]);
    assert.equal((await setSaved(b, "many-500", true)).code, "full");
    ok(await setSaved(b, "shop-b-cup", true));
    await admin("DELETE FROM souqak.shopper_items WHERE account_id=$1", [b.accountId]);
    await admin("UPDATE souqak.products SET slug='shop-a-cup' WHERE id='shop-a-cup'");
  });

  await t.test("a supplier's products are not saved by shoppers", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('supply', true, 'supplier')");
    await admin(`INSERT INTO souqak.products
      VALUES ('supply-cup','supply','supply-cup',true,'a','b','c','d','cat','brand',101,110,4,'store',7)`);
    assert.equal((await setSaved(a, "supply-cup", true)).code, "missing");
  });

  await t.test("a vendor keeps each supplier once, and sees only listed ones", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('s1', true, 'supplier'), ('s2', true, 'supplier')");
    for (const [store, id] of [["s1", "first"], ["s2", "second"]])
      await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ($1,'supplier',$2,true)",
        [store, JSON.stringify(supplier(id))]);
    assert.equal((await setFavoriteSupplier(shopA, "first", true)).code, "missing", "not listed yet");
    await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision");
    for (const id of ["first", "second", "first"]) ok(await setFavoriteSupplier(shopA, id, true));
    const list = ok(await listFavoriteSuppliers(shopA, ask()));
    assert.deepEqual([list.items.map(x => x.supplier.id), list.total, list.hidden], [["second", "first"], 2, 0]);
    assert.equal(list.items[0].supplier.minimumHalalas, 100);
    assert.ok(!JSON.stringify(list).includes('"s2"'), "the store id stays inside");
    // Another person in another business hears nothing about them.
    assert.equal(ok(await listFavoriteSuppliers(shopB, ask())).total, 0);
    ok(await setFavoriteSupplier(shopB, "first", false));
    assert.equal(ok(await listFavoriteSuppliers(shopA, ask())).total, 2);

    await admin("UPDATE directory.profiles SET listed=false WHERE merchant_id='s1'");
    const left = ok(await listFavoriteSuppliers(shopA, ask()));
    assert.deepEqual([left.total, left.hidden], [1, 1]);
    ok(await setFavoriteSupplier(shopA, "first", false));
    assert.equal(ok(await listFavoriteSuppliers(shopA, ask())).hidden, 0);
    // The same answer for a hidden supplier and for nobody.
    assert.deepEqual(await setFavoriteSupplier(shopA, "first", true), await setFavoriteSupplier(shopA, "nobody", true));
    assert.deepEqual(await setFavoriteSupplier(shopA, "nobody", false), { ok: true, value: {} });
  });

  await t.test("a supplier keeps factories apart from suppliers", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('f1', true, 'factory')");
    const factory = { id: "maker", name: label("Maker"), city: label("City"), products: [], capabilities: [],
      leadDays: 3, minimumUnits: 10 };
    await admin("INSERT INTO directory.profiles (merchant_id, kind, profile, active) VALUES ('f1','factory',$1,true)",
      [JSON.stringify(factory)]);
    await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE kind='factory'");
    ok(await setFavoriteFactory(shopA, "maker", true));
    assert.deepEqual(ok(await listFavoriteFactories(shopA, ask())).items.map(x => x.factory.id), ["maker"]);
    assert.ok(!ok(await listFavoriteSuppliers(shopA, ask())).items.some(x => x.supplier.id === "maker"));
    assert.equal((await setFavoriteSupplier(shopA, "maker", true)).code, "missing", "a factory is no supplier");
    // Each kind has its own right.
    const vendorOnly = member(a.accountId, "shop-a", ["vendor.favorite.own"]);
    assert.equal((await listFavoriteFactories(vendorOnly, ask())).code, "denied");
    ok(await setFavoriteFactory(shopA, "maker", false));
    assert.equal(ok(await listFavoriteFactories(shopA, ask())).total, 0);
  });

  await t.test("a vendor keeps a supplier's product only while the supplier is to be seen", async () => {
    await admin("UPDATE directory.profiles SET listed=true, approved_revision=revision WHERE merchant_id='s1'");
    await admin(`INSERT INTO souqak.products
      VALUES ('s1-cup','s1','s1-cup',false,'a','b','c','d','cat','brand',101,110,4,'store',7)`);
    assert.equal((await setFavoriteProduct(shopA, "s1-cup", true)).code, "missing", "not published");
    await admin("UPDATE souqak.products SET published=true WHERE id='s1-cup'");
    ok(await setFavoriteProduct(shopA, "s1-cup", true));
    ok(await setFavoriteProduct(shopA, "s1-cup", true));
    assert.equal((await setFavoriteProduct(shopA, "shop-b-cup", true)).code, "missing", "no supplier's product");
    const [{ addedAt, ...item }] = ok(await listFavoriteProducts(shopA, ask())).items;
    assert.deepEqual(item, { productId: "s1-cup", supplier: "first", nameAr: "a", nameEn: "b", priceMinor: 101,
      currency: "SAR" });
    await admin("UPDATE directory.profiles SET listed=false WHERE merchant_id='s1'");
    const left = ok(await listFavoriteProducts(shopA, ask()));
    assert.deepEqual([left.total, left.hidden], [0, 1]);
    ok(await setFavoriteProduct(shopA, "s1-cup", false));
    assert.equal(ok(await listFavoriteProducts(shopA, ask())).hidden, 0);
    assert.equal((await setFavoriteProduct(member(a.accountId, "shop-a", []), "s1-cup", true)).code, "denied");
    await assert.rejects(a.query("SELECT * FROM souqak.trader_products"), { code: "42501" });
  });

  await t.test("a shopper follows open shops, and everybody sees the number", async () => {
    const guest = (sql, values) => db.query(null, sql, values);
    for (const [who, store] of [[a, "shop-a"], [a, "shop-b"], [a, "shop-a"], [b, "shop-a"]])
      ok(await setFollowed(who, store, true));
    for (const store of ["supply", "f1", "no-store"])
      assert.deepEqual(await setFollowed(a, store, true), { ok: false, code: "missing", field: "store" }, store);
    assert.deepEqual(ok(await listFollowed(a, ask())).items.map(x => x.store), ["shop-b", "shop-a"]);
    assert.deepEqual(await storeFollowers(guest, "shop-a"), { ok: true, value: { followers: 2 } });
    assert.equal((await storeFollowers(guest, "supply")).code, "missing");
    await assert.rejects(guest("SELECT * FROM souqak.shopper_follows"), { code: "42501" });
    ok(await setFollowed(b, "shop-a", false));
    assert.equal(ok(await storeFollowers(guest, "shop-a")).followers, 1);
    await admin("UPDATE souqak.stores SET active=false WHERE id='shop-b'");
    const left = ok(await listFollowed(a, ask()));
    assert.deepEqual([left.total, left.hidden], [1, 1]);
    assert.equal((await storeFollowers(guest, "shop-b")).code, "missing");
    ok(await setFollowed(a, "shop-b", false));
    assert.equal(ok(await listFollowed(a, ask())).hidden, 0);
    await admin("UPDATE souqak.stores SET active=true WHERE id='shop-b'");
  });

  await t.test("the last five search words, each once, only for their owner", async () => {
    for (const term of ["one", "two", "three", "four", "five", "six", " two "]) ok(await changeSearches(a, { term }));
    assert.deepEqual(ok(await listSearches(a)).terms, ["two", "six", "five", "four", "three"]);
    assert.deepEqual(ok(await listSearches(b)).terms, []);
    assert.deepEqual(ok(await changeSearches(a, { remove: "six" })).terms, ["two", "five", "four", "three"]);
    for (const wrong of [{}, { term: " " }, { term: "x".repeat(101) }, { term: "a", remove: "b" }, { clear: false }, { all: 1 }])
      assert.equal((await changeSearches(a, wrong)).code, "invalid", JSON.stringify(wrong));
    assert.deepEqual(ok(await changeSearches(a, { clear: true })).terms, []);
    assert.deepEqual(await admin("SELECT 1 FROM souqak.shopper_searches"), []);
    await admin("DELETE FROM souqak.permissions WHERE name IN ('shopper.search.own','shopper.follow.own')");
    assert.equal((await changeSearches(a, { term: "one" })).code, "denied");
    assert.equal((await listSearches(a)).code, "denied");
    assert.equal((await setFollowed(a, "shop-a", true)).code, "denied");
    assert.equal((await listFollowed(a, ask())).code, "denied");
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.search.own','shopper'), ('shopper.follow.own','shopper')");
  });

  await t.test("an investor watches an open store once", async () => {
    await admin("INSERT INTO souqak.stores (id, active, kind) VALUES ('v1', true, 'vendor')");
    assert.deepEqual(await setWatched(shopA, "v1", true), await setWatched(shopA, "no-store", true));
    await admin(`INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id)
      VALUES ($1, 'shop-a', 'investment', 'v1')`, [a.accountId]);
    const legacy = ok(await listWatched(shopA, ask()));
    assert.deepEqual([legacy.items, legacy.total, legacy.hidden], [[], 0, 1]);
    ok(await setWatched(shopA, "v1", false));
    await admin("INSERT INTO souqak.watchlist_consents (store_id) VALUES ('shop-b'), ('v1')");
    for (const store of ["shop-b", "v1", "shop-b"]) ok(await setWatched(shopA, store, true));
    assert.equal((await setWatched(shopA, "no-store", true)).code, "missing");
    const list = ok(await listWatched(shopA, ask()));
    assert.deepEqual([list.items.map(x => x.store), list.total], [["v1", "shop-b"], 2]);
    await admin("UPDATE souqak.watchlist_consents SET revoked_at=now() WHERE store_id='v1'");
    const withdrawn = ok(await listWatched(shopA, ask()));
    assert.deepEqual([withdrawn.items, withdrawn.total, withdrawn.hidden], [list.items.slice(1), 1, 1]);
    assert.equal((await setWatched(shopA, "v1", true)).code, "missing");
    await admin("UPDATE souqak.watchlist_consents SET revoked_at=NULL WHERE store_id='v1'");
    assert.deepEqual(ok(await listWatched(shopA, ask())), list);
    await admin("UPDATE souqak.stores SET active=false WHERE id='v1'");
    const left = ok(await listWatched(shopA, ask()));
    assert.deepEqual([left.total, left.hidden], [1, 1]);
    assert.equal((await setWatched(shopA, "v1", true)).code, "missing");
    ok(await setWatched(shopA, "v1", false));
    assert.equal(ok(await listWatched(shopA, ask())).hidden, 0);
    assert.equal(ok(await listWatched(shopB, ask())).total, 0);
  });

  await t.test("watchlist requests use the signed-in account and recheck stored consent", async () => {
    const origin = "http://127.0.0.1:3142";
    const accounts = createAccounts(db, { origin }, { security: { authFor: () => auth } });
    const handle = createWatchlist(async headers => {
      const businesses = await accounts.who.businesses(headers);
      const active = businesses?.filter(business => business.active);
      return active?.length === 1 ? accounts.who.member(headers, active[0].id) : null;
    }, origin);
    const request = (session, accountId, body) => handle(new Request(origin + "/watchlist", {
      method: body ? "POST" : "GET",
      headers: {
        ...(session && { cookie: accounts.cookie.write(session).split(";")[0] }),
        ...(body && { origin, "content-type": "application/json", [accountHeader]: accountId }),
        host: new URL(origin).host,
      },
      ...(body && { body: JSON.stringify(body) }),
    }));
    const watched = { store: "shop-b", watched: true };
    const post = (body = watched) => request(signIns.a, a.accountId, body);
    const read = async () => {
      const response = await request(signIns.a);
      assert.equal(response.status, 200);
      return (await response.json()).result;
    };

    assert.equal((await request()).status, 401);
    assert.equal((await request(signIns.b, a.accountId, watched)).status, 409);
    assert.equal((await post({ ...watched, merchantId: "shop-b" })).status, 400);
    assert.equal((await post({ ...watched, store: "shop-a" })).status, 404);
    assert.equal((await post()).status, 200);
    assert.equal((await post()).status, 200);
    const first = await read();
    assert.deepEqual(first.items.map(item => item.store), ["shop-b"]);
    const other = await request(signIns.b);
    assert.equal(other.status, 200);
    assert.deepEqual((await other.json()).result.items, []);
    assert.deepEqual(await admin("SELECT target_id FROM souqak.business_hearts WHERE kind='investment'"),
      [{ target_id: "shop-b" }]);

    await admin("UPDATE souqak.watchlist_consents SET revoked_at=now() WHERE store_id='shop-b'");
    assert.equal((await post()).status, 404);
    assert.deepEqual((await read()).items, []);
    await admin("UPDATE souqak.watchlist_consents SET revoked_at=NULL WHERE store_id='shop-b'");
    assert.deepEqual(await read(), first);
    assert.equal((await post({ ...watched, watched: false })).status, 200);
    assert.deepEqual((await read()).items, []);
  });

  await t.test("without the right, the store or the person nothing opens, also in the database", async () => {
    const all = who => Promise.all([listFavoriteSuppliers(who, ask()), setFavoriteSupplier(who, "second", true),
      listWatched(who, ask()), setWatched(who, "shop-b", true)]);
    const refused = Array(4).fill({ ok: false, code: "denied" });
    // The server refuses by the rights it was given.
    assert.deepEqual(await all(member(a.accountId, "shop-a", [])), refused);
    // The database refuses by itself: a store that is not theirs, and a right taken away.
    assert.deepEqual(await all(member(a.accountId, "shop-b", rights)), refused);
    await admin("UPDATE souqak.memberships SET permissions = ARRAY['vendor.catalog.read'] WHERE user_id=$1", [a.accountId]);
    assert.deepEqual(await all(shopA), refused);
    const nobody = person("11111111-1111-4111-8111-111111111111");
    assert.equal((await setSaved(nobody, "shop-a-cup", true)).code, "denied");
    assert.equal((await listSaved(nobody, ask())).code, "denied");
    await admin("DELETE FROM souqak.permissions WHERE name='shopper.saved.own'");
    assert.equal((await setSaved(a, "shop-a-cup", false)).code, "denied");
    assert.equal((await listSaved(a, ask())).code, "denied");
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.saved.own','shopper')");
    for (const sql of ["SELECT * FROM souqak.business_hearts", "SELECT * FROM souqak.watchlist_consents",
      "UPDATE souqak.watchlist_consents SET revoked_at=NULL", "SELECT souqak.investor_may_see('shop-a')",
      "SELECT souqak.put_heart('shop-a','investment','shop-b')"])
      await assert.rejects(a.query(sql), { code: "42501" }, sql);
  });

  await t.test("at most 500 of each", async () => {
    await admin("UPDATE souqak.memberships SET permissions = $2::text[] WHERE user_id=$1", [a.accountId, rights]);
    await admin("INSERT INTO souqak.stores (id, active) SELECT 'many-' || n, true FROM generate_series(1, 500) n");
    await admin("INSERT INTO souqak.watchlist_consents (store_id) VALUES ('many-500')");
    await admin(`INSERT INTO souqak.business_hearts (account_id, merchant_id, kind, target_id)
      SELECT $1, 'shop-a', 'investment', 'many-' || n FROM generate_series(1, 499) n`, [a.accountId]);
    ok(await setWatched(shopA, "shop-b", true));
    assert.equal((await setWatched(shopA, "many-500", true)).code, "full");
    ok(await setWatched(shopA, "shop-b", true));
  });
});
