// The city by its key, shipping switched off and one price for all places, on embedded PostgreSQL.
// Run with: node --test tests/city-by-key.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { cities, cityKey, citySpellings } from "../lib/cities.ts";
import { addSetting, readSettings, saveSetting } from "../lib/server/store-settings.ts";
import { openDatabase } from "./fixtures/settings-database.mjs";

const people = { owner: ["shop-a", ["vendor.store.read", "vendor.shipping.write"]], reader: ["shop-a", ["vendor.store.read"]] };
const folder = new URL("../db/migrations/", import.meta.url);
const files = await Promise.all((await readdir(folder)).filter(name => name.endsWith(".sql")).map(name => readFile(new URL(name, folder), "utf8")));
const migration = files.find(sql => sql.includes("CREATE FUNCTION souqak.city_key("));

test("one city is one place, and a store decides whether and for how much it sends", async t => {
  const { db, as, member } = await openDatabase(people);
  t.after(() => db.close());
  const owner = member("owner");
  const good = result => { assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const zone = async (city, priceMinor, active = true) => good(await addSetting(owner, "zone", randomUUID(), { country: "SA", city, priceMinor, active }));
  const options = async (city, { grams = 500, subtotal = 10000 } = {}) =>
    (await db.query("SELECT souqak.shipping_options('shop-a','SA',$1,$2,$3) AS found", [city, grams, subtotal])).rows[0].found
      .map(one => [one.name?.en ?? null, one.priceMinor]);
  const quote = async (city, service = "standard") => (await db.query("SELECT * FROM souqak.delivery_quote('shop-a',$1,$2::jsonb)",
    [service, JSON.stringify({ country: "SA", city })])).rows.map(row => Number(row.price_minor));
  const withBasket = async (city, subtotal = 10000) => (await db.query(
    "SELECT * FROM souqak.delivery_quote('shop-a','standard',$1::jsonb,$2,500)", [JSON.stringify({ country: "SA", city }), subtotal])).rows
    .map(row => Number(row.price_minor));
  const ready = async () => (await db.query("SELECT service_private.shipping_ready('shop-a') AS ready")).rows[0].ready;
  const save = async (given, who = "owner") => (await as(who, "shop-a",
    "SELECT souqak.save_setting('shop-a','shipping','shop-a',(SELECT $1::bigint),$2::jsonb) AS saved",
    [(await readSettings(owner, "shipping")).value.rows[0]?.revision ?? "0", JSON.stringify(given)])).rows[0].saved;

  await t.test("the database and the page give every spelling the same key", async () => {
    const typed = [...cities.flatMap(city => [city.name.ar, city.name.en, ...city.also, ...citySpellings(city)]),
      " AR-RIYADH ", "الرِّياض", "Ta'if", "Ha’il", "ثادق", "Thadiq", ""];
    const { rows } = await db.query("SELECT souqak.city_key(t) AS key FROM unnest($1::text[]) WITH ORDINALITY AS u(t, n) ORDER BY n", [typed]);
    assert.deepEqual(rows.map(({ key }) => key), typed.map(cityKey));
  });

  await t.test("a zone for الرياض holds for an address in Riyadh, and the city comes before the country", async () => {
    await zone("الرياض", 1500);
    await zone(null, 3000);
    for (const city of ["Riyadh", "RIYADH", "ar-riyadh", "الرِّياض "]) {
      assert.deepEqual(await options(city), [[null, 1500]], city);
      assert.deepEqual(await quote(city), [1500], city);
      assert.deepEqual(await withBasket(city), [1500], city);
    }
    assert.deepEqual(await options("Jeddah"), [[null, 3000]]);
    assert.deepEqual((await addSetting(owner, "zone", randomUUID(), { country: "SA", city: "Riyadh", priceMinor: 900 })).errors, { city: "duplicate" });
    assert.equal(await ready(), true, "a store that never saved its shipping sends");
  });

  await t.test("the app from before this file saves as it did", async () => {
    const saved = good(await saveSetting(owner, "shipping", "shop-a", "0", { freeFromMinor: 50000, maxGrams: 2000, daysFrom: 1, daysTo: 3 }));
    assert.equal(saved.freeFromMinor, 50000);
    assert.deepEqual((await db.query("SELECT enabled, pricing, flat_minor FROM souqak.store_shipping")).rows,
      [{ enabled: true, pricing: "zone", flat_minor: null }]);
    assert.deepEqual(await withBasket("Riyadh", 50000), [0], "free from an amount");
  });

  await t.test("one price holds in every zone, and a company with its own price keeps it", async () => {
    await assert.rejects(save({ pricing: "flat" }), /store_shipping_flat_price/, "one price needs its amount");
    assert.equal((await save({ pricing: "flat", flat_minor: 2200 })).outcome, "ok");
    for (const city of ["Riyadh", "Jeddah"]) {
      assert.deepEqual(await options(city), [[null, 2200]], city);
      assert.deepEqual(await quote(city), [2200], city);
      assert.deepEqual(await withBasket(city), [2200], city);
    }
    assert.deepEqual(await withBasket("Riyadh", 50000), [0], "free from an amount still holds");
    assert.deepEqual(await quote("Riyadh", "express"), [599], "the fast service keeps its price");
    good(await addSetting(owner, "carrier", randomUUID(), { company: "custom", nameEn: "Own price", active: true, pricing: "flat", flatMinor: 900 }));
    good(await addSetting(owner, "carrier", randomUUID(), { company: "custom", nameEn: "By zone", active: true }));
    assert.deepEqual(await options("Riyadh"), [["Own price", 900], ["By zone", 2200]]);
    assert.equal((await save({ pricing: "zone" })).outcome, "ok");
    assert.deepEqual(await options("Riyadh"), [["Own price", 900], ["By zone", 1500]]);
  });

  await t.test("shipping that is off offers nothing anywhere, and the store is not ready to open", async () => {
    assert.equal((await save({ enabled: false }, "reader")).outcome, "denied");
    assert.equal((await save({ enabled: false })).outcome, "ok");
    for (const city of ["Riyadh", "Jeddah"]) {
      assert.deepEqual(await options(city), []);
      assert.deepEqual(await quote(city), []);
      assert.deepEqual(await quote(city, "express"), []);
      assert.deepEqual(await withBasket(city), []);
    }
    assert.equal(await ready(), false);
    assert.equal((await save({ enabled: true })).outcome, "ok");
    assert.deepEqual(await quote("Riyadh"), [1500]);
    assert.equal(await ready(), true);
  });

  await t.test("a store that has one city twice stops the file, and nothing is deleted", async () => {
    const check = /DO \$\$[\s\S]*?END\s*\$\$;/.exec(migration)[0];
    await db.exec(check);
    await db.exec("DROP INDEX souqak.store_zones_one_per_place");
    await db.exec(`INSERT INTO souqak.store_zones (id, merchant_id, revision, created_at, updated_at, country, city, price_minor)
      VALUES ('second-riyadh', 'shop-a', 1, now(), now(), 'SA', 'Riyadh', 1)`);
    await assert.rejects(db.exec(check), /1 shipping zones are in one store twice/);
    assert.equal((await db.query("SELECT 1 FROM souqak.store_zones")).rows.length, 3);
  });
});
