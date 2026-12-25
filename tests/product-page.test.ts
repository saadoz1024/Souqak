// The product page without a browser: what can be chosen, what it costs, what is sent and its words.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  basketWords, choiceWords, compareRows, firstPick, heartWords, inWords, most, named, noDetails, offerOf, openValues, percentOff, pick, readCompared, setHeart, sharePlaces,
  specificationGroups, starFills, storeOf, textBlocks, valuePrices, whyNot, type Details, type HeartProblem,
} from "../lib/product-page.ts";
import { component } from "./fixtures/draw.ts";

const arabic = /[\u0600-\u06ff]/;
const value = (id: string) => ({ id, nameAr: "قيمة " + id, nameEn: id, colour: null });
const sold = (id: string, valueIds: string[], priceMinor: number, more = {}) => ({ id, valueIds, priceMinor, originalPriceMinor: priceMinor, soldOut: false, ...more });
const shirt: Details = {
  ...noDetails,
  options: [{ slug: "colour", nameAr: "اللون", nameEn: "Colour", values: [value("blue"), value("red"), value("grey")] },
    { slug: "size", nameAr: "المقاس", nameEn: "Size", values: [value("s"), value("m")] }],
  combinations: [sold("blue-m", ["blue", "m"], 9000, { soldOut: true }), sold("blue-s", ["blue", "s"], 10000, { originalPriceMinor: 12500 }),
    sold("red-m", ["red", "m"], 15000), sold("grey-s", ["grey", "s"], 9000, { soldOut: true })],
};
const none: Details = { ...shirt, soldOut: true, combinations: shirt.combinations.map(one => ({ ...one, soldOut: true })) };
const listed = { priceHalalas: 9900, originalHalalas: 11000 };
const account = (init?: RequestInit) => new Headers(init?.headers).get("x-souqak-account");

test("what is sold out can be seen and never chosen", () => {
  const blue = { colour: "blue", size: "s" };
  assert.deepEqual([...openValues(shirt, blue, "colour")].sort(), ["blue", "red"], "grey has nothing left");
  assert.deepEqual([...openValues(shirt, blue, "size")], ["s"], "blue has no m left");
  assert.equal(pick(shirt, blue, "size", "m"), blue);
  assert.equal(pick(shirt, blue, "colour", "grey"), blue);
  assert.equal(pick(shirt, blue, "size", "unknown"), blue);
  assert.equal(pick(shirt, blue, "unknown", "s"), blue);
});

test("everything for sale can be reached, and no other size is chosen for the person", () => {
  const red = pick(shirt, { colour: "blue", size: "s" }, "colour", "red");
  assert.deepEqual(red, { colour: "red" }, "red has no s, so the size is asked again");
  assert.equal(offerOf(listed, shirt, red).optionId, null);
  for (const from of [{}, { colour: "blue", size: "s" }, { colour: "red", size: "m" }]) {
    for (const { id, valueIds, soldOut } of shirt.combinations) {
      const chosen = pick(shirt, pick(shirt, from, "colour", valueIds[0]!), "size", valueIds[1]!);
      assert.equal(offerOf(listed, shirt, chosen).optionId === id, !soldOut, id);
    }
  }
  assert.deepEqual(pick(shirt, { size: "m" }, "colour", "red"), { colour: "red", size: "m" }, "what still fits stays");
});

test("the page opens with something that can be bought, or with what the address names", () => {
  assert.deepEqual(firstPick(shirt), { colour: "blue", size: "s" });
  assert.deepEqual(firstPick(shirt, "red-m"), { colour: "red", size: "m" });
  assert.deepEqual(firstPick(shirt, "nobody"), { colour: "blue", size: "s" });
  assert.deepEqual(firstPick(shirt, "blue-m"), { colour: "blue" }, "sold out since then: the size is asked, not replaced");
  assert.deepEqual(firstPick(none), {});
  assert.deepEqual([choiceWords(shirt, firstPick(shirt), "en"), choiceWords(shirt, { size: "m" }, "ar"), choiceWords(noDetails, {}, "en")], ["blue, s", "قيمة m", ""]);
  assert.deepEqual(firstPick(noDetails), {});
});

test("the price and the old price follow the choice", () => {
  assert.deepEqual(offerOf(listed, noDetails, {}), { state: "ready", optionId: null, missing: [], priceMinor: 9900, originalMinor: 11000, from: false });
  assert.deepEqual(offerOf(listed, shirt, { colour: "blue", size: "s" }), { state: "ready", optionId: "blue-s", missing: [], priceMinor: 10000, originalMinor: 12500, from: false });
  assert.deepEqual(offerOf(listed, shirt, { colour: "red" }), { state: "choose", optionId: null, missing: ["size"], priceMinor: 15000, originalMinor: 15000, from: false });
  assert.deepEqual(offerOf(listed, shirt, {}), { state: "choose", optionId: null, missing: ["colour", "size"], priceMinor: 10000, originalMinor: 12500, from: true }, "the lowest that can be bought, not the sold-out 9000");
  assert.deepEqual([...valuePrices(shirt, { colour: "blue", size: "s" }, "colour")], [], "red has no s: its price is not known yet");
  const both = { ...shirt, combinations: [...shirt.combinations, sold("red-s", ["red", "s"], 15000)] };
  assert.deepEqual([...valuePrices(both, { colour: "blue", size: "s" }, "colour")], [["blue", 10000], ["red", 15000]]);
  assert.deepEqual([...valuePrices({ ...both, combinations: both.combinations.map(one => ({ ...one, priceMinor: 500 })) }, { colour: "blue", size: "s" }, "colour")], [], "the same price is not repeated on every value");
  assert.deepEqual([percentOff(80, 100), percentOff(100, 100), percentOff(100, 80), percentOff(9900, 9901)], [20, 0, 0, 0]);
});

test("a product that is sold out has no choice to put in the basket", () => {
  for (const picked of [{}, { colour: "blue", size: "s" }]) assert.deepEqual(offerOf(listed, none, picked), { state: "sold_out", optionId: null, missing: [], priceMinor: 9900, originalMinor: 11000, from: false });
  assert.equal(offerOf(listed, { ...noDetails, soldOut: true }, {}).state, "sold_out");
  assert.equal(offerOf(listed, shirt, { colour: "blue", size: "m" }).optionId, null);
  assert.equal(offerOf(listed, shirt, { colour: "blue", size: "m" }).state, "sold_out");
});

test("the reason beside the button is the first thing to do", () => {
  const ask = (details: Details, picked: Record<string, string>, visitor: "closed" | "out" | "in", inBasket = 0) => whyNot({ offer: offerOf(listed, details, picked), details, visitor, inBasket }, "en");
  const blue = { colour: "blue", size: "s" };
  assert.equal(ask(shirt, blue, "in"), null);
  assert.equal(ask(noDetails, {}, "out"), null, "a guest's basket keeps a product without options");
  assert.equal(ask(noDetails, {}, "closed"), null);
  assert.match(ask(shirt, { colour: "red" }, "in")!, /^Choose first: Size\.$/);
  assert.match(ask(shirt, {}, "out")!, /^Choose first: Colour, Size\.$/);
  assert.match(ask(shirt, blue, "out")!, /Sign in/);
  assert.match(ask(shirt, blue, "closed")!, /cannot be ordered here/);
  assert.match(ask(none, {}, "out")!, /Out of stock/);
  assert.equal(ask(shirt, blue, "in", most - 1), null);
  assert.match(ask(shirt, blue, "in", most)!, /99/);
});

test("the heart names its account and shows only what the server said", async () => {
  const sent: [string, RequestInit | undefined][] = [];
  const answers = (...given: (() => Response)[]) => async (path: string, init?: RequestInit) => { sent.push([path, init]); return given[sent.length - 1]!(); };
  const heart = (...given: (() => Response)[]) => { sent.length = 0; return setHeart("me", "chair", true, answers(...given)); };
  const lost = () => { throw TypeError("offline"); };
  const basket = (items: object[]) => () => Response.json({ result: { revision: "3", items } });
  const saved = { slug: "chair", saved: true, quantity: null };

  assert.deepEqual(await heart(() => Response.json({ result: {} })), { saved: true });
  assert.equal(sent[0]![0], "/api/account/saved");
  assert.equal(account(sent[0]![1]), "me");
  assert.deepEqual(JSON.parse(sent[0]![1]!.body as string), { slug: "chair", saved: true });
  assert.deepEqual(await heart(() => Response.json({ error: "missing" }, { status: 404 })), { problem: "missing" });
  assert.equal(sent.length, 1, "a clear answer needs no second look");

  assert.deepEqual(await heart(lost, basket([saved])), { saved: true }, "it was saved, only the answer was lost");
  assert.deepEqual([sent[1]![0], account(sent[1]![1])], ["/api/shopper/basket", "me"]);
  assert.deepEqual(await heart(lost, basket([{ ...saved, saved: false }, { ...saved, slug: "table" }])), { problem: "failed" });
  assert.deepEqual(await heart(lost, lost), { problem: "unconfirmed" });
  assert.deepEqual(await heart(() => new Response("<html>"), lost), { problem: "unconfirmed" }, "a page from somebody else saved nothing that we know of");
  assert.deepEqual(await heart(() => Response.json({}), lost), { problem: "unconfirmed" });
  assert.deepEqual(await heart(lost, () => Response.json({ error: "other_account" }, { status: 409 })), { problem: "other_account" });
});

test("a product for the comparison is gone, failed or whole, never half", async () => {
  const chair = { slug: "chair", priceHalalas: 100 }, details = { ...noDetails, soldOut: true };
  const ask = (list: () => Response, told: () => Response) => readCompared("chair", async path => path.startsWith("/api/catalog/products?slug=chair") ? list() : path === "/api/catalog/options/chair" ? told() : assert.fail(path));
  const fine = (result: unknown) => () => Response.json({ result }), broken = () => new Response("", { status: 503 });
  assert.deepEqual(await ask(fine([chair]), fine(details)), { product: chair, details });
  assert.deepEqual(await ask(fine([]), () => Response.json({ error: "missing" }, { status: 404 })), { problem: "gone" });
  assert.deepEqual(await ask(fine([]), fine(details)), { problem: "gone" });
  assert.deepEqual(await ask(broken, fine(details)), { problem: "failed" });
  assert.deepEqual(await ask(fine([chair]), broken), { problem: "failed" });
  assert.deepEqual(await ask(fine([chair]), fine({})), { problem: "failed" });
  assert.deepEqual(await ask(fine([chair]), () => new Response(null, { status: 404 })), { problem: "failed" }, "an address that does not answer is not a product that left");
});

test("the texts of a store keep their lines, and nothing it left out is filled in", () => {
  assert.deepEqual(textBlocks("Keep dry.\r\n\n- No water\n-  No fire\nSee the box.\n- Again"), [{ text: "Keep dry." }, { list: ["No water", "No fire"] }, { text: "See the box." }, { list: ["Again"] }]);
  assert.deepEqual(textBlocks("-5 degrees"), [{ text: "-5 degrees" }]);
  assert.deepEqual(textBlocks("  \n "), []);
  assert.equal(noDetails.warnings, null, "without an answer the page must not say that there are no warnings");

  const line = (group: string | null, label: string, more: object) => ({ groupAr: group && "مجموعة " + group, groupEn: group, labelAr: "وصف " + label, labelEn: label, textAr: null, textEn: null, yes: null, ...more });
  const text = (words: string) => ({ textAr: "نص " + words, textEn: words });
  const phone = { details: { ...noDetails, specifications: [line("Screen", "Size", text("6 in")), line(null, "Warranty", { yes: true }), line("Battery", "Size", text("5000")), line("Screen", "Colour", text("Black")), line("Screen", "Colour", text("White"))] } };
  const radio = { details: { ...noDetails, specifications: [line("Other", "Warranty", { yes: false }), line("Other", "Weight", text("1 kg"))] } };
  assert.deepEqual(specificationGroups(phone.details.specifications, "en"), [
    { name: "Screen", lines: [{ label: "Size", text: "6 in", yes: null }, { label: "Colour", text: "Black", yes: null }, { label: "Colour", text: "White", yes: null }] },
    { name: null, lines: [{ label: "Warranty", text: "Yes", yes: true }] }, { name: "Battery", lines: [{ label: "Size", text: "5000", yes: null }] }]);
  assert.deepEqual(specificationGroups(radio.details.specifications, "ar")[0], { name: "مجموعة Other", lines: [{ label: "وصف Warranty", text: "لا", yes: false }, { label: "وصف Weight", text: "نص 1 kg", yes: null }] });
  assert.deepEqual(compareRows([phone, radio, { details: noDetails }], "en"), [
    { label: "Screen: Size", cells: ["6 in", null, null] }, { label: "Warranty", cells: ["Yes", "No", null] }, { label: "Battery: Size", cells: ["5000", null, null] },
    { label: "Colour", cells: ["Black, White", null, null] }, { label: "Weight", cells: [null, "1 kg", null] }]);
  assert.deepEqual(compareRows([{ details: noDetails }], "en"), []);
});

test("what a store wrote in one language is shown in both", () => {
  assert.deepEqual([inWords({ ar: "", en: "Lamp" }, "ar"), inWords({ ar: "مصباح", en: "" }, "en")], ["Lamp", "مصباح"]);
  assert.deepEqual([inWords({ ar: "مصباح", en: "Lamp" }, "ar"), inWords({ ar: "مصباح", en: "Lamp" }, "en")], ["مصباح", "Lamp"]);
  assert.equal(inWords({ ar: null, en: "" }, "ar") + inWords({ ar: "", en: null }, "ar"), "", "nothing written stays empty");
  assert.equal(named({ nameAr: "", nameEn: "Red" }, "ar"), "Red");
  const line = (groupAr: string, textAr: string) => ({ groupAr, groupEn: "", labelAr: "الحجم", labelEn: "", textAr, textEn: "", yes: null });
  const specifications = [line("الشاشة", "6 بوصات"), line("البطارية", "5000")];
  assert.deepEqual(specificationGroups(specifications, "en"), [
    { name: "الشاشة", lines: [{ label: "الحجم", text: "6 بوصات", yes: null }] }, { name: "البطارية", lines: [{ label: "الحجم", text: "5000", yes: null }] }]);
  // Two groups without an English name are still two groups.
  assert.deepEqual(compareRows([{ details: { ...noDetails, specifications } }], "en"), [
    { label: "الشاشة: الحجم", cells: ["6 بوصات"] }, { label: "البطارية: الحجم", cells: ["5000"] }]);
  assert.equal(specificationGroups([line("", "6 بوصات")], "ar")[0]!.name, null, "a group without a name is no group");
});

test("the page of a product written in one language has no empty place for readers of the other", async () => {
  const { ProductPage } = await component("store/product-page");
  for (const [written, lang] of [["en", "ar"], ["ar", "en"]] as const) {
    const ar = (words: string) => written === "ar" ? words : "", en = (words: string) => written === "en" ? words : "";
    const details: Details = {
      soldOut: false, options: [{ slug: "colour", nameAr: ar("one-option"), nameEn: en("one-option"), values: [{ id: "red", nameAr: ar("one-value"), nameEn: en("one-value"), colour: null }] }],
      combinations: [sold("red", ["red"], 100)],
      specifications: [{ groupAr: ar("one-group"), groupEn: en("one-group"), labelAr: ar("one-label"), labelEn: en("one-label"), textAr: ar("one-text"), textEn: en("one-text"), yes: null }],
      warnings: [{ titleAr: ar("one-title"), titleEn: en("one-title"), textAr: ar("one-warning"), textEn: en("one-warning") }],
    };
    const product = { slug: "cup", name: { ar: ar("one-name"), en: en("one-name") }, description: { ar: ar("one-description"), en: en("one-description") },
      category: "home", brand: "Brand", priceHalalas: 100, originalHalalas: 100, image: "", rating: 0, store: "shop" };
    const html = renderToStaticMarkup(createElement(ProductPage, { lang, product, details, wanted: null, products: [product], gallery: [], pictures: {}, categories: [], visitor: "out", owner: null, first: null })) as string;
    for (const place of [/<h1[^>]*>one-name</, /<legend>one-option</, /<span>one-value</, /<p>one-description</, /<h2>one-group</, /<table aria-label="one-group"/, /<th scope="row">one-label</,
      /<bdi>one-text</, /<summary><h2>one-title</, /<p>one-warning</]) assert.match(html, place, `written in ${written}, read in ${lang}`);
  }
});

test("a specification that one store named in one language and another in both is one row", () => {
  const line = (labelAr: string, labelEn: string, text: string, groupAr = "", groupEn = "") => ({ groupAr, groupEn, labelAr, labelEn, textAr: text, textEn: text, yes: null });
  const rows = (lang: "ar" | "en", ...products: ReturnType<typeof line>[][]) => compareRows(products.map(specifications => ({ details: { ...noDetails, specifications } })), lang).map(({ label, cells }) => [label, ...cells]);
  const both = [line("المادة", "Material", "cotton")], english = [line("", "material", "wool")], arabic = [line("المادة", "", "linen")];
  for (const [lang, label] of [["ar", "المادة"], ["en", "Material"]] as const) {
    assert.deepEqual(rows(lang, both, english, arabic), [[label, "cotton", "wool", "linen"]], lang);
    assert.deepEqual(rows(lang, english, arabic, both), [[label, "wool", "linen", "cotton"]], "the reader's own word, whoever comes first");
    assert.deepEqual(rows(lang, english, arabic), [["material", "wool", null], ["المادة", null, "linen"]], "nobody said that these two are one");
  }
  const size = [line("الحجم", "Size", "6 in")], volume = [line("الحجم", "Volume", "5 l")], either = [line("الحجم", "", "big")];
  assert.deepEqual(rows("en", size, volume, either), [["Size", "6 in", null, null], ["Volume", null, "5 l", null], ["الحجم", null, null, "big"]], "a word that fits two names is not guessed");
  const phone = [line("الحجم", "Size", "6 in", "الشاشة", "Screen"), line("", "Size", "5000", "البطارية", "Battery")], tablet = [line("الحجم", "", "9 in", "الشاشة", "")];
  assert.deepEqual(rows("en", phone, tablet), [["Screen: Size", "6 in", "9 in"], ["Battery: Size", "5000", null]], "the same for the name of a group");
});

test("a shared link arrives whole, and only where a page can send one", () => {
  const url = "https://souqak.example/product/chair", words = "كرسي & طاولة 50%";
  for (const [place, { address }] of Object.entries(sharePlaces)) {
    if (place === "instagram" || place === "messenger") { assert.equal(address, null, place); continue; }
    const { protocol, searchParams } = new URL(address!(url, words));
    assert.equal(protocol, "https:");
    const sent = [...searchParams.values()].join(" ");
    assert.ok(sent.includes(url), place);
    if (place === "whatsapp" || place === "x") assert.ok(sent.includes(words), place);
  }
});

test("the store has its name in the reader's language, or none", () => {
  const product = { slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "", en: "" }, category: "home", brand: "", priceHalalas: 100, originalHalalas: 100, image: "", rating: 0, store: "noor-label" };
  const named = { ...product, storeAr: "متجر النور", storeEn: "Al Noor" };
  assert.deepEqual([storeOf(named, "ar"), storeOf(named, "en")], ["متجر النور", "Al Noor"]);
  assert.equal(storeOf(product, "en"), null, "a short label is not a name");
});

test("the stars never show more than the number", () => {
  assert.deepEqual([4.5, 4.9, 5, 0.4, 3].map(starFills), [[1, 1, 1, 1, 0.5], [1, 1, 1, 1, 0.5], [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [1, 1, 1, 0, 0]]);
});

test("every state has its own words in both languages", () => {
  const problems: HeartProblem[] = ["signed_out", "other_account", "denied", "missing", "full", "failed", "unconfirmed"];
  const blue = { colour: "blue", size: "s" };
  for (const lang of ["ar", "en"] as const) {
    const reason = (details: Details, picked: Record<string, string>, visitor: "closed" | "out" | "in", inBasket = 0) => whyNot({ offer: offerOf(listed, details, picked), details, visitor, inBasket }, lang)!;
    const all = [...problems.map(problem => heartWords(problem, lang)), basketWords("choose_option", lang), basketWords("stale", lang), reason(none, {}, "in"), reason(shirt, {}, "in"), reason(shirt, blue, "out"), reason(shirt, blue, "closed"), reason(shirt, blue, "in", most)];
    assert.equal(new Set(all).size, all.length);
    for (const words of all) assert.equal(arabic.test(words), lang === "ar", words);
  }
});
