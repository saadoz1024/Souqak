// What a supplier and a factory tell others about themselves: what stands in the boxes, what is sent, and the owner's yes to be listed.
// The page's code talks to the real route with its real rules. Only the database is played here: it answers what the three functions of
// db/migrations/2027-01-01-business-profile.sql answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  added, agreeToList, categories, firstWrong, formOf, labelOf, mostItems, mostLetters, needed, readForm, saveProfile, separates, stopListing, wholeOf, wrongOf,
  type BusinessProfile, type Changes, type Form, type Label, type Side,
} from "../lib/business-settings.ts";
import { businessProfile } from "../lib/server/business-profile.ts";
import type { App } from "../lib/server/request.ts";

type Fields = BusinessProfile["fields"];
const own = { account: "person-1", store: "shop-1" }, origin = "https://souqak.invalid", langs = ["ar", "en"] as const, sides = ["supplier", "factory"] as const;
const bags = { ar: "حقائب مخترعة", en: "Invented bags" }, boxes = { ar: "علب مخترعة", en: "Invented boxes" }, riyadh = { ar: "الرياض", en: "Riyadh" };
const same = (words: string): Label => ({ ar: words, en: words });
const full: Record<Side, Fields> = {
  supplier: { name: { ar: "مورد مخترع", en: "Invented Supplier" }, city: riyadh, category: categories[0]!, minimumHalalas: 123_450, products: [bags, boxes] },
  factory: { name: { ar: "مصنع مخترع", en: "Invented Factory" }, city: riyadh, capabilities: [{ ar: "خياطة", en: "Sewing" }], leadDays: 14, minimumUnits: 500, products: [bags] },
};
const every = (side: Side) => ["read", "write", "list"].map(step => `${side}.profile.${step}`);

/** One business. `cut` is what happens to the next requests: lost on the way there ("before"), or only their answer is lost ("after"). */
function shop(side: Side, fields: Fields = full[side], { listed = false, stopped = false, rights = every(side) } = {}) {
  const row = { revision: 1, fields: { ...fields } as Record<string, unknown>, listed, stopped };
  const sent: { address: string; method: string; body: Record<string, unknown> | null }[] = [], cut: ("before" | "after" | "")[] = [];
  const both = (name: string) => { const { ar = "", en = "" } = (row.fields[name] ?? {}) as Partial<Label>; return !!ar.trim() && !!en.trim(); };
  const missing = () => ["name", "city", ...(side === "supplier" ? ["category", "minimumHalalas"] : ["capabilities", "leadDays", "minimumUnits"])].filter(name =>
    ["name", "city", "category"].includes(name) ? !both(name) : name === "capabilities" ? !(row.fields.capabilities as Label[] | undefined)?.length : !(name in row.fields));
  const profile = () => structuredClone({ kind: side, publicId: "p-1", ...row, revision: String(row.revision), missing: missing() }) as BusinessProfile;
  const ok = () => ({ outcome: "ok", profile: profile() }), stale = () => ({ outcome: "stale", revision: String(row.revision) });
  function change(given: Record<string, unknown>, expected?: string) {
    const wanted = Object.fromEntries(Object.entries({ ...row.fields, ...given }).filter(([, value]) => value !== null));
    if (JSON.stringify(wanted) === JSON.stringify(row.fields)) return ok();
    if (expected !== undefined && expected !== String(row.revision)) return stale();
    Object.assign(row, { fields: wanted, revision: row.revision + 1, listed: false });
    return ok();
  }
  function list(wanted: boolean, expected: unknown) {
    if (wanted && expected !== String(row.revision)) return stale();
    if (wanted && row.stopped) return { outcome: "closed" };
    if (wanted && missing().length) return { outcome: "not_ready", missing: missing() };
    row.listed = wanted;
    return ok();
  }
  const query = async (text: string, values: unknown[] = []) => ({ rows: [{
    answer: text.includes("read_business_profile") ? ok() : text.includes("save_business_profile") ? change(JSON.parse(String(values[2])), String(values[1]))
      : text.includes("list_business_profile") ? list(text.includes("true"), values[1]) : assert.fail("Not asked for: " + text),
  }] });
  const who = { member: async (_: Headers, id: string) => id !== own.store ? null
    : { accountId: own.account, merchantId: id, query, memberships: [{ userId: own.account, merchantId: id, permissions: rights, active: true }] } };
  async function send(address: string, init: RequestInit) {
    sent.push({ address, method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null });
    const lost = cut.shift();
    if (lost === "before") throw new TypeError("offline");
    const request = new Request(origin + address, { ...init, headers: { ...init.headers as Record<string, string>, host: new URL(origin).host, origin } });
    const answer = await businessProfile({ who, origin } as unknown as App, request, side, decodeURIComponent(address.split("/").at(-1)!));
    if (lost === "after") throw new TypeError("offline");
    return answer;
  }
  return { profile, send, sent, cut, elsewhere: change, stop: () => { row.stopped = true; row.listed = false; } };
}
const typed = (stored: BusinessProfile, change: Partial<Form>, lang: "ar" | "en" = "en") => readForm(stored, { ...formOf(stored, lang), ...change }, lang);
const changesOf = (...given: Parameters<typeof typed>): Changes => { const { changes, wrong } = typed(...given); assert.deepEqual(wrong, undefined); return changes!; };

test("a page that is only opened has nothing to save, in both languages", () => {
  for (const side of sides) for (const lang of langs) for (const fields of [full[side], {}, { ...full[side], name: same("مخترع"), city: same("Invented Town"), products: [] }]) {
    assert.deepEqual(changesOf(shop(side, fields).profile(), {}, lang), {}, side + " " + lang);
  }
});

test("the boxes show the page's language, and amounts as people write them", () => {
  const [supplier, factory] = [formOf(shop("supplier").profile(), "ar"), formOf(shop("factory").profile(), "en")];
  assert.deepEqual([supplier.nameAr, supplier.nameEn, supplier.city, supplier.category, supplier.minimum], ["مورد مخترع", "Invented Supplier", "الرياض", categories[0]!.ar, "1234.50"]);
  assert.deepEqual([factory.nameEn, factory.city, factory.minimum, factory.leadDays, factory.products], ["Invented Factory", "Riyadh", "500", "14", [bags]]);
});

test("a name written once stands in the box of its own letters; the registered name stands there until there is one", () => {
  const name = (fields: Fields, registered?: Label) => { const form = formOf(shop("supplier", fields).profile(), "en", registered); return [form.nameAr, form.nameEn]; };
  assert.deepEqual(name({ name: same("مخترع") }), ["مخترع", ""]);
  assert.deepEqual(name({ name: same("Invented") }), ["", "Invented"]);
  assert.deepEqual(name({}, same("Registered")), ["", "Registered"]);
  assert.deepEqual(name({ name: same("Invented") }, same("Registered")), ["", "Invented"]);
  // It is not saved yet, so it counts as a change.
  const empty = shop("supplier", {}).profile();
  assert.deepEqual(readForm(empty, formOf(empty, "en", same("Registered")), "en").changes, { name: same("Registered") });
});

test("one language is enough: the server takes it and nothing is missing", async () => {
  const wanted: Record<Side, Partial<Form>> = {
    supplier: { nameEn: "Invented", city: "Invented Town", category: "Invented things", minimum: "0", product: "Lamps" },
    factory: { nameAr: "مخترع", city: "بلدة مخترعة", capability: "طباعة", leadDays: "7", minimum: "1" },
  };
  for (const side of sides) {
    const business = shop(side, {}), saved = await saveProfile(own, business.profile(), changesOf(business.profile(), wanted[side]), business.send);
    assert.ok(saved.ok, JSON.stringify(saved));
    assert.deepEqual(saved.value.missing, []);
    assert.deepEqual(saved.value.fields.name, same(side === "supplier" ? "Invented" : "مخترع"));
    assert.ok((await agreeToList(own, saved.value, business.send)).ok);
    assert.equal(business.profile().listed, true);
  }
});

test("a known city brings its translation, an unchanged one keeps it, and a new one does not get the old one's", () => {
  const stored = shop("supplier", { ...full.supplier, city: { ar: "بلدة مخترعة", en: "Invented Town" } }).profile();
  assert.deepEqual(changesOf(stored, { city: " jeddah " }), { city: { ar: "جدة", en: "Jeddah" } });
  assert.deepEqual(changesOf(stored, { city: "جدة" }, "ar"), { city: { ar: "جدة", en: "Jeddah" } });
  assert.deepEqual(changesOf(stored, { city: "Other Town" }), { city: same("Other Town") });
  assert.deepEqual(labelOf("Invented Town", stored.fields.city, "en"), stored.fields.city);
  assert.deepEqual(changesOf(stored, { category: categories[1]!.en }), { category: categories[1] });
  assert.equal(labelOf("  ", stored.fields.city, "en"), null);
});

test("only what was changed is sent, and an emptied box takes its field out", async () => {
  const business = shop("factory"), stored = business.profile();
  assert.deepEqual(changesOf(stored, { leadDays: "21" }), { leadDays: 21 });
  const changes = changesOf(stored, { leadDays: "", city: " ", capabilities: [], products: [] });
  assert.deepEqual(changes, { city: null, leadDays: null, capabilities: [], products: [] });
  const saved = await saveProfile(own, stored, changes, business.send);
  assert.ok(saved.ok);
  assert.deepEqual(saved.value.missing, ["city", "capabilities", "leadDays"]);
  assert.deepEqual(business.sent, [{ address: "/api/factory/profile/shop-1", method: "POST", body: { action: "save", revision: "1", profile: changes } }]);
  // A field of the other side would be refused by the server.
  assert.deepEqual(Object.keys(changesOf(shop("supplier", {}).profile(), { leadDays: "3", capability: "Sewing", minimum: "5" })), ["minimumHalalas"]);
});

test("a list takes several at once, keeps a number whole and drops what is there already", () => {
  assert.deepEqual(added([bags], "Lamps, 1,000 cups،  INVENTED BAGS\nlamps", "en"), [bags, same("Lamps"), same("1,000 cups")]);
  assert.deepEqual(added([], " , ،", "en"), []);
  assert.deepEqual(["a,", "أ،", "a\nb", "1,000", "a b"].map(separates), [true, true, true, false, false]);
  // What still stands in the box is saved too.
  assert.deepEqual(changesOf(shop("supplier").profile(), { product: "Lamps" }), { products: [bags, boxes, same("Lamps")] });
});

test("numbers are read as they are written, also in Arabic digits", () => {
  assert.deepEqual(["1,000", "١٬٠٠٠", " 12 ", "1.5", "-1", "x", ""].map(wholeOf), [1000, 1000, 12, null, null, null, null]);
  assert.deepEqual(changesOf(shop("supplier").profile(), { minimum: "٩٩٫٥" }), { minimumHalalas: 9950 });
  assert.deepEqual(changesOf(shop("supplier").profile(), { minimum: "0" }), { minimumHalalas: 0 });
});

test("the page and the server draw the same line: the last good value is saved, the next one is refused by both", async () => {
  const long = "x".repeat(mostLetters), many = (count: number) => Array.from({ length: count }, (_, n) => same("Invented " + n));
  const lines: [Side, keyof Form & string, Partial<Form>, Partial<Form>, Changes][] = [
    ["supplier", "nameEn", { nameAr: "", nameEn: long }, { nameAr: "", nameEn: long + "x" }, { name: same(long + "x") }],
    ["supplier", "city", { city: long }, { city: long + "x" }, { city: same(long + "x") }],
    ["supplier", "category", { category: long }, { category: long + "x" }, { category: same(long + "x") }],
    ["supplier", "products", { products: many(mostItems) }, { products: many(mostItems), product: "One more" }, { products: many(mostItems + 1) }],
    ["factory", "capabilities", { capability: long }, { capability: long + "x" }, { capabilities: [same(long + "x")] }],
    ["factory", "leadDays", { leadDays: "365" }, { leadDays: "366" }, { leadDays: 366 }],
    ["factory", "leadDays", { leadDays: "1" }, { leadDays: "0" }, { leadDays: 0 }],
    ["factory", "minimum", { minimum: "10,000,000" }, { minimum: "10,000,001" }, { minimumUnits: 10_000_001 }],
    ["factory", "minimum", { minimum: "1" }, { minimum: "0" }, { minimumUnits: 0 }],
    ["supplier", "minimum", { minimum: "1000000000" }, { minimum: "1000000000.01" }, { minimumHalalas: 100_000_000_001 }],
  ];
  for (const [side, box, good, bad, past] of lines) {
    const business = shop(side), stored = business.profile(), name = JSON.stringify([side, box, bad]).slice(0, 80);
    assert.deepEqual(Object.keys(typed(stored, bad).wrong ?? {}), [box], name);
    const refused = await saveProfile(own, stored, past, business.send);
    assert.ok(!refused.ok && refused.code === "invalid", name);
    assert.equal(firstWrong(wrongOf(refused.fields)), box === "nameEn" ? "nameAr" : box, name);
    assert.ok((await saveProfile(own, stored, changesOf(stored, good), business.send)).ok, name);
  }
});

test("the first mistake is the highest one on the page, and a field without a box is left out", () => {
  const { wrong } = typed(shop("factory").profile(), { leadDays: "0", minimum: "x", city: "x".repeat(101) });
  assert.deepEqual(wrong, { city: "too_long", leadDays: "invalid", minimum: "invalid" });
  assert.equal(firstWrong(wrong!), "city");
  assert.equal(firstWrong({ leadDays: "invalid", minimum: "invalid" }), "minimum");
  assert.deepEqual(wrongOf({ minimumUnits: "invalid", name: "too_long", revision: "required" }), { minimum: "invalid", nameAr: "too_long" });
});

test("what is still needed gets shorter while somebody types, and is what the server counts once it is saved", async () => {
  const theirs: Record<string, string> = { minimumHalalas: "minimum", minimumUnits: "minimum" };
  const steps: Record<Side, Partial<Form>[]> = {
    supplier: [{ nameAr: "مخترع" }, { city: "Jeddah" }, { category: "Lamps" }, { minimum: "0" }],
    factory: [{ nameEn: "Invented" }, { city: "Jeddah" }, { capability: "Sewing" }, { leadDays: "3" }, { minimum: "9" }],
  };
  for (const side of sides) {
    const business = shop(side, {});
    assert.equal(needed(side, formOf(business.profile(), "en")).length, steps[side].length);
    for (const [done, step] of steps[side].entries()) {
      const stored = business.profile(), form = { ...formOf(stored, "en"), ...step }, before = needed(side, form);
      assert.equal(before.length, steps[side].length - done - 1, side + " " + JSON.stringify(step));
      const saved = await saveProfile(own, stored, readForm(stored, form, "en").changes!, business.send);
      assert.ok(saved.ok);
      assert.deepEqual(saved.value.missing.map(name => theirs[name] ?? name), before);
      assert.deepEqual(needed(side, formOf(saved.value, "en")), before);
    }
  }
});

test("a saved change takes the business out of the list; saving nothing asks nobody and keeps it there", async () => {
  const business = shop("supplier", full.supplier, { listed: true }), stored = business.profile();
  assert.deepEqual(await saveProfile(own, stored, {}, business.send), { ok: true, value: stored });
  assert.deepEqual([business.sent.length, business.profile().listed], [0, true]);
  const saved = await saveProfile(own, stored, { city: same("Invented Town") }, business.send);
  assert.ok(saved.ok);
  assert.deepEqual([saved.value.listed, saved.value.revision], [false, "2"]);
});

test("a lost answer to saving is read again and never guessed", async () => {
  const run = async (cut: ("before" | "after" | "")[], elsewhere?: Record<string, unknown>) => {
    const business = shop("factory"), stored = business.profile();
    business.cut.push(...cut);
    const send: typeof business.send = async (address, init) => { try { return await business.send(address, init); } finally { if (elsewhere && init.method === "POST") business.elsewhere(elsewhere); } };
    const answer = await saveProfile(own, stored, { leadDays: 21, products: [] }, send);
    return [answer.ok ? "ok " + answer.value.fields.leadDays : answer.code, business.sent.map(({ method }) => method).join(" ")];
  };
  assert.deepEqual(await run(["after"]), ["ok 21", "POST GET"]);
  assert.deepEqual(await run(["before"]), ["unsaved", "POST GET"]);
  assert.deepEqual(await run(["before"], { leadDays: 30 }), ["stale", "POST GET"]);
  // Only half of it is there, and somebody else wrote that.
  assert.deepEqual(await run(["before"], { products: [] }), ["stale", "POST GET"]);
  assert.deepEqual(await run(["after", "before"]), ["unconfirmed", "POST GET"]);
  assert.deepEqual(await run([""]), ["ok 21", "POST"]);
});

test("a change from another window is not overwritten", async () => {
  const business = shop("factory"), seen = business.profile();
  business.elsewhere({ leadDays: 30 });
  const answer = await saveProfile(own, seen, { leadDays: 21 }, business.send);
  assert.ok(!answer.ok && answer.code === "stale");
  assert.equal(business.profile().fields.leadDays, 30);
});

test("the yes counts for the version that was seen", async () => {
  const business = shop("supplier"), seen = business.profile(), yes = await agreeToList(own, seen, business.send);
  assert.ok(yes.ok && yes.value.listed);
  assert.deepEqual(business.sent, [{ address: "/api/supplier/profile/shop-1", method: "POST", body: { action: "list", revision: "1" } }]);
  const code = async (change: (one: ReturnType<typeof shop>) => void, given = shop("supplier")) => { const before = given.profile(); change(given); const answer = await agreeToList(own, before, given.send); return answer.ok ? "ok" : answer.code; };
  assert.equal(await code(one => one.elsewhere({ minimumHalalas: 1 })), "stale");
  assert.equal(await code(one => one.stop()), "closed");
  assert.equal(await code(() => {}, shop("supplier", { name: same("Invented") })), "not_ready");
  assert.equal(await code(() => {}, shop("supplier", full.supplier, { rights: ["supplier.profile.read", "supplier.profile.write"] })), "denied");
});

test("a lost yes is read again: listed, not listed, or changed in the meantime", async () => {
  const run = async (cut: "before" | "after", elsewhere?: Record<string, unknown>, agreed = false) => {
    const business = shop("supplier"), seen = business.profile();
    if (elsewhere) business.elsewhere(elsewhere);
    if (agreed) assert.ok((await agreeToList(own, business.profile(), business.send)).ok);
    business.cut.push(cut);
    const answer = await agreeToList(own, seen, business.send);
    return answer.ok ? "listed " + answer.value.listed : answer.code;
  };
  assert.deepEqual([await run("after"), await run("before"), await run("before", { minimumHalalas: 1 })], ["listed true", "unsaved", "stale"]);
  // It is listed, but in a version that this person has not seen.
  assert.equal(await run("before", { minimumHalalas: 1 }, true), "stale");
});

test("stopping works at once, whatever was changed since, and a lost answer is read again", async () => {
  const stopped = async (cut: "before" | "after" | "", elsewhere = false) => {
    const business = shop("factory", full.factory, { listed: true }), seen = business.profile();
    // Another window changed it and agreed again.
    if (elsewhere) { business.elsewhere({ leadDays: 30 }); assert.ok((await agreeToList(own, business.profile(), business.send)).ok); }
    business.cut.push(cut);
    const answer = await stopListing(own, seen, business.send);
    return [answer.ok ? "ok" : answer.code, business.profile().listed, business.sent.find(({ body }) => body?.action === "unlist")!.body];
  };
  // The server refuses a revision here.
  assert.deepEqual(await stopped(""), ["ok", false, { action: "unlist" }]);
  assert.deepEqual((await stopped("", true)).slice(0, 2), ["ok", false]);
  assert.deepEqual((await stopped("after")).slice(0, 2), ["ok", false]);
  assert.deepEqual((await stopped("before")).slice(0, 2), ["unsaved", true]);
});
