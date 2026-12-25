import assert from "node:assert/strict";
import test from "node:test";
import type { Member } from "../lib/server/request.ts";
import { saveSetting, type Kind } from "../lib/server/store-settings.ts";
import { carrierName, carrierText, companyKeys, companyName, daysWords, deleteCarrier, deleteZone, failureWords, fieldWords, gramsOf, phoneOf, priceWords, readCarrier, readRules, readZone, rulesText, saveCarrier, saveRules, saveZone, sortZones, statusWords, switched, without, zoneName, zoneText, type Carrier, type CarrierText, type Rules, type RulesText, type Zone, type ZoneText } from "../lib/shipping.ts";

/** What the server says about the same values, and what it would keep. */
const member: Member = {
  accountId: "a", merchantId: "shop", memberships: [{ userId: "a", merchantId: "shop", active: true, permissions: ["vendor.shipping.write"] }],
  query: async (_, values = []) => ({ rows: [{ answer: { outcome: "ok", row: JSON.parse(values[4] as string) } }], rowCount: 1 }),
  transaction: async () => { throw Error("not used"); },
};
const server = async (kind: Kind, input: unknown) => {
  const answer = await saveSetting(member, kind, kind === "shipping" ? "shop" : "z-1", "0", input);
  return answer.ok ? { value: answer.value } : { errors: answer.code === "invalid" ? answer.errors : { code: answer.code } };
};

const rules: Rules = { revision: "3", freeFromMinor: 19950, maxGrams: 2500, daysFrom: 2, daysTo: 5, confirmFirst: true, notifyCustomer: false };
const text: RulesText = { freeFrom: "", kilos: "", daysFrom: "", daysTo: "" };

test("the conditions go into the fields and back without a change", () => {
  assert.deepEqual(rulesText(rules), { freeFrom: "199.50", kilos: "2.5", daysFrom: "2", daysTo: "5" });
  assert.deepEqual(rulesText(null), text);
  const { revision: _, ...value } = rules;
  assert.deepEqual(readRules(rulesText(rules), rules), { value }, "the two switches that nothing reads yet stay as they were");
  assert.deepEqual(readRules(text, null), { value: { freeFromMinor: null, maxGrams: null, daysFrom: null, daysTo: null, confirmFirst: false, notifyCustomer: true } });
  assert.deepEqual([gramsOf("2.5"), gramsOf("٢٫٥"), gramsOf("10,000"), gramsOf("0.001"), gramsOf("1.2345"), gramsOf("two")], [2500, 2500, 10_000_000, 1, null, null]);
});

test("saving the conditions never switches shipping back on and never changes the price rule", () => {
  // The server takes the whole form, and what is missing gets its default: shipping on, a price for each zone.
  const off: Rules = { ...rules, enabled: false, pricing: "flat", flatMinor: 1500 };
  const { revision: _, ...value } = off;
  assert.deepEqual(readRules(rulesText(off), off), { value });
  assert.deepEqual(readRules({ ...rulesText(off), kilos: "5" }, off), { value: { ...value, maxGrams: 5000 } });
  // A server that does not know the three answers without them, and refuses them. So does a store without conditions.
  for (const saved of [rules, null]) assert.doesNotMatch(JSON.stringify(readRules(text, saved)), /enabled|pricing|flatMinor/);
});

test("the page finds the same mistakes in the conditions as the server, and the server takes what the page lets through", async () => {
  for (const given of [text, { ...text, freeFrom: "0" }, { ...text, freeFrom: "-1" }, { ...text, freeFrom: "abc" }, { ...text, kilos: "0" }, { ...text, kilos: "10000" }, { ...text, kilos: "10000.001" },
    { ...text, daysFrom: "1" }, { ...text, daysTo: "1" }, { ...text, daysFrom: "3", daysTo: "1" }, { ...text, daysFrom: "0", daysTo: "0" }, { ...text, daysFrom: "90", daysTo: "91" }, { ...text, daysFrom: "٣", daysTo: "٥" }]) {
    const found = readRules(given, null);
    const number = (words: string, times = 1) => words === "" ? null : Number(words.replace("٣", "3").replace("٥", "5")) * times;
    const raw = { freeFromMinor: given.freeFrom === "abc" ? "abc" : number(given.freeFrom, 100), maxGrams: number(given.kilos, 1000), daysFrom: number(given.daysFrom), daysTo: number(given.daysTo) };
    const said = await server("shipping", raw);
    if ("errors" in found) assert.deepEqual(Object.keys(found.errors).sort(), Object.keys("errors" in said ? said.errors! : {}).sort(), JSON.stringify(given));
    else assert.deepEqual(await server("shipping", found.value), { value: { enabled: true, pricing: "zone", flatMinor: null, ...found.value } }, JSON.stringify(given));
  }
});

const zone = (id: string, city: string | null, more: Partial<Zone> = {}): Zone => ({ id, revision: "1", country: "SA", city, priceMinor: 2500, active: true, ...more });
const typed: ZoneText = { rest: false, city: "الرياض", price: "25", active: true };

test("a zone: one place once in every spelling, and the server takes it", async () => {
  const zones = [zone("z-1", "Riyadh"), zone("z-2", null), zone("z-3", "Al Muzahimiyah")];
  assert.deepEqual(readZone(typed, null, []), { value: { country: "SA", city: "الرياض", priceMinor: 2500, active: true } });
  assert.deepEqual(readZone(typed, null, zones), { errors: { city: "duplicate" } }, "Riyadh and الرياض are one city");
  assert.deepEqual(readZone({ ...typed, city: "al muzahimiyah " }, null, zones), { errors: { city: "duplicate" } }, "a town that is not in the list");
  assert.deepEqual(readZone({ ...typed, rest: true }, null, zones), { errors: { city: "duplicate" } }, "the rest of the country once");
  assert.ok("value" in readZone(zoneText(zones[0]!), zones[0]!, zones), "a zone is never its own double");
  assert.deepEqual(readZone({ ...typed, city: " ", price: "" }, null, zones), { errors: { city: "required", priceMinor: "required" } });
  assert.deepEqual(readZone({ ...typed, price: "25.505" }, null, []), { errors: { priceMinor: "invalid" } });
  assert.deepEqual(readZone(zoneText(zone("z-4", "Dubai", { country: "AE" })), zone("z-4", "Dubai", { country: "AE" }), zones), { value: { country: "AE", city: "Dubai", priceMinor: 2500, active: true } }, "an older zone keeps its country");
  for (const given of [typed, { ...typed, rest: true, price: "0" }, { ...typed, price: "٢٥٫٥", active: false }]) {
    const found = readZone(given, null, []);
    assert.ok("value" in found);
    assert.deepEqual(await server("zone", found.value), found);
  }
});

test("the order of the zones and what is left without one", () => {
  const zones = [zone("z-1", null, { priceMinor: 4000 }), zone("z-2", "Riyadh"), zone("z-3", "جدة"), zone("z-4", "Abha", { active: false })];
  assert.deepEqual(sortZones(zones, "en").map(one => zoneName(one, "en")), ["Abha", "Jeddah", "Riyadh", "All other cities"]);
  assert.equal(sortZones(zones, "ar").at(-1)!.id, "z-1");
  assert.deepEqual(without(zones[1]!, zones), { kind: "rest", priceMinor: 4000 });
  assert.deepEqual(without(zones[0]!, zones), { kind: "none" });
  assert.deepEqual(without(zones[3]!, zones), { kind: "idle" });
  assert.deepEqual(without(zones[1]!, [zones[1]!, zones[3]!]), { kind: "last" });
});

test("days in words", () => {
  assert.deepEqual([[0, 0], [1, 1], [2, 2], [1, 2], [3, 5], [7, 14]].map(([from, to]) => daysWords(from!, to!, "ar")), ["في اليوم نفسه", "يوم واحد", "يومان", "1 - 2 يوم", "3 - 5 أيام", "7 - 14 يومًا"]);
  assert.deepEqual([[0, 0], [1, 1], [0, 1], [3, 5]].map(([from, to]) => daysWords(from!, to!, "en")), ["The same day", "1 day", "0 - 1 day", "3 - 5 days"]);
});

/** Answers in turn. "lost" is a connection that breaks. */
function line(...answers: ("lost" | [number, unknown])[]) {
  const asked: { address: string; method: string; body: unknown; account: string | null }[] = [];
  const send = async (address: string, { method, body, headers }: RequestInit) => {
    asked.push({ address, method: method!, body: body && JSON.parse(body as string), account: new Headers(headers).get("X-Souqak-Account") });
    const next = answers.shift();
    if (!next || next === "lost") throw new TypeError("network");
    return Response.json(next[1], { status: next[0] });
  };
  return { asked, send };
}

test("an answer that got lost is looked up, never guessed", async () => {
  const value = { country: "SA", city: "Abha", priceMinor: 3000, active: true }, saved = { id: "z-k", revision: "1", ...value };
  const good = line([201, { result: saved }]);
  assert.deepEqual(await saveZone("me", "shop", [zone("z-1", "Riyadh")], null, "k", value, good.send), { ok: true, row: saved, rows: [zone("z-1", "Riyadh"), saved] });
  assert.deepEqual(good.asked, [{ address: "/api/vendor/store/shop/zones", method: "POST", body: { key: "k", zone: value }, account: "me" }]);

  assert.deepEqual(await saveZone("me", "shop", [], null, "k", value, line("lost", [200, { result: { rows: [saved] } }]).send), { ok: true, row: saved, rows: [saved] }, "it had arrived");
  assert.deepEqual(await saveZone("me", "shop", [], null, "k", value, line("lost", [200, { result: { rows: [] } }]).send), { ok: false, code: "failed", fields: {}, rows: [] }, "it had not");
  assert.deepEqual(await saveZone("me", "shop", [], null, "k", value, line("lost", "lost").send), { ok: false, code: "unconfirmed", fields: {}, rows: null }, "nobody knows");
  const other = zone("z-9", "أبها");
  assert.deepEqual(await saveZone("me", "shop", [], null, "k", value, line([400, { error: "invalid", fields: { city: "duplicate" } }], [200, { result: { rows: [other] } }]).send),
    { ok: false, code: "invalid", fields: { city: "duplicate" }, rows: [other] }, "somebody else added it: the list shows it now");

  const old = zone("z-1", "Abha"), gone = line([200, { result: null }]);
  assert.deepEqual(await deleteZone("me", "shop", [old], old, gone.send), { ok: true, row: null, rows: [] });
  assert.deepEqual(gone.asked[0]!.body, { action: "delete", revision: "1" });
  assert.equal(gone.asked[0]!.address, "/api/vendor/store/shop/zones/z-1");
  assert.deepEqual(await deleteZone("me", "shop", [old], old, line([404, { error: "missing" }], [200, { result: { rows: [] } }]).send), { ok: true, row: null, rows: [] }, "gone is gone");
  assert.deepEqual(await saveZone("me", "shop", [old], old, "k", value, line([409, { error: "stale" }], [200, { result: { rows: [{ ...old, revision: "2", priceMinor: 1 }] } }]).send),
    { ok: false, code: "stale", fields: {}, rows: [{ ...old, revision: "2", priceMinor: 1 }] });
});

test("the conditions are looked up in the same way", async () => {
  const { revision: _, ...value } = rules, newer = { ...rules, revision: "4" };
  const first = line([200, { result: { ...rules, revision: "1" } }]);
  assert.deepEqual(await saveRules("me", "shop", null, value, first.send), { ok: true, rules: { ...rules, revision: "1" } });
  assert.deepEqual(first.asked[0]!.body, { revision: "0", shipping: value });
  assert.deepEqual(await saveRules("me", "shop", rules, value, line("lost", [200, { result: { shipping: newer } }]).send), { ok: true, rules: newer });
  const theirs = { ...newer, daysTo: 9 };
  assert.deepEqual(await saveRules("me", "shop", rules, value, line([409, { error: "stale" }], [200, { result: { shipping: theirs } }]).send), { ok: false, code: "stale", fields: {}, latest: theirs });
  assert.deepEqual(await saveRules("me", "shop", rules, { ...value, daysTo: 8 }, line("lost", [200, { result: { shipping: rules } }]).send), { ok: false, code: "failed", fields: {} });
  assert.deepEqual(await saveRules("me", "shop", rules, value, line([403, { error: "denied" }]).send), { ok: false, code: "denied", fields: {} });
});

const carrier = (more: Partial<Carrier>): Carrier => ({
  id: "c-1", revision: "1", company: "custom", nameAr: "", nameEn: "", active: true, status: "active", accountNumber: null, accountName: null, phone: null, email: null, notes: null,
  pricing: "zone", flatMinor: null, freeFromMinor: null, tracking: false, automaticCost: false, barcode: false, chosenBy: "customer", updatedAt: "2026-12-25T08:00:00.000Z", ...more,
});
const empty: CarrierText = carrierText(null, "ar");

test("a company we know: the server gives it our name, and takes what the page lets through", async () => {
  for (const company of companyKeys.filter(key => key !== "custom")) {
    const found = readCarrier({ ...empty, accountNumber: " SA-١٢٣٤ ", accountName: "متجر الأرز" }, company, null, "ar");
    assert.ok("value" in found);
    const kept = (await server("carrier", found.value) as { value: Carrier }).value;
    assert.deepEqual([kept.nameAr, kept.nameEn, kept.accountNumber], [companyName(company, "ar"), companyName(company, "en"), "SA-1234"]);
  }
  assert.deepEqual(readCarrier(empty, "dhl", null, "ar"), { errors: { accountNumber: "required" } });
  for (const accountNumber of ["123", "12 34", "رقم حسابي", "x".repeat(61)]) assert.deepEqual(readCarrier({ ...empty, accountNumber }, "dhl", null, "ar"), { errors: { accountNumber: "invalid" } });
});

test("a company of the store's own: the page finds the mistakes of the server", async () => {
  const typed: CarrierText = { ...empty, name: "شركة التوصيل السريع" };
  const good = { ...typed, phone: "050 123 4567", email: "a@example.com", notes: "بعد العصر\nفقط", pricing: "flat" as const, amount: "٢٥" };
  for (const given of [typed, good, { ...good, pricing: "free-from" as const, amount: "200" }, { ...typed, name: "Fast delivery" }]) {
    const found = readCarrier(given, "custom", null, "ar");
    assert.ok("value" in found, JSON.stringify(given));
    const said = await server("carrier", found.value);
    assert.ok("value" in said, JSON.stringify(said));
    for (const [name, value] of Object.entries(found.value)) assert.deepEqual((said.value as Record<string, unknown>)[name], value, name);
  }
  const found = readCarrier(good, "custom", null, "ar");
  assert.ok("value" in found);
  assert.deepEqual(found.value, { company: "custom", active: true, tracking: false, automaticCost: false, barcode: false, chosenBy: "customer", nameAr: good.name, nameEn: "", phone: "+966501234567", email: "a@example.com", notes: good.notes, pricing: "flat", flatMinor: 2500, freeFromMinor: null });
  assert.deepEqual(readCarrier({ ...empty, phone: "123", email: "nobody", pricing: "flat" }, "custom", null, "ar"), { errors: { nameAr: "required", phone: "invalid", email: "invalid", flatMinor: "required" } });
  // The server looks at each field first, and then at what belongs together. The page names all of it at once.
  assert.deepEqual(await server("carrier", { company: "custom", phone: "123", email: "nobody", pricing: "flat" }), { errors: { phone: "invalid", email: "invalid" } });
  assert.deepEqual(await server("carrier", { company: "custom", pricing: "flat" }), { errors: { nameAr: "required", flatMinor: "required" } });
  assert.deepEqual(readCarrier({ ...typed, pricing: "free-from", amount: "much" }, "custom", null, "ar"), { errors: { freeFromMinor: "invalid" } });
});

test("changing a company keeps what the page does not ask", () => {
  const row = carrier({ nameAr: "السريع", nameEn: "Fast", tracking: true, chosenBy: "merchant", pricing: "free-from", freeFromMinor: 20000, phone: "+966501234567" });
  const off = switched(row, false, "en");
  assert.ok("value" in off);
  const { id: _, revision: __, status: ___, accountNumber: ____, accountName: _____, updatedAt: ______, ...rest } = row;
  assert.deepEqual(off.value, { ...rest, active: false });
  const renamed = readCarrier({ ...carrierText(row, "en"), name: "Faster" }, "custom", row, "en");
  assert.ok("value" in renamed);
  assert.deepEqual([(renamed.value as Carrier).nameAr, (renamed.value as Carrier).nameEn], ["", "Faster"]);
  assert.deepEqual([carrierName(row, "ar"), carrierName({ nameAr: "", nameEn: "Fast" }, "ar")], ["السريع", "Fast"]);
});

test("a phone number in every usual way of writing it", () => {
  for (const one of ["0501234567", "050 123 4567", "٠٥٠١٢٣٤٥٦٧", "501234567", "966501234567", "+966 50 123 4567", "00966501234567", "+966 050 123 4567"]) assert.equal(phoneOf(one), "+966501234567", one);
  assert.deepEqual([phoneOf("011 234 5678"), phoneOf("920012345"), phoneOf("+971 50 123 4567")], ["+966112345678", "+966920012345", "+971501234567"]);
  assert.deepEqual([phoneOf("123"), phoneOf("call me"), phoneOf("")], [null, null, null]);
});

test("the price in words", () => {
  assert.deepEqual([carrier({}), carrier({ pricing: "flat", flatMinor: 2550 }), carrier({ pricing: "flat", flatMinor: 0 }), carrier({ pricing: "free-from", freeFromMinor: 20000 })].map(one => priceWords(one, "en")), ["Zone price", "25.50 SAR", "Free", "Zone price, free from 200 SAR"]);
  assert.equal(statusWords("setup", "ar"), "تحتاج إعداد");
});

test("a known company is saved, then the form of its number is looked at, and nothing is claimed when that fails", async () => {
  const value = { company: "dhl", accountNumber: "SA-1234", active: true }, row = carrier({ id: "c-k", company: "dhl", accountNumber: "SA-1234", status: "setup" }), ready = { ...row, status: "active" as const };
  const both = line([201, { result: row }], [200, { result: { ...ready, simulated: true } }]);
  const saved = await saveCarrier("me", "shop", [], null, "k", value, both.send);
  assert.equal(saved.ok && saved.row!.status, "active");
  assert.deepEqual(both.asked.map(({ address, body }) => [address, body]), [["/api/vendor/store/shop/carriers", { key: "k", carrier: value }], ["/api/vendor/store/shop/carriers/c-k", { action: "test", revision: "1" }]]);
  assert.deepEqual(await saveCarrier("me", "shop", [], null, "k", value, line([201, { result: row }], "lost", "lost").send), { ok: true, row, rows: [row] }, "saved, and it still needs setup");
  const own = line([200, { result: carrier({ revision: "2" }) }]);
  assert.ok((await saveCarrier("me", "shop", [carrier({})], carrier({}), "k", { company: "custom" }, own.send)).ok);
  assert.deepEqual(own.asked.map(({ body }) => body), [{ action: "edit", revision: "1", carrier: { company: "custom" } }], "a company of the store's own has no number to look at");
  const twice = await saveCarrier("me", "shop", [], null, "k", value, line([400, { error: "invalid", fields: { company: "duplicate" } }], [200, { result: { rows: [carrier({ id: "c-9", company: "dhl" })] } }]).send);
  assert.ok(!twice.ok && twice.fields.company === "duplicate" && twice.rows!.length === 1);
  assert.deepEqual(await deleteCarrier("me", "shop", [row], row, line([200, { result: null }]).send), { ok: true, row: null, rows: [] });
});

test("every answer and every field has words in both languages", () => {
  for (const code of ["invalid", "stale", "missing", "denied", "closed", "signed_out", "other_account", "unconfirmed", "failed", "never heard of"]) assert.ok(failureWords({ code }, "ar") !== failureWords({ code }, "en"));
  for (const field of ["freeFromMinor", "maxGrams", "daysFrom", "daysTo", "city", "priceMinor", "accountNumber", "company", "nameAr", "phone", "email", "flatMinor", "other"]) assert.ok(fieldWords(field, "invalid", "ar") && fieldWords(field, "invalid", "en"));
  assert.notEqual(fieldWords("city", "duplicate", "en"), fieldWords("city", "required", "en"));
  assert.equal(fieldWords("city", undefined, "ar"), undefined);
});
