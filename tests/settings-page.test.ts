// The settings pages: what they check before sending, what they say after a lost answer, and what they draw. No server and no browser.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { component } from "./fixtures/draw.ts";
import {
  changeSecurity, checkStore, colourOf, drawnNotices, fieldsOf, listed, minorOf, noticesFormOf, onWhite, pictureFault, pictureRules, publishStore, quietError, readable, readInvestment, rewrite, riyals, saveConsent, saveInvestment, saveLook,
  saveNotices, saveStore, storeFormOf, uploadPicture, waiting, whyHidden, type Consent, type Investment, type Location, type NoticeKind, type Notices, type Security, type StoreStored,
} from "../lib/settings.ts";
import { canEdit, changeCoupon, couponFormOf, createCoupon, readCoupon, type Coupon } from "../lib/coupons.ts";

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
  assert.equal(riyals(123_405), "1234.05");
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

test("the agreement says what each switch shows to investors", async () => {
  const consent: Consent = { sales: true, growth: false, orders: false, products: false, revision: "1", agreedAt: null };
  const html = await draw("store/settings", "InvestmentProfile", { lang: "en", account: "a1", store: "m1", offer: null, consent, mayConsent: false });
  assert.match(html, /<b>Sales growth<\/b><span class="hint" id="seen-growth-hint">How fast sales grow, and also orders and each product if those are on too/);
  assert.match(html, /new customers, and the shares of repeat purchases and returns/);
  assert.match(box(html, "seen-sales"), /disabled/);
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
  const page = (first: Security) => draw("store/settings-security", "SecuritySettings", { lang: "en", account: "a1", least: 12, first });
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

test("security: the button to the alerts leads to the page of this kind of business, and without a page there is no button", async () => {
  const page = (more: object) => draw("store/settings-security", "SecuritySettings", { lang: "en", account: "a1", least: 12, first: security, ...more });
  assert.match(await page({ notices: "/supplier/settings?store=s-1&tab=notifications" }), /href="\/supplier\/settings\?store=s-1&amp;tab=notifications">Alert settings/);
  assert.doesNotMatch(await page({}), /Alert settings|\/vendor\//);
});

// ---------------------------------------------------------------- Coupons

const coupon: Coupon = { id: "c-1", name: "Winter", code: "WINTER", kind: "percent", value: 10, currency: "SAR", startsOn: "2026-12-01", endsOn: "2026-12-31", minimumMinor: 5000, useLimit: 100, personLimit: null,
  products: ["p1"], status: "running", used: 3, discountedMinor: 4500, revision: "2" };

test("coupons: the form follows the server's rules", () => {
  const good = { name: " Winter ", code: "winter", kind: "percent", value: "\u0661\u0660%", useLimit: "", startsOn: "2026-12-01", endsOn: "2026-12-01" } as const;
  assert.deepEqual(readCoupon(good, null), { body: { name: "Winter", code: "WINTER", kind: "percent", value: 10, currency: "SAR", startsOn: "2026-12-01", endsOn: "2026-12-01" } });
  assert.equal(readCoupon({ ...good, kind: "amount", value: "12.50" }, null).body?.value, 1250);
  assert.deepEqual(readCoupon({ ...good, name: "", code: "a b", value: "101", useLimit: "0", endsOn: "2026-11-30" }, null).errors, { name: "required", code: "invalid", value: "percent", useLimit: "invalid", endsOn: "before_start" });
  assert.deepEqual(readCoupon({ ...good, kind: "amount", value: "0" }, null).errors, { value: "amount" });
});

test("coupons: terms without a box stay as they are stored", () => {
  const { body } = readCoupon({ ...couponFormOf(coupon, ""), name: "Snow" }, coupon);
  assert.deepEqual([body?.name, body?.minimumMinor, body?.products, body?.useLimit, body && "personLimit" in body], ["Snow", 5000, ["p1"], 100, false]);
});

test("coupons: a lost answer is asked for again with the same key, a change is read", async () => {
  const body = readCoupon(couponFormOf(coupon, ""), coupon).body!, made = server("lost", { coupon });
  assert.equal((await createCoupon("a1", "m1", "k1", body, made.send)).ok, true);
  assert.deepEqual(made.calls.map(({ method, body: sent }) => [method, sent.key]), [["POST", "k1"], ["POST", "k1"]]);
  const stopped = server("lost", { coupon: { ...coupon, status: "stopped", revision: "3" }, history: [] }), answer = await changeCoupon("a1", "m1", coupon, "stop", undefined, stopped.send);
  assert.equal(answer.ok && answer.value.status, "stopped");
  assert.deepEqual(stopped.calls[0], { method: "POST", address: "/api/vendor/coupons/m1/c-1", body: { action: "stop", revision: "2" } });
  const same = await changeCoupon("a1", "m1", coupon, "stop", undefined, server("lost", { coupon, history: [] }).send);
  assert.equal(!same.ok && same.code, "unsaved");
});

test("coupons are drawn with only the buttons that this person may press", async () => {
  const page = (rows: Coupon[], may: { write: boolean; publish: boolean }) => draw("store/coupons", "Coupons", { lang: "en", account: "a1", store: "m1", today: "2026-12-25", may, shown: { view: "coupons", search: "", status: "", page: 1, size: 10, total: 12, rows } });
  const all = await page([coupon, { ...coupon, id: "c-2", code: "DRAFT", status: "draft" }], { write: true, publish: true }), writer = await page([coupon], { write: true, publish: false }), reader = await page([coupon], { write: false, publish: false });
  assert.match(all, /aria-label="Stop WINTER"/);
  assert.match(all, /aria-label="Start DRAFT"/);
  assert.match(all, /Showing 1 to 10 of 12 results/);
  assert.match(all, /href="\/vendor\/coupons\?store=m1&amp;page=2"/);
  assert.match(writer, /Add coupon/);
  assert.doesNotMatch(writer, /Edit WINTER|Stop WINTER/);
  assert.doesNotMatch(reader, /Add coupon|Edit |Stop /);
  assert.equal(canEdit({ ...coupon, status: "draft" }, { write: true, publish: false }), true);
  const uses = await draw("store/coupons", "Coupons", { lang: "ar", account: "a1", store: "m1", today: "", may: { write: false, publish: false }, shown: { view: "uses", search: "", status: "", page: 1, size: 10, total: 1,
    rows: [{ orderId: "o-7", couponId: "c-1", code: "WINTER", beforeMinor: 17000, discountMinor: 1700, afterMinor: 15300, usedAt: began, released: true }] } });
  assert.match(uses, /o-7/);
  assert.match(uses, /153 ر\.س/);
  assert.match(uses, /أُعيد الاستخدام/);
});

// ---------------------------------------------------------------- The logo and the cover (V048)

const logo = "f-00000000-0000-4000-8000-000000000001", cover = "f-00000000-0000-4000-8000-000000000002";
const pictured: StoreStored = { ...stored, page: { ...stored.page, page: { profile: { ...profile, logoFileId: logo, coverFileId: cover }, home: { a: 1 } } } };

test("pictures: only a changed one is sent, and taking one away sends null", async () => {
  const form = storeFormOf(pictured, "ar"), answer = { revision: "4", page: { profile: { ...profile, coverFileId: cover } } };
  const named = server(answer);
  await saveStore(at, { ...form, name: "جديد" }, pictured, named.send);
  assert.deepEqual(Object.keys(named.calls[0]!.body.page.profile), ["name", "handle", "description"], "a picture that stayed is not sent");
  const gone = server(answer), saved = await saveStore(at, { ...form, logoFileId: "" }, pictured, gone.send);
  assert.deepEqual([gone.calls[0]!.body.page.profile.logoFileId, "coverFileId" in gone.calls[0]!.body.page.profile], [null, false]);
  assert.deepEqual([storeFormOf(saved.stored, "ar").logoFileId, storeFormOf(saved.stored, "ar").coverFileId], ["", cover]);
});

test("pictures: after a lost answer a new one counts only when it is stored", async () => {
  const form = { ...storeFormOf(stored, "ar"), logoFileId: logo };
  const lost = await saveStore(at, form, stored, server("lost", stored.page).send);
  assert.deepEqual([lost.refusal, storeFormOf(lost.stored, "ar").logoFileId], ["unsaved", ""]);
  const kept = await saveStore(at, form, stored, server("lost", { ...pictured.page, revision: "4", page: { profile: { ...profile, logoFileId: logo } } }).send);
  assert.deepEqual([kept.refusal, storeFormOf(kept.stored, "ar").logoFileId], ["", logo]);
});

test("pictures: a refused one is named at its own box, when saving and when publishing", async () => {
  const refusing = async () => Response.json({ error: "invalid", fields: { "profile.coverFileId": "invalid" } }, { status: 422 });
  const saved = await saveStore(at, { ...storeFormOf(stored, "ar"), coverFileId: cover }, stored, refusing);
  assert.deepEqual([saved.refusal, saved.fields], ["invalid", { coverFileId: "invalid" }]);
  const published = await publishStore(at, pictured.page, refusing);
  assert.deepEqual(published.ok || fieldsOf(published.fields), { coverFileId: "invalid" });
});

test("pictures: a file that cannot be taken is told before it is sent", () => {
  const { limits } = pictureRules, file = (type: string, size: number) => pictureFault({ type, size }, limits);
  assert.deepEqual([file("image/png", 1), file("image/gif", limits.maxBytes), file("image/jpeg", limits.maxBytes + 1), file("image/webp", 1), file("", 1), file("image/png", 0)],
    ["", "", "too_large", "wrong_type", "wrong_type", "broken"]);
});

test("pictures: a file goes to the drafts of this store with its key, and a broken upload is not a refusal", async () => {
  type Sent = { method: string; address: string; headers: Record<string, string>; file: unknown };
  const sent: Sent[] = [], answers: (Response | null)[] = [];
  class Request {
    upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
    status = 0; responseText = ""; onload = () => {}; onerror = () => {};
    now: Sent = { method: "", address: "", headers: {}, file: null };
    open(method: string, address: string) { Object.assign(this.now, { method, address }); }
    setRequestHeader(name: string, value: string) { this.now.headers[name.toLowerCase()] = value; }
    async send(file: unknown) {
      sent.push({ ...this.now, file });
      this.upload.onprogress?.({ loaded: 1, total: 3 });
      const answer = answers.shift();
      if (!answer) return this.onerror();
      this.status = answer.status;
      this.responseText = await answer.text();
      this.onload();
    }
  }
  const before = globalThis.XMLHttpRequest, far: number[] = [];
  globalThis.XMLHttpRequest = Request as unknown as typeof XMLHttpRequest;
  try {
    const file = new File(["made-up"], "شعار مختلق.png", { type: "image/png" }), go = () => uploadPicture("made-up-person", "made-up-store", file, "made-up-key", percent => far.push(percent));
    answers.push(Response.json({ result: { id: logo, scan: "waiting" } }, { status: 201 }), Response.json({ error: "closed" }, { status: 503 }), new Response("<html>", { status: 502 }), null);
    const [taken, closed, proxy, broken] = [await go(), await go(), await go(), await go()];
    assert.deepEqual(taken, { ok: true, value: { id: logo, scan: "waiting" } });
    assert.deepEqual([closed, proxy, broken].map(answer => answer.ok || answer.code), ["closed", "unconfirmed", "unconfirmed"]);
    assert.deepEqual([sent[0]!.method, sent[0]!.address, sent[0]!.file === file, far[0]], ["POST", "/api/files/of/made-up-store/store-picture", true, 33]);
    assert.deepEqual(sent[0]!.headers, { "x-souqak-account": "made-up-person", "content-type": "image/png", "x-file-name": encodeURIComponent(file.name), "x-upload-key": "made-up-key" });
  } finally { globalThis.XMLHttpRequest = before; }
});

test("pictures: a hidden one says why, and only what the server said", async () => {
  const why = (status: number, body: object) => whyHidden("a", "s", logo, async address => { assert.equal(address, `/api/files/${logo}?as=s`); return Response.json(body, { status }); });
  assert.deepEqual([await why(409, { error: "waiting" }), await why(409, { error: "refused" }), await why(404, { error: "missing" }), await why(503, { error: "unavailable" }), await why(403, { error: "denied" })],
    ["waiting", "refused", "missing", "failed", "failed"]);
});

test("pictures are drawn with a way in for those who may, and shown from the server", async () => {
  const props = { lang: "en", account: "a", store: "s", first: pictured, may: { page: true, seePlace: true, place: true, publish: true } };
  const html = await draw("../components/store/settings-store", "StoreSettings", props), empty = await draw("../components/store/settings-store", "StoreSettings", { ...props, first: stored });
  assert.match(html, new RegExp(`<img src="/api/files/${logo}\\?as=s" alt="The store&#x27;s logo"`));
  assert.match(html, /Change logo.*Remove<span class="spoken"> logo.*Change cover image/s);
  assert.match(empty, /No picture.*Upload logo.*No picture.*Upload cover image/s);
  assert.doesNotMatch(empty, /<img|Remove/);
  assert.match(box(html, "store-logoFileId"), /type="file"[^>]* accept="image\/jpeg,image\/png,image\/gif"/);
  assert.match(html, /Accepted formats: JPG, PNG, GIF - maximum 3\.1MB/);
  const reader = await draw("../components/store/settings-store", "StoreSettings", { ...props, may: { page: false, seePlace: true, place: true, publish: false } });
  assert.match(box(reader, "store-coverFileId"), / disabled=""/);
  assert.doesNotMatch(reader, /Remove/);
});

test("no page takes a title or another plain value from a file of the browser", () => {
  // On the server such a value is only a reference, and the tab reads "Souqak | undefined".
  const root = new URL("../app/(store)/vendor/", import.meta.url), found: string[] = [];
  const pages = ["settings", "coupons", "investment"].flatMap(name => readdirSync(new URL(name + "/", root), { recursive: true, encoding: "utf8" })
    .filter(file => file.endsWith("page.tsx")).map(file => new URL(name + "/" + file.replaceAll("\\", "/").replaceAll("[", "%5B").replaceAll("]", "%5D"), root)));
  // Ours by name, not by number: other parts of the work add pages here, and those follow the same rule.
  const names = pages.map(page => decodeURIComponent(page.pathname).split("/vendor/")[1]!.replace(/\/page\.tsx$/, ""));
  assert.deepEqual(["settings", ...["appearance", "investment", "notifications", "security", "store"].map(name => "settings/" + name), "coupons", "investment", "investment/[enquiry]"].filter(name => !names.includes(name)), []);
  for (const page of pages) {
    const text = readFileSync(page, "utf8"), used = text.replace(/import[^;]*;/g, "").replace(/"[^"\n]*"/g, '""');
    for (const [, names, from] of text.matchAll(/import \{([^}]*)\} from "(\.[^"]*\/components\/[^"]*)"/g)) {
      if (!/^"use client"/.test(readFileSync(new URL(from + ".tsx", page), "utf8"))) continue;
      for (const name of names!.split(",").map(one => one.trim()).filter(one => one && !one.startsWith("type ")))
        if ([...used.matchAll(new RegExp(`(.)\\b${name}\\b`, "g"))].some(([, sign]) => sign !== "<" && sign !== "/")) found.push(page.pathname.split("/vendor/")[1] + ": " + name);
    }
  }
  assert.deepEqual(found, []);
});

// ---------------------------------------------------------------- The pages themselves

/** What a page file gets here in the place of the session and of the database. */
const given = Object.assign(globalThis, { given: {} as { rights: string[]; page: object; places: object } }).given;
const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
registerHooks({ resolve(specifier, context, next) {
  if (!context.parentURL?.includes("/app/") || !specifier.startsWith(".")) return next(specifier, context);
  if (specifier.endsWith("/open-page")) return stand(`export const locale = async () => "en";
    export const openVendorPage = async () => ({ lang: "en", member: { accountId: "a1" }, business: { id: "m1", permissions: globalThis.given.rights }, frame: content => content })`);
  if (specifier.endsWith("/server/store-settings")) return stand("export const readPage = async () => globalThis.given.page; export const readSettings = async () => globalThis.given.places");
  try { return next(specifier + ".tsx", context); } catch { return next(specifier + ".ts", context); }
} });
async function drawPage(file: string, now: typeof given) {
  Object.assign(given, now);
  const { default: Page } = await import(new URL("../app/(store)/vendor/" + file + "/page.tsx", import.meta.url).href);
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ store: "m1" }) }));
}

test("store details: whoever may not read the branches gets the page without the address, and is offered no saving of it", async () => {
  const page = { ok: true, value: { revision: "3", page: { profile: { name: { en: "Shop" }, handle: "shop", description: null }, home: {} }, live: null } }, denied = { ok: false, code: "denied" }, failed = { ok: false, code: "failed" };
  const places = { ok: true, value: { rows: [] } }, rights = ["vendor.store.read", "vendor.store.write", "vendor.locations.write"];
  const parts = (html: string) => ["store-name", "store-city", "Save changes", "You can only read this"].filter(part => html.includes(part));
  assert.deepEqual(parts(await drawPage("settings/store", { rights, page, places })), ["store-name", "store-city", "Save changes"]);
  assert.deepEqual(parts(await drawPage("settings/store", { rights, page, places: denied })), ["store-name", "Save changes"]);
  // The right to change an address that nobody shows is no right on this page.
  assert.deepEqual(parts(await drawPage("settings/store", { rights: ["vendor.store.read", "vendor.locations.write"], page, places: denied })), ["store-name", "You can only read this"]);
  // Everything else is refused as before.
  for (const now of [{ page, places: failed }, { page: denied, places }, { page: denied, places: denied }, { page: failed, places }]) assert.deepEqual(parts(await drawPage("settings/store", { rights, ...now })), []);
});

test("the settings home shows a card only to whoever may open the page behind it", async () => {
  const home = (rights: string) => drawPage("settings", { rights: rights.split(" "), page: {}, places: {} });
  const cards = (html: string) => [...html.matchAll(/ href="\/vendor\/(?:settings\/)?([a-z]+)\?store=m1"/g)].map(([, name]) => name).join(" ");
  const shown = {
    "vendor.investment.write": "investment", "vendor.investment.read": "investment", "vendor.investment.consent": "investment",
    "vendor.catalog.read": "products", "vendor.store.read": "shipping store", "vendor.workspace.look": "appearance",
    // The plan asks for both of its rights. The documents lead to the home page, which asks for the first of them.
    "business.plan.manage": "", "vendor.setup.read": "documents", "vendor.setup.read business.plan.manage": "plan documents",
    "vendor.order.read": "",
  };
  // The notices and the security of a person are no matter of the store.
  for (const [rights, names] of Object.entries(shown)) assert.equal(cards(await home(rights)), (names + " notifications security").trim(), rights);
  assert.equal(cards(await home(Object.keys(shown).join(" "))), "investment products plan documents shipping appearance store notifications security");
  assert.doesNotMatch(await home("vendor.order.read"), /<ul/, "no empty list");
});
