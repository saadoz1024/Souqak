// The settings pages: what they check before sending, what they say after a lost answer, and what they draw. No server and no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { component } from "./fixtures/draw.ts";
import {
  changeSecurity, checkStore, colourOf, drawnNotices, listed, minorOf, noticesFormOf, onWhite, publishStore, quietError, readable, readInvestment, rewrite, riyals, saveConsent, saveInvestment, saveLook,
  saveNotices, saveStore, storeFormOf, waiting, type Consent, type Investment, type Location, type NoticeKind, type Notices, type Security, type StoreStored,
} from "../lib/settings.ts";

/** A page as the server draws it. A class that its styles do not have would show as "MISSING-". */
async function draw(file: string, name: string, props: object): Promise<string> {
  const html = renderToStaticMarkup(createElement((await component(file))[name], props));
  assert.doesNotMatch(html, /MISSING-/);
  return html;
}
const box = (html: string, id: string) => html.match(new RegExp(`<(?:input|select|textarea)[^>]* id="${id}"[^>]*>`))?.[0] ?? assert.fail("no box " + id);

type Call = { method: string; address: string; body: any };
/** Answers in order. A string: that refusal. "lost": the connection broke. */
function server(...answers: (object | null | string)[]) {
  const calls: Call[] = [];
  const send = async (address: string, init: RequestInit) => {
    calls.push({ method: init.method!, address, body: init.body ? JSON.parse(init.body as string) : undefined });
    const next = answers.shift();
    if (next === "lost" || next === undefined) throw new TypeError("network");
    return typeof next === "string" ? Response.json({ error: next, fields: next === "invalid" ? { "location.city": "invalid" } : undefined }, { status: 409 }) : Response.json({ result: next });
  };
  return { calls, send };
}

test("amounts are whole halalas, also from Arabic digits", () => {
  assert.equal(minorOf("50,000"), 5_000_000);
  assert.equal(minorOf("١٢٣٤٫٥"), 123_450);
  assert.equal(minorOf("12.345"), null);
  assert.equal(minorOf("-5"), null);
  assert.equal(riyals(123_450), "1234.50");
  assert.equal(riyals(5_000_000), "50000");
});

test("the investment form follows the server's limits", () => {
  const form = { share: "10", goal: "توسعة", target: "", takesOffers: true };
  assert.deepEqual(readInvestment(form).body, { sharePercent: 10, goal: "توسعة", targetMinor: null, takesOffers: true });
  for (const share of ["0", "50", "1.5", "x"]) assert.equal(readInvestment({ ...form, share }).errors?.share, "invalid");
  assert.equal(readInvestment({ ...form, share: "٤٩" }).body?.sharePercent, 49);
  assert.deepEqual(readInvestment({ share: "", goal: " ", target: "0", takesOffers: false }).errors, { share: "required", goal: "required", target: "invalid" });
});

const offer: Investment = { revision: "4", sharePercent: 10, goal: "a", targetMinor: null, takesOffers: false };
const body = { sharePercent: 20, goal: "b", targetMinor: 100, takesOffers: true };
test("after a lost answer a change counts only when it is stored", async () => {
  const done = server("lost", { investment: { ...body, revision: "5" } });
  assert.equal((await saveInvestment("a", "s", offer, body, done.send)).ok, true);
  const not = await saveInvestment("a", "s", offer, body, server("lost", { investment: offer }).send);
  assert.equal(!not.ok && not.code, "unsaved");
  const other = await saveInvestment("a", "s", offer, body, server("lost", { investment: { ...offer, revision: "5" } }).send);
  assert.equal(!other.ok && other.code, "stale");
  const unknown = await saveInvestment("a", "s", offer, body, server("lost", "lost").send);
  assert.equal(!unknown.ok && unknown.code, "unconfirmed");
});

test("the first offer is sent with revision 0, a refusal is not read again", async () => {
  const { calls, send } = server("denied");
  const answer = await saveInvestment("a", "s", null, body, send);
  assert.equal(!answer.ok && answer.code, "denied");
  assert.deepEqual(calls, [{ method: "POST", address: "/api/vendor/store/s/investment", body: { revision: "0", investment: body } }]);
});

test("consent sends all four choices and the revision", async () => {
  const before: Consent = { sales: false, growth: false, orders: false, products: false, revision: "0", agreedAt: null };
  const wanted = { sales: true, growth: false, orders: false, products: false };
  const { calls, send } = server({ ...before, ...wanted, revision: "1", agreedAt: "2026-12-25T00:00:00Z" });
  assert.equal((await saveConsent("a", "s", before, wanted, send)).ok, true);
  assert.deepEqual(calls[0], { method: "POST", address: "/api/vendor/investment/s/consent", body: { ...wanted, revision: "0" } });
  assert.equal(listed(before), false);
  assert.equal(listed(wanted), true);
});

test("every colour becomes readable, a readable one stays", () => {
  for (const colour of ["#1fd195", "#3090fb", "#ffffff", "#ffff00"]) assert.ok(onWhite(readable(colour)) >= 4.5, colour);
  assert.equal(readable("#7444A4"), "#7444a4");
  assert.equal(colourOf(" 1FD195 "), "#1fd195");
  assert.equal(colourOf("1FD19"), null);
});

test("a look that was not stored is not shown as saved", async () => {
  const look = { colour: "#1fd195", font: "inter", size: "large" } as const;
  assert.equal((await saveLook("a", "s", look, server("lost", { ...look }).send)).ok, true);
  const lost = await saveLook("a", "s", look, server("lost", null).send);
  assert.equal(!lost.ok && lost.code, "unsaved");
});

test("a new text takes the place of the shown one, the other language stays", () => {
  assert.deepEqual(rewrite({ ar: "متجر", en: "Shop" }, "دكان", "ar"), { ar: "دكان", en: "Shop" });
  assert.deepEqual(rewrite({ ar: "متجر", en: "Shop" }, "Store X", "ar"), { en: "Store X" });
  assert.deepEqual(rewrite({ en: "Shop" }, "متجر", "ar"), { ar: "متجر" });
  assert.deepEqual(rewrite({ ar: "متجر", en: "" }, "متجر", "ar"), { ar: "متجر" });
  assert.deepEqual(rewrite(null, "24", "en"), { en: "24" });
});

const place = { id: "l-1", revision: "2", main: true, nameAr: "فرع", nameEn: "", country: "SA", city: "الرياض", address: "شارع 1", postalCode: null, buildingType: "office",
  buildingNumber: "7", phone: null, pictureFileId: null, latitude: 24.7, longitude: 46.6, hours: { sun: [] } } as unknown as Location;
const profile = { name: { ar: "متجر" }, handle: "shop", description: null };
const stored: StoreStored = { page: { revision: "3", page: { profile, home: { a: 1 } }, live: { revision: "1", page: { profile, home: { a: 1 } } } }, place };
const at = { account: "a", store: "s", page: "ar", key: "k", may: { page: true, place: true } } as const;

test("the store form: link, limits, and an address given whole or not at all", () => {
  const form = storeFormOf({ ...stored, place: null }, "ar"), none = { ...stored, place: null };
  assert.deepEqual(checkStore(form, none), {});
  assert.deepEqual(checkStore({ ...form, postalCode: "1" }, none), { city: "required", address: "required" });
  assert.deepEqual(checkStore({ ...form, city: "" }, stored), { city: "required", address: "required" });
  for (const handle of ["ab", "-ab", "a--b", "a b", "متجر"]) assert.equal(checkStore({ ...form, handle }, none).handle, "invalid");
  assert.equal(checkStore({ ...form, name: "x".repeat(81) }, none).name, "long");
});

test("only what changed is sent, and the address keeps its other details", async () => {
  const { calls, send } = server({ ...place, city: "جدة", revision: "3" });
  const saved = await saveStore(at, { ...storeFormOf(stored, "ar"), city: "جدة" }, stored, send);
  assert.equal(saved.refusal, "");
  assert.equal(saved.stored.place?.city, "جدة");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.address, "/api/vendor/store/s/locations/l-1");
  assert.equal(calls[0]!.body.revision, "2");
  assert.deepEqual([calls[0]!.body.location.buildingNumber, calls[0]!.body.location.latitude, "main" in calls[0]!.body.location], ["7", 24.7, false]);
});

test("a refused address does not hide that the name was saved", async () => {
  const page = { profile: { ...profile, name: { ar: "جديد" } }, home: { a: 1 } };
  const saved = await saveStore(at, { ...storeFormOf(stored, "ar"), name: "جديد", city: "x" }, stored, server({ revision: "4", page }, "invalid").send);
  assert.deepEqual([saved.refusal, saved.fields, saved.stored.page.revision, storeFormOf(saved.stored, "ar").name], ["invalid", { city: "invalid" }, "4", "جديد"]);
});

test("a new address carries the form's key and the store's name", async () => {
  const { calls, send } = server("lost", { rows: [{ ...place, id: "l-k", address: "شارع 2" }] });
  const saved = await saveStore(at, { ...storeFormOf({ ...stored, place: null }, "ar"), city: "الرياض", address: "شارع 2" }, { ...stored, place: null }, send);
  assert.equal(saved.stored.place?.id, "l-k");
  assert.deepEqual([calls[0]!.body.key, calls[0]!.body.location.nameAr], ["k", "متجر"]);
});

test("the page says what customers do not see yet", async () => {
  assert.equal(waiting(stored.page), "");
  assert.equal(waiting({ ...stored.page, page: { profile: { ...profile, handle: "new" }, home: { a: 1 } } }), "details");
  assert.equal(waiting({ ...stored.page, page: { profile, home: { a: 2 } } }), "website");
  const published = await publishStore(at, { ...stored.page, page: { profile, home: { a: 2 } } }, server({ live: "3" }).send);
  assert.equal(published.ok && waiting(published.value), "");
});

// ---------------------------------------------------------------- Notifications

const kind = (name: string, more: Partial<NoticeKind> = {}): NoticeKind =>
  ({ kind: name, area: "vendor", topic: "orders", titleAr: "", titleEn: "", important: false, fixed: [], on: true, email: false, sms: false, push: true, ...more });
const notices: Notices = { revision: "4", quiet: false, quietFrom: "22:00", quietTo: "07:00", kinds: [
  ...Object.values(drawnNotices).flat().map(name => kind(name, name.includes(".pay") ? { fixed: ["on"], important: name.endsWith("received") } : {})), kind("vendor.stock.low"),
] };

test("notices: only what was changed is sent, and what is locked never", async () => {
  const form = noticesFormOf(notices), { calls, send } = server({ ...notices, revision: "5" });
  form.choices["vendor.order.new"]!.email = true;
  form.choices["vendor.payout.sent"]!.on = false;
  const answer = await saveNotices("a1", notices, { ...form, quietTo: "08:30" }, send);
  assert.equal(answer.ok, true);
  assert.deepEqual(calls, [{ method: "POST", address: "/api/notifications/settings", body: { revision: "4", quietTo: "08:30", choices: { "vendor.order.new": { email: true } } } }]);
});

test("notices: the quiet hours need two different times", () => {
  const form = noticesFormOf(notices);
  assert.deepEqual([form, { ...form, quietFrom: "" }, { ...form, quietTo: "" }, { ...form, quietTo: "22:00" }].map(quietError), ["", "from", "to", "same"]);
});

test("notices: after a lost answer a change counts only when all of it is stored", async () => {
  const form = { ...noticesFormOf(notices), quiet: true, quietFrom: "23:00" };
  const after = async (now: Notices) => { const answer = await saveNotices("a1", notices, form, server("lost", now).send); return answer.ok ? "ok" : answer.code; };
  assert.equal(await after(notices), "unsaved");
  assert.equal(await after({ ...notices, revision: "5", quiet: true }), "stale");
  assert.equal(await after({ ...notices, revision: "5", quiet: true, quietFrom: "23:00" }), "ok");
});

test("notices are drawn in their cards: payments locked, a switched off alert has no channels", async () => {
  const kinds = notices.kinds.map(one => one.kind === "vendor.order.shipped" ? { ...one, on: false } : one);
  const html = await draw("store/settings-notices", "NoticeSettings", { lang: "en", account: "a1", first: { ...notices, kinds } });
  assert.match(box(html, "vendor.payment.received"), /disabled/);
  assert.doesNotMatch(box(html, "vendor.order.new"), /disabled/);
  assert.doesNotMatch(html, /vendor\.stock\.low/);
  assert.match(html, /aria-label="Order shipped: Email" disabled/);
  assert.match(html, /aria-label="New order: Email"\/?>/);
  assert.match(html, /New payment received <span class="badge">Important/);
  assert.match(html, /These alerts are not sent yet/);
  assert.match(html, /These channels do not send anything yet/);
});

// ---------------------------------------------------------------- Security

const began = "2026-12-01T09:00:00Z";
const security: Security = { passwordChangedAt: began, twoStep: { on: false, since: null, recoveryCodesLeft: 0, available: true }, history: [{ id: "h1", event: "signed_in", detail: null, device: "chrome/windows", at: began }],
  sessions: [{ id: "s2", device: "safari/ios", current: false, startedAt: began, usedAt: began }, { id: "s1", device: "chrome/windows", current: true, startedAt: began, usedAt: began }] };

test("security: the wrong box and the time to wait are named", async () => {
  const refusing = (status: number, body: object) => async () => Response.json(body, { status });
  const input = { password: "old", newPassword: "new" };
  assert.deepEqual(await changeSecurity("a1", "password", input, security, refusing(403, { error: "wrong", field: "password" })), { ok: false, code: "wrong", fields: { password: "wrong" } });
  assert.deepEqual(await changeSecurity("a1", "password", input, security, refusing(429, { error: "too_many", retryAfterMs: 61_000 })), { ok: false, code: "too_many", fields: { minutes: "2" } });
});

test("security: after a lost answer the page is read, nothing is guessed", async () => {
  type Step = Parameters<typeof changeSecurity>[1];
  const after = async (step: Step, body: Record<string, string>, now: object | string) => { const answer = await changeSecurity("a1", step, body, security, server("lost", now).send); return answer.ok ? answer.value.next : answer.code; };
  const on = { ...security, twoStep: { ...security.twoStep, on: true } }, alone = { ...security, sessions: security.sessions.slice(1) };
  assert.equal(await after("password", {}, security), "unsaved");
  assert.equal(await after("password", {}, { ...security, passwordChangedAt: "2026-12-25T09:00:00Z" }), "done");
  assert.equal(await after("password", {}, "signed_out"), "sign-in");
  assert.equal(await after("sessions", { end: "all" }, "signed_out"), "sign-in");
  assert.equal(await after("sessions", { end: "s2" }, "signed_out"), "unconfirmed");
  assert.equal(await after("sessions", { end: "s2" }, alone), "done");
  assert.equal(await after("sessions", { end: "others" }, security), "unsaved");
  assert.equal(await after("two-step/confirm", { code: "1" }, on), "done");
  assert.equal(await after("two-step/off", {}, on), "unsaved");
  assert.equal(await after("two-step/recovery-codes", {}, on), "unconfirmed");
});

test("security is drawn for its three states, without the parts nobody built", async () => {
  const page = (first: Security) => draw("store/settings-security", "SecuritySettings", { lang: "en", account: "a1", store: "m1", least: 12, first });
  const off = await page(security), none = await page({ ...security, twoStep: { ...security.twoStep, available: false } });
  const on = await page({ ...security, twoStep: { on: true, since: began, recoveryCodesLeft: 7, available: true } });
  assert.match(off, /Turn on two-step sign-in/);
  assert.match(off, /This device: <bdi>Chrome on Windows/);
  assert.match(none, /Not available at the moment/);
  assert.doesNotMatch(none, /Turn on two-step sign-in<\/button>/);
  assert.match(on, /Recovery codes left: <bdi>7/);
  assert.match(on, /New recovery codes<\/button>/);
  for (const html of [off, none, on]) assert.doesNotMatch(html, /API|report/i);
});
