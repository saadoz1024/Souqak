import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { cities, cityKey, cityName, citySpellings, foldCity, searchCities } from "../lib/cities.ts";

test("one spelling belongs to one city", () => {
  const owners = new Map<string, string>();
  for (const city of cities) for (const spelling of citySpellings(city)) {
    assert.equal(owners.get(spelling), undefined, `"${spelling}" is in ${owners.get(spelling)} and in ${city.key}`);
    assert.ok(spelling, `${city.key} has an empty spelling`);
    owners.set(spelling, city.key);
  }
  for (const { key } of cities) assert.equal(foldCity(key), key, "a key is written as it is compared");
});

test("Riyadh is one place in both languages, however it is typed", () => {
  for (const typed of ["الرياض", "Riyadh", "RIYADH", "  ar-riyadh ", "الرّيــاض"])
    assert.equal(cityKey(typed), "riyadh", typed);
  for (const [one, other] of [["Mecca", "مكة المكرمة"], ["Medina", "المدينه المنوره"], ["Al-Khobar", "الخبر"], ["Ta'if", "الطائف"],
    ["Ha’il", "حائل"], ["Hofuf", "الاحساء"], ["Buraidah", "بريدة"], ["Al-Majma'ah", "المجمعة"], ["Jizan", "جازان"]] as const)
    assert.equal(cityKey(one), cityKey(other), `${one} and ${other}`);
  assert.notEqual(cityKey("Dhahran"), cityKey("Dammam"));
  assert.notEqual(cityKey("Buraydah"), cityKey("Unayzah"));
});

test("a town that is not in the list is compared as it was typed", () => {
  assert.equal(cityKey("  ثادِق "), cityKey("ثادق"));
  assert.notEqual(cityKey("ثادق"), cityKey("Thadiq"));
  assert.equal(cityName("ثادق", "en"), "ثادق");
  assert.equal(cityKey(""), "");
});

test("a page shows a known city in its own language", () => {
  assert.equal(cityName("Riyadh", "ar"), "الرياض");
  assert.equal(cityName("الخبر", "en"), "Khobar");
  assert.equal(cityName("al-khobar", "en"), "Khobar");
});

test("typing finds a city in either language, the beginning of a name first", () => {
  assert.equal(searchCities("").length, cities.length);
  assert.equal(searchCities("رياض")[0]!.key, "riyadh");
  assert.equal(searchCities("riy")[0]!.key, "riyadh");
  assert.equal(searchCities("kharj")[0]!.key, "kharj");
  assert.ok(searchCities("kh").slice(0, 3).some(({ key }) => key === "khobar"));
  // Names that only hold the text come after the names that begin with it.
  const found = searchCities("ha").map(({ key }) => key);
  assert.ok(found.indexOf("hail") < found.indexOf("dhahran"));
  assert.deepEqual(searchCities("zzz"), []);
});

test("the database compares cities by the same list", () => {
  const folder = new URL("../db/migrations/", import.meta.url);
  const written = readdirSync(folder).sort().map(name => readFileSync(new URL(name, folder), "utf8"))
    .filter(sql => /FUNCTION souqak\.city_key\(/.test(sql)).at(-1);
  assert.ok(written, "no migration writes souqak.city_key");
  const list = /FUNCTION souqak\.city_key\([\s\S]*?'(\{[\s\S]*?\})'::jsonb/.exec(written);
  assert.ok(list, "the list of souqak.city_key was not found");
  const expected = Object.fromEntries(cities.flatMap(city =>
    citySpellings(city).filter(spelling => spelling !== city.key).map(spelling => [spelling, city.key])));
  assert.deepEqual(JSON.parse(list[1]!), expected);
});
