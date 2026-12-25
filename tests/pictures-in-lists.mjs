// What every list, the basket and an order show of a product and its store: the real picture, the choices, the ratings,
// the mark of an approved store, its logo and the SKU. Embedded PostgreSQL. Run with: node --test tests/pictures-in-lists.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { publicProducts, searchCatalog } from "../lib/server/catalog-search.ts";
import { listSaved, setSaved } from "../lib/server/lists.ts";
import { listOrders, listStoreOrders, readOrder, readStoreOrder, shownOrder } from "../lib/server/orders.ts";
import { listProducts } from "../lib/server/products.ts";
import { basketListings, changeBasket, readBasket } from "../lib/server/shopper-basket.ts";
import { cancelOrder } from "../lib/server/returns.ts";
import { publicStores } from "../lib/server/store-settings.ts";
import { embeddedApp } from "./fixtures/embedded-app.mjs";

process.env.SOUQAK_PUBLIC_STORES = "1";

const home = { country: "SA", firstName: "Test", lastName: "Person", region: "riyadh", city: "Riyadh", district: null,
  building: "1", buildingType: "villa", postalCode: "12345", phone: "+966500000000", fullAddress: "Example street 1" };
const size = "t-00000000-0000-4000-8000-000000000001";
const values = ["a-00000000-0000-4000-8000-000000000001", "a-00000000-0000-4000-8000-000000000002"];
const [small, medium] = ["v-00000000-0000-4000-8000-000000000001", "v-00000000-0000-4000-8000-000000000002"];
const [cup, tea] = ["shop-a-cup", "shop-b-cup"];
const address = id => `/api/files/${id}`;
const good = answer => { assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };

test("pictures and marks in lists", async t => {
  const { admin, db, a, b } = await embeddedApp(t);
  const one = async (sql, params) => (await admin(sql, params))[0];
  const guest = (sql, params) => db.query(null, sql, params);
  const rights = ["vendor.catalog.read", "vendor.order.read", "vendor.setup.read"];
  await admin("UPDATE souqak.memberships SET permissions = $1", [rights]);
  const person = { accountId: a.id, query: (sql, params) => db.query({ personId: a.id }, sql, params),
    transaction: work => db.transaction({ personId: a.id }, work) };
  function member(id, store) {
    const identity = { personId: id, businessId: store };
    return { accountId: id, merchantId: store, memberships: [{ userId: id, merchantId: store, active: true, permissions: rights }],
      query: (sql, params) => db.query(identity, sql, params) };
  }
  const [shopA, shopB] = [member(a.id, "shop-a"), member(b.id, "shop-b")];

  /** A file as an upload leaves it. */
  async function picture(parent, position, scan = "clean", purpose = "product-picture") {
    const id = `f-${randomUUID()}`;
    await admin(`INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes, width, height,
        sha256, storage_key, scan, uploaded_by, upload_key)
      VALUES ($1,$2,$3,$4,$5,'a.webp','image/webp',10,5,5,$6,gen_random_uuid(),$7,'x',gen_random_uuid())`,
    [id, parent.slice(0, 6), purpose, parent, position, "a".repeat(64), scan]);
    return id;
  }

  // shop-b-cup has two sizes, and the first one has its own picture.
  const own = await picture(tea, 2);
  const first = await picture(tea, 1);
  await admin(`INSERT INTO souqak.catalog_terms (id, merchant_id, kind, slug, name_ar, name_en, description_ar, description_en,
    display, for_options, published, revision) VALUES ('${size}','shop-b','attribute','size','مقاس','Size','','','buttons',true,true,1)`);
  await admin("INSERT INTO souqak.product_options VALUES ($1,'shop-b',$2,1)", [tea, size]);
  for (const [at, [id, word, image]] of [[small, "S", own], [medium, "M", null]].entries()) {
    await admin(`INSERT INTO souqak.attribute_values (id, attribute_id, merchant_id, slug, name_ar, name_en, position)
      VALUES ($1,$2,'shop-b',$3,$3,$4,$5)`, [values[at], size, word.toLowerCase(), word, at + 1]);
    await admin(`INSERT INTO souqak.product_combinations (id, product_id, merchant_id, value_key, price_halalas,
        original_halalas, currency, on_hand, position, sku, picture_id) VALUES ($1,$2,'shop-b',$3,300,300,'SAR',5,$4,$5,$6)`,
    [id, tea, values[at], at + 1, `TEA-${word}`, image]);
    await admin("INSERT INTO souqak.combination_values VALUES ($1,'shop-b',$2,$3)", [id, size, values[at]]);
  }
  await admin("INSERT INTO souqak.product_details (product_id, merchant_id, sku, revision) VALUES ($1,'shop-a','CUP-1',1)", [cup]);

  // One paid order with all three lines, the same three in the basket, and both products saved.
  const put = async (slug, optionId) => good(await changeBasket(person, good(await readBasket(person)).revision,
    { type: "quantity", slug, quantity: 1, ...(optionId && { optionId }) }));
  const ask = async (sql, params) => (await person.query(sql, params)).rows[0].answer;
  const to = { id: randomUUID(), revision: "1" };
  await ask("SELECT souqak.add_address($1,$2::jsonb,false,20) AS answer", [to.id, JSON.stringify(home)]);
  const fill = async () => { await put(cup); await put(tea, small); await put(tea, medium); };
  await fill();
  const choice = JSON.stringify({ delivery: "standard", method: "card", address: to });
  /** Orders and pays what is in the basket, and fills it again. */
  const buy = async () => {
    const { review } = await ask("SELECT souqak.review_checkout($1::jsonb) AS answer", [choice]);
    const placed = await ask("SELECT souqak.place_order($1,$2,$3::jsonb) AS answer", [randomUUID(), review.review, choice]);
    assert.equal(placed.outcome, "ok", JSON.stringify(placed));
    await ask("SELECT souqak.settle_simulated_payment($1,'succeeded') AS answer", [placed.order.id]);
    await fill();
    return placed.order.id;
  };
  const id = await buy();
  for (const slug of [cup, tea]) good(await setSaved(person, slug, true));

  const search = async (query = "") => (await searchCatalog(guest, new URLSearchParams(query)));
  const found = async slug => (await search()).items.find(item => item.slug === slug);
  const order = async store => good(await readOrder(person, id)).stores.find(part => part.merchantId === store);
  const page = async slug => (await guest("SELECT souqak.public_product($1) AS answer", [slug])).rows[0].answer;
  /** The product as each public list shows it. */
  const lists = async slug => ({ search: await found(slug), products: (await publicProducts(guest, [slug]))[0],
    saved: good(await listSaved(person, new URLSearchParams())).items.find(item => item.slug === slug) });
  const listing = async slug => good(await basketListings(person, [slug])).listings[0];
  const line = async (slug, option) => good(await readBasket(person)).items.find(item => item.slug === slug && item.optionId === option);

  await t.test("every list shows the first picture that the virus scan let through", async () => {
    const everywhere = async (expected, note) => {
      const { search, products, saved } = await lists(cup);
      const inOrder = [(await order("shop-a")).lines[0], good(await readStoreOrder(shopA, id)).lines[0],
        good(await listOrders(person, {})).orders[0].stores.find(part => part.merchantId === "shop-a").lines[0],
        good(await listStoreOrders(shopA, {})).orders[0].lines[0]];
      const images = [search, products, saved, await listing(cup), await line(cup)].map(item => item.image);
      assert.deepEqual(images, images.map(() => expected ? address(expected) : `/design/${cup}.webp`), note);
      // An order never names a drawing that does not exist.
      assert.deepEqual(inOrder.map(item => item.image), inOrder.map(() => expected ? address(expected) : null), note);
      const vendor = good(await listProducts(shopA)).items.find(item => item.slug === cup);
      assert.equal(vendor.pictureId, expected, note);
      assert.equal((await page(cup)).pictures[0]?.id ?? null, expected, note);
      if (expected) assert.equal((await guest("SELECT souqak.open_file($1) AS answer", [expected])).rows[0].answer.outcome, "ok", "a guest opens it");
    };
    const place = (file, position) => admin("UPDATE souqak.files SET position = $2 WHERE id = $1", [file, position]);
    await everywhere(null, "nothing uploaded");
    const early = await picture(cup, 1, "waiting");
    await everywhere(null, "still in the scan");
    const late = await picture(cup, 2);
    await everywhere(late, "the first clean one, not the first one");
    await admin("UPDATE souqak.files SET scan = 'clean' WHERE id = $1", [early]);
    await everywhere(early, "the scan is done");
    await place(early, 3);
    await everywhere(late, "another order");
    await admin("DELETE FROM souqak.files WHERE id = $1", [late]);
    await everywhere(early, "deleted");
  });

  await t.test("a size shows its own picture, or else that of the product", async () => {
    const both = async () => {
      const lines = (await order("shop-b")).lines, stored = good(await readStoreOrder(shopB, id)).lines;
      const of = option => [lines, stored].map(all => all.find(item => item.optionId === option).image);
      return [[(await line(tea, small)).image, ...of(small)], [(await line(tea, medium)).image, ...of(medium)]];
    };
    const same = file => Array(3).fill(address(file));
    const named = async () => (await page(tea)).combinations.map(item => item.pictureId);
    assert.deepEqual(await both(), [same(own), same(first)]);
    assert.deepEqual(await named(), [own, null]);
    await admin("UPDATE souqak.files SET scan = 'refused' WHERE id = $1", [own]);
    assert.deepEqual(await both(), [same(first), same(first)], "never one that the scan refused");
    assert.deepEqual(await named(), [null, null]);
    await admin("UPDATE souqak.files SET scan = 'clean' WHERE id = $1", [own]);
  });

  await t.test("a list says which products have something to choose", async () => {
    const flags = async slug => Object.values(await lists(slug)).map(item => [item.hasOptions, item.soldOut]);
    assert.deepEqual(await flags(cup), Array(3).fill([false, false]));
    assert.deepEqual(await flags(tea), Array(3).fill([true, false]));
    await admin("UPDATE souqak.product_combinations SET retired_at = now()");
    assert.deepEqual((await flags(tea)).map(([choose]) => choose), [false, false, false], "a size that is gone is no choice");
    await admin("UPDATE souqak.product_combinations SET retired_at = NULL");
  });

  await t.test("the ratings are counted, and the search uses the same average as the page", async () => {
    const rated = async slug => Object.values(await lists(slug)).map(item => [Number(item.rating), item.ratings]);
    assert.deepEqual(await rated(cup), Array(3).fill([4, 0]), "the rating of the sample, from nobody");
    await admin("INSERT INTO souqak.identities (user_id) VALUES ('third')");
    const rate = (slug, who, stars, hidden = null) => admin(`INSERT INTO souqak.reviews (product_id, merchant_id, person_id, order_id,
      stars, hidden_reason) VALUES ($1,$2,$3,'ord-1',$4,$5)`, [slug, slug.slice(0, 6), who, stars, hidden]);
    await rate(cup, a.id, 5);
    await rate(cup, b.id, 2);
    await rate(cup, "third", 1, "rude");
    assert.deepEqual(await rated(cup), Array(3).fill([3.5, 2]), "without the hidden one");
    assert.deepEqual(await rated(tea), Array(3).fill([4, 0]));
    await rate(tea, "third", 5);
    assert.deepEqual(await rated(tea), Array(3).fill([5, 1]));
    const slugs = async query => (await search(query)).items.map(item => item.slug);
    assert.deepEqual([await slugs("stars=3"), await slugs("stars=4"), await slugs("stars=5")], [[cup], [], [tea]]);
    assert.deepEqual(await slugs("rating=4.5"), [tea]);
    assert.deepEqual(await slugs("sort=rating"), [tea, cup]);
    assert.deepEqual((await search()).stars.filter(({ count }) => count), [{ level: 5, count: 1 }, { level: 3, count: 1 }]);
  });

  await t.test("only a store with an approved application has the mark", async () => {
    const marks = async (slug, store) => [...Object.values(await lists(slug)), await listing(slug)].map(item => item.storeVerified)
      .concat((await order(store)).verified);
    assert.deepEqual(await marks(cup, "shop-a"), Array(5).fill(false));
    const apply = (who, store, status) => admin(`INSERT INTO service_private.applications (person, kind, status, steps, sent_steps, sent_at, store_id)
      VALUES ($1,'vendor',$2,$3,'{}',now(),$4)`, [who, status, { store: { link: store } }, status === "approved" ? store : null]);
    await apply(a.id, "shop-a", "approved");
    await apply(b.id, "shop-b", "submitted");
    assert.deepEqual(await marks(cup, "shop-a"), Array(5).fill(true));
    assert.deepEqual(await marks(tea, "shop-b"), Array(5).fill(false), "still being checked");
    const opening = async (who, store) => (await who.query("SELECT service_private.read_opening($1) AS answer", [store])).rows[0].answer.opening.verified;
    assert.deepEqual([await opening(shopA, "shop-a"), await opening(shopB, "shop-b")], [true, false], "the store's own pages");
  });

  await t.test("the logo of the published page, once it is scanned and while the pages of the stores are open", async () => {
    const logos = async () => [...Object.values(await lists(cup)), await listing(cup), await line(cup)].map(item => item.storeLogo)
      .concat((await order("shop-a")).logo);
    assert.deepEqual(await logos(), Array(6).fill(null), "no page");
    const [logo, cover] = [await picture("shop-a", 1, "waiting", "store-picture"), await picture("shop-a", 2, "waiting", "store-picture")];
    await admin("INSERT INTO souqak.store_handles VALUES ('cedar','shop-a')");
    await admin("INSERT INTO appearance_private.published_versions VALUES ('shop-a',1,$1)",
      [{ profile: { handle: "cedar", name: { ar: "أرز", en: "Cedar" }, logoFileId: logo, coverFileId: cover } }]);
    await admin("INSERT INTO appearance_private.live_versions VALUES ('shop-a',1,'cedar')");
    const card = async () => { const { logoFileId, coverFileId, verified } = good(await publicStores(guest, null)).stores[0]; return [logoFileId, coverFileId, verified]; };
    assert.deepEqual([await logos(), await card()], [Array(6).fill(null), [null, null, true]], "still in the scan");
    await admin("UPDATE souqak.files SET scan = 'clean' WHERE purpose = 'store-picture'");
    assert.deepEqual([await logos(), await card()], [Array(6).fill(address(logo)), [logo, cover, true]]);
    process.env.SOUQAK_PUBLIC_STORES = "0";
    assert.deepEqual(await logos(), Array(6).fill(null), "nobody could open it");
    process.env.SOUQAK_PUBLIC_STORES = "1";
    assert.equal(JSON.stringify([await lists(cup), await order("shop-a")]).includes("logoFileId"), false, "a page gets one word for it");
  });

  await t.test("a cancelled order never names the file of a logo that nobody can open", async () => {
    const another = await buy();
    const logo = (await one("SELECT id FROM souqak.files WHERE purpose = 'store-picture' AND position = 1")).id;
    const cancel = async merchantId => {
      const { revision } = good(await readOrder(person, another)).stores.find(part => part.merchantId === merchantId);
      const { order: cancelled } = good(await cancelOrder(person, another, { merchantId, revision }));
      assert.deepEqual(cancelled, good(await readOrder(person, another)), "the same words as a read order");
      return cancelled;
    };
    const logoOf = answer => answer.stores.find(part => part.merchantId === "shop-a").logo;
    process.env.SOUQAK_PUBLIC_STORES = "0";
    const closed = await cancel("shop-a");
    assert.deepEqual([logoOf(closed), JSON.stringify(closed).includes(logo)], [null, false], "the pages of the stores are closed");
    process.env.SOUQAK_PUBLIC_STORES = "1";
    assert.equal(logoOf(await cancel("shop-b")), address(logo));
  });

  await t.test("the store finds the goods by their SKU, and the shopper never reads it", async () => {
    const skus = async (who, store) => [(await listProducts(who)).value.items.find(item => item.slug === store + "-cup").sku,
      ...good(await readStoreOrder(who, id)).lines.map(item => item.sku)];
    assert.deepEqual(await skus(shopA, "shop-a"), ["CUP-1", "CUP-1"]);
    assert.deepEqual(await skus(shopB, "shop-b"), [null, "TEA-S", "TEA-M"]);
    assert.equal(good(await readStoreOrder(shopA, id)).paymentSimulated, true, "never taken for money");
    assert.doesNotMatch(JSON.stringify(good(await readOrder(person, id))), /sku|CUP-1|TEA-/i);
  });

  await t.test("a product that left the shop has no picture in an order", async () => {
    await admin("UPDATE souqak.products SET published = false WHERE id = $1", [cup]);
    const [bought] = (await order("shop-a")).lines;
    assert.deepEqual([bought.nameEn, bought.image], ["b", null]);
    assert.equal(good(await listProducts(shopA)).items.find(item => item.slug === cup).pictureId.slice(0, 2), "f-", "its own store still sees it");
    const { image, storeLogo, storeVerified } = await line(cup);
    assert.deepEqual([image, storeLogo, storeVerified], [null, null, null], "the basket too");
  });

  await t.test("the new functions are closed, but for the two that the shop asks", async () => {
    const names = ["store_verified", "shown_store_picture", "store_logo", "first_picture", "public_image", "public_labels", "order_lines_shown"];
    const rows = await admin(`SELECT p.proname AS name, has_function_privilege('sq_app', p.oid, 'EXECUTE') AS app,
        EXISTS (SELECT FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0) AS everybody
      FROM pg_proc p WHERE p.pronamespace = 'souqak'::regnamespace AND p.proname = ANY($1)`, [names]);
    assert.deepEqual(rows.map(row => row.name).sort(), names.toSorted());
    assert.deepEqual(rows.filter(row => row.everybody), []);
    assert.deepEqual(rows.filter(row => row.app).map(row => row.name).sort(), ["public_image", "public_labels"]);
    assert.equal((await one("SELECT to_regproc('souqak.teach') AS gone")).gone, null, "the tool of the migration is gone");
  });
});

// Without a database, which answers `stores: null` for an order that has no part. Only a store's own part has no `stores` at all.
test("an order without any part is still an order, so the buyer's list opens", () => {
  assert.deepEqual(shownOrder({ id: "ord-1", stores: null }), { id: "ord-1", stores: [] });
  assert.deepEqual(shownOrder({ id: "ord-1", lines: [{ quantity: 2, image: null }] }), { id: "ord-1", lines: [{ quantity: 2, image: null }] });
});
