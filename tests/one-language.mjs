// One language is enough for a name, from the form to the shop, on embedded PostgreSQL.
// Run with: node --test tests/one-language.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { inLanguage } from "../lib/catalog.ts";
import { readPublicSnapshot } from "../lib/persistent-catalog.ts";
import { publicProducts, searchCatalog } from "../lib/server/catalog-search.ts";
import { saveOptions } from "../lib/server/product-options.ts";
import { changeProduct, createProduct, listProducts } from "../lib/server/products.ts";
import { changeTerm, createTerm, listTerms } from "../lib/server/taxonomy.ts";
import { people, shops } from "./fixtures/product-options.mjs";

const good = answer => { assert.equal(answer.ok, true, JSON.stringify(answer)); return answer.value; };
const wrong = answer => { assert.equal(answer.code, "invalid", JSON.stringify(answer)); return answer.errors; };

test("one language is enough for a name", async t => {
  const { db, as, row, count } = await shops(t);
  const guest = (sql, values) => as(null, sql, values, "");
  const actor = (person, [merchantId, permissions] = people[person]) => ({ accountId: person, merchantId,
    memberships: [{ userId: person, merchantId, active: true, permissions }],
    query: (sql, values) => as(person, sql, values) });
  const owner = actor("owner"), other = actor("other");
  const term = async (who, input) => good(await createTerm(who, { status: "published", ...input }, randomUUID()));
  const words = { nameAr: "حذاء ركض", descriptionEn: "Light running shoe", priceMinor: 20000, currency: "SAR" };
  const product = async (who = owner, input = words) => good(await createProduct(who, input, randomUUID()));
  const publish = async (who, { id, revision }) => good(await changeProduct(who, id, "publish", revision));

  await t.test("a product keeps the language it was written in, and the other one stays empty", async () => {
    const made = await publish(owner, await product());
    const told = { nameAr: "حذاء ركض", nameEn: "", descriptionAr: "", descriptionEn: "Light running shoe" };
    for (const [name, text] of Object.entries(told)) assert.equal(made[name], text, name);
    assert.deepEqual(await row("SELECT name_en, description_ar FROM souqak.products WHERE id=$1", [made.id]),
      { name_en: "", description_ar: "" });
    // Every place the shop reads products from.
    const name = { ar: "حذاء ركض", en: "" };
    const snapshot = await readPublicSnapshot(sql => guest(sql));
    assert.deepEqual(snapshot.query(new URLSearchParams("q=running")).items.map(item => item.name), [name]);
    assert.deepEqual((await searchCatalog(guest, new URLSearchParams("q=ركض"))).items.map(item => item.name), [name]);
    assert.deepEqual((await publicProducts(guest, [made.slug])).map(item => item.name), [name]);
    assert.deepEqual([inLanguage(name, "ar"), inLanguage(name, "en")], ["حذاء ركض", "حذاء ركض"]);
    assert.equal((good(await listProducts(owner, { search: "حذاء" })).items).length, 1);
    // The other way round, by the same form.
    const turned = good(await changeProduct(owner, made.id, "edit", made.revision,
      { nameEn: "Running shoe", nameAr: " ", descriptionAr: "خفيف", priceMinor: 20000, currency: "SAR" }));
    assert.deepEqual([turned.nameAr, turned.nameEn, turned.descriptionAr, turned.descriptionEn], ["", "Running shoe", "خفيف", ""]);
  });

  await t.test("no language at all is refused by the server and by the database", async () => {
    const before = await count("souqak.products");
    assert.deepEqual(wrong(await createProduct(owner, { nameAr: " ", nameEn: "", priceMinor: 1, currency: "SAR" }, randomUUID())),
      { nameAr: "required", descriptionAr: "required" });
    // What is wrong with the one language is said there, and the empty one is not asked for.
    assert.deepEqual(wrong(await createProduct(owner, { ...words, nameAr: undefined, nameEn: "x".repeat(201) }, randomUUID())),
      { nameEn: "too_long" });
    for (const column of ["name", "description"]) await assert.rejects(
      db.query(`UPDATE souqak.products SET ${column}_ar=' ', ${column}_en=''`), new RegExp(`products_have_a_${column}`));
    assert.equal(await count("souqak.products"), before);
    assert.deepEqual(wrong(await createTerm(owner, { kind: "attribute", nameEn: " ", values: [{ nameAr: "" }] }, randomUUID())),
      { "values.0.nameAr": "required", nameAr: "required" });
    await term(owner, { kind: "tag", nameAr: "هدية" });
    await assert.rejects(db.query("UPDATE souqak.catalog_terms SET name_ar='ًٌ', name_en=''"), /catalog_terms_have_a_name/);
  });

  await t.test("categories, brands and values with one name each", async () => {
    const [shoes, bags] = [await term(owner, { kind: "category", nameAr: "أحذية" }), await term(owner, { kind: "category", nameAr: "حقائب" })];
    assert.deepEqual([shoes.nameAr, shoes.nameEn], ["أحذية", ""]);
    assert.match(shoes.slug, /^category-[0-9a-f]{10}$/);
    assert.notEqual(shoes.slug, bags.slug);
    // The same name is still the same name, however it is written, in the language it was given.
    assert.deepEqual(wrong(await createTerm(owner, { kind: "category", nameAr: "احذيه", nameEn: "Shoes" }, randomUUID())), { nameAr: "taken" });
    assert.deepEqual(good(await listTerms(owner, { kind: "category", q: "احذيه" })).items.map(found => found.id), [shoes.id]);
    // Another word is another address, and an English name brings a readable one.
    const edit = async (name, revision) => good(await changeTerm(owner, bags.id, "edit", revision, { kind: "category", status: "published", ...name }));
    const cases = await edit({ nameAr: "محافظ" }, bags.revision);
    assert.match(cases.slug, /^category-[0-9a-f]{10}$/);
    assert.notEqual(cases.slug, bags.slug);
    assert.equal((await edit({ nameAr: "محافظ", nameEn: "Wallets" }, cases.revision)).slug, "wallets");
    // The same for a value: the renamed one gets another address, the other one keeps its own.
    const shape = await term(owner, { kind: "attribute", nameAr: "القصة", values: [{ nameAr: "ضيق" }, { nameAr: "واسع" }] });
    const [tight, wide] = shape.values;
    const renamed = good(await changeTerm(owner, shape.id, "edit", shape.revision, { kind: "attribute", nameAr: "القصة",
      status: "published", values: [{ id: tight.id, nameAr: "ضَيِّق" }, { id: wide.id, nameAr: "فضفاض" }] })).values;
    assert.deepEqual([renamed[0].slug === tight.slug, renamed[1].slug === wide.slug], [true, false]);
    assert.match(renamed[1].slug, /^value-[0-9a-f]{10}$/);
    // The word on a product for its brand is the one that the brand has.
    const brand = await term(owner, { kind: "brand", nameAr: "نجمة" });
    const made = await product();
    good(await saveOptions(owner, made.id, "details", "0", { brandId: brand.id, categoryId: shoes.id }));
    assert.deepEqual(await row("SELECT brand, category FROM souqak.products WHERE id=$1", [made.id]), { brand: "نجمة", category: shoes.slug });
  });

  await t.test("specifications and warnings in one language", async () => {
    const made = await product();
    const details = {
      specifications: [{ labelAr: "الخامة", textEn: "Cotton" }, { groupEn: "Care", labelEn: "Washable", yes: true }],
      warnings: [{ titleEn: "Allergy", textAr: "يحتوي\nعلى الصوف" }],
    };
    const kept = good(await saveOptions(owner, made.id, "details", "0", details));
    const [cotton, wash] = kept.specifications;
    assert.deepEqual([cotton.groupAr, cotton.groupEn, cotton.labelAr, cotton.labelEn, cotton.textAr, cotton.textEn],
      [null, null, "الخامة", "", "", "Cotton"]);
    assert.deepEqual([wash.groupAr, wash.groupEn, wash.labelEn, wash.textAr, wash.yes], ["", "Care", "Washable", null, true]);
    assert.deepEqual(kept.warnings, [{ titleAr: "", titleEn: "Allergy", textAr: "يحتوي\nعلى الصوف", textEn: "" }]);
    assert.deepEqual(wrong(await saveOptions(owner, made.id, "details", "1", {
      specifications: [{ labelAr: "أ" }, { textAr: "أ" }, { labelAr: "أ", yes: true, textEn: "b" }], warnings: [{ titleAr: "أ" }] })),
    { "specifications.0.textAr": "required", "specifications.1.labelAr": "required", "specifications.2.yes": "not_supported",
      "warnings.0.textAr": "required" });
  });

  await t.test("the same Latin word is one address, whichever box it was typed in", async () => {
    const address = async (ar, en) => (await row("SELECT souqak.address_of($1,$2,$3) AS is", [ar, en, "value"])).is;
    for (const word of ["XL", "100", "T-shirt 2"]) assert.equal(await address(word, ""), await address("", word), word);
    assert.equal(await address("XL", null), "xl");
    const mixed = await Promise.all([address("قطن 100", ""), address("صوف 100", ""), address("", "100")]);
    assert.equal(new Set(mixed).size, 3, "cotton 100, wool 100 and 100 are three choices");
    assert.equal(await address("XL", "Large"), "large", "an English name always decides");
    // Both in one list: two choices with an address each, never an error.
    const sizes = await term(owner, { kind: "attribute", nameAr: "القياس", values: [{ nameAr: "XL" }, { nameEn: "XL" }] });
    assert.deepEqual(sizes.values.map(value => value.slug), ["xl", "xl-2"]);
  });

  await t.test("the filters of the shop join equal names only, and a choice reads as a whole", async () => {
    const sell = async (who, colours, sizes) => {
      const colour = await term(who, { kind: "attribute", nameAr: "اللون", ...colours[0] , values: colours.slice(1) });
      const size = await term(who, { kind: "attribute", nameAr: "المقاس", values: sizes });
      const made = await publish(who, await product(who));
      const saved = good(await saveOptions(who, made.id, "options", "0", { options: [colour.id, size.id], combinations: colour.values.map(
        (one, n) => ({ valueIds: [one.id, size.values[n % size.values.length].id], priceMinor: 100 })) }));
      return { colour, saved };
    };
    const first = await sell(owner, [{}, { nameAr: "أحمر" }, { nameAr: "أزرق" }], [{ nameEn: "XL" }]);
    const second = await sell(other, [{}, { nameAr: "احمر" }, { nameAr: "أخضر" }], [{ nameEn: "XL" }]);
    assert.equal(first.colour.slug, second.colour.slug);
    const { specs } = await searchCatalog(guest, new URLSearchParams());
    const colours = specs.find(({ attribute }) => attribute === first.colour.slug);
    assert.deepEqual([colours.ar, colours.en], ["اللون", ""]);
    // Red of both stores is one choice with two products. Blue and green are not red.
    assert.deepEqual(colours.values.map(({ ar, count }) => [ar.replace("ا", "أ"), count]).sort(), [["أحمر", 2], ["أخضر", 1], ["أزرق", 1]]);
    const red = colours.values.find(({ count }) => count === 2).value;
    assert.equal((await searchCatalog(guest, new URLSearchParams([["spec", `${colours.attribute}:${red}`]]))).total, 2);
    // Half a choice is no choice: a size written in English stands beside the Arabic colour.
    const label = first.saved.combinations[0];
    assert.deepEqual([label.labelAr, label.labelEn], ["أحمر، XL", "أحمر, XL"]);
    // Nobody wrote this one in English, so nothing stands there.
    const plain = await term(owner, { kind: "attribute", nameAr: "الشكل", values: [{ nameAr: "دائري" }] });
    const made = await product();
    const only = good(await saveOptions(owner, made.id, "options", "0",
      { options: [plain.id], combinations: [{ valueIds: [plain.values[0].id], priceMinor: 100 }] })).combinations[0];
    assert.deepEqual([only.labelAr, only.labelEn], ["دائري", ""]);
    // A store that wrote the English name too does not lose it beside one that did not.
    const thread = { nameAr: "قطن", nameEn: "Cotton" };
    const cotton = await term(other, { kind: "attribute", nameAr: "الخامة", nameEn: "Fabric", values: [thread] });
    const silent = await term(owner, { kind: "attribute", nameEn: "Fabric", values: [{ nameEn: "Cotton" }] });
    for (const [who, attribute] of [[other, cotton], [owner, silent]]) {
      const sold = await publish(who, await product(who));
      good(await saveOptions(who, sold.id, "details", "0",
        { specifications: [{ attributeId: attribute.id, valueId: attribute.values[0].id }] }));
    }
    const fabric = (await searchCatalog(guest, new URLSearchParams())).specs.find(({ attribute }) => attribute === "fabric");
    assert.deepEqual([fabric.ar, fabric.en, fabric.values], ["الخامة", "Fabric", [{ value: "cotton", ar: "قطن", en: "Cotton", count: 2 }]]);
  });
});
