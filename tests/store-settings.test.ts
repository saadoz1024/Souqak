import assert from "node:assert/strict";
import { test } from "node:test";
import type { Member } from "../lib/server/request.ts";
import {
  addSetting, createPublicStores, createStoreSettings, openingToday, publishPage, savePage, saveSetting, stepSetting,
  type Kind,
} from "../lib/server/store-settings.ts";

const permissions = ["vendor.store.read", "vendor.store.write", "vendor.store.publish", "vendor.locations.write",
  "vendor.shipping.write", "vendor.tax.write", "vendor.investment.write", "vendor.workspace.look"];
let sent: unknown[] = [];
const member = (answer: unknown = { outcome: "ok" }): Member => ({
  accountId: "a", merchantId: "shop", memberships: [{ userId: "a", merchantId: "shop", active: true, permissions }],
  query: async (_, values = []) => { sent = values; return { rows: [{ answer }], rowCount: 1 }; },
  transaction: async () => { throw Error("not used"); },
});
const errors = async (input: unknown) => {
  const result = await savePage(member(), "1", input);
  return !result.ok && result.code === "invalid" ? result.errors : result;
};
const kindErrors = async (kind: Kind, input: unknown) => {
  const result = await saveSetting(member(), kind, "shop", "1", input);
  return !result.ok && result.code === "invalid" ? result.errors : result;
};
const key = "00000000-0000-4000-8000-000000000001";

test("opening hours in Riyadh, also past midnight", () => {
  // 25 December 2026 is a Friday. Riyadh is three hours ahead of UTC.
  const at = (time: string) => Date.parse(`2026-12-${time}:00Z`);
  const hours = { fri: [{ from: "09:00", to: "12:00" }, { from: "16:00", to: "01:00" }], sun: [{ from: "00:00", to: "00:00" }] };
  const open = (time: string) => openingToday(hours, at(time))?.open;
  assert.deepEqual(openingToday(hours, at("25T06:00")), { today: hours.fri, open: true });
  assert.deepEqual([open("25T05:59"), open("25T08:59"), open("25T09:00"), open("25T13:00")], [false, true, false, true]);
  assert.deepEqual([open("25T21:59"), open("25T22:00")], [true, false], "Saturday 00:59 still belongs to Friday");
  assert.deepEqual([open("26T20:59"), open("26T21:00"), open("27T20:59"), open("27T21:00")], [false, true, true, false]);
  assert.equal(openingToday({}, 0), null);
  assert.equal(openingToday({ mon: [] }, 0), null);
});

test("wrong page input names each field", async () => {
  assert.deepEqual(await errors({ theme: "red", colour: "x", fonts: { ar: "cairo", en: "inter" } }),
    { colour: "not_supported", theme: "invalid", "fonts.ar": "invalid" });
  assert.deepEqual(await errors({ profile: { handle: "My Shop", name: { ar: " ", en: "" }, logoFileId: "../x",
    description: { ar: "x".repeat(1001) }, contact: { phone: "123", email: "nobody" } } }), {
    "profile.handle": "invalid", "profile.name": "required", "profile.logoFileId": "invalid",
    "profile.description.ar": "too_long", "profile.contact.phone": "invalid", "profile.contact.email": "invalid",
  });
  for (const handle of ["ab", "a--b", "-ab", "x".repeat(41), "متجر"])
    assert.deepEqual(await errors({ profile: { handle } }), { "profile.handle": "invalid" }, handle);
  assert.deepEqual(await errors({}), { page: "required" });
  assert.deepEqual(await errors(null), { page: "required" });
  assert.deepEqual(await errors([]), { page: "invalid" });
  assert.deepEqual(await errors(JSON.parse('{"__proto__":{}}')), Object.fromEntries([["__proto__", "not_supported"]]));
});

test("a menu entry leads to a known kind and never to an address", async () => {
  const menu = (to: unknown) => errors({ menu: [{ label: { ar: "أ" }, to }] });
  assert.deepEqual(await menu("https://example.invalid"), { "menu.0.to": "invalid" });
  assert.deepEqual(await menu({ kind: "url", id: "https://example.invalid" }),
    { "menu.0.to.id": "not_supported", "menu.0.to.kind": "invalid" });
  assert.deepEqual(await menu({ kind: "product", id: "javascript:x" }), { "menu.0.to.id": "invalid" });
  assert.deepEqual(await menu({ kind: "category" }), { "menu.0.to.id": "required" });
  assert.deepEqual(await menu({ kind: "home", id: "x" }), { "menu.0.to.id": "not_supported" });
  assert.deepEqual(await errors({ menu: Array(13).fill({ label: { ar: "أ" }, to: { kind: "home" } }) }), { menu: "too_many" });
});

test("hours are in order and never overlap", async () => {
  const day = (...periods: string[][]) => errors({ profile: { hours: { mon: periods.map(([from, to]) => ({ from, to })) } } });
  assert.deepEqual(await day(["09:00", "13:00"], ["12:00", "18:00"]), { "profile.hours.mon": "invalid" });
  assert.deepEqual(await day(["20:00", "02:00"], ["21:00", "23:00"]), { "profile.hours.mon": "invalid" });
  assert.deepEqual(await day(["9:00", "24:00"]), { "profile.hours.mon.0.from": "invalid", "profile.hours.mon.0.to": "invalid" });
  assert.ok((await day(["09:00", "13:00"], ["13:00", "02:00"]) as { ok?: boolean }).ok);
});

test("invisible direction marks go and other control characters are refused", async () => {
  assert.ok((await savePage(member(), "1", { profile: { name: { ar: "\u200Fأرز\u202E ", en: "" } } })).ok);
  assert.deepEqual(JSON.parse(sent[2] as string), { profile: { name: { ar: "أرز", en: "" } } });
  assert.deepEqual(await errors({ profile: { name: { ar: "a\u0000b" } } }), { "profile.name.ar": "invalid" });
  assert.deepEqual(await errors({ profile: { name: { ar: "a\nb" } } }), { "profile.name.ar": "invalid" });
  assert.ok((await savePage(member(), "1", { profile: { description: { ar: "a\r\nb" } } })).ok);
  assert.deepEqual(JSON.parse(sent[2] as string).profile.description.ar, "a\nb");
});

test("wrong settings name each field", async () => {
  assert.deepEqual(await kindErrors("location", { country: "Saudi", latitude: 91, buildingType: "tent" }), {
    country: "invalid", city: "required", address: "required", latitude: "invalid", buildingType: "invalid" });
  const place = { country: "SA", city: "Abha", address: "x" };
  assert.deepEqual(await kindErrors("location", { ...place, latitude: 1 }), { nameAr: "required", longitude: "required" });
  assert.deepEqual(await kindErrors("shipping", { daysFrom: 3, daysTo: 1 }), { daysTo: "invalid" });
  assert.deepEqual(await kindErrors("shipping", { daysTo: 1, maxGrams: 0.5 }), { maxGrams: "invalid" });
  assert.deepEqual(await kindErrors("shipping", { daysTo: 1 }), { daysFrom: "required" });
  assert.deepEqual(await kindErrors("zone", { country: "SA", priceMinor: 9.5 }), { priceMinor: "invalid" });
  assert.deepEqual(await kindErrors("carrier", { company: "custom", pricing: "flat" }), { nameAr: "required", flatMinor: "required" });
  assert.deepEqual(await kindErrors("carrier", { company: "dhl", pricing: "flat" }), { pricing: "not_supported" });
  assert.deepEqual(await kindErrors("carrier", {}), { company: "required" });
  for (const taxNumber of ["400000000000003", "30000000000003", "3000000000000O3"])
    assert.deepEqual(await kindErrors("tax", { taxNumber }), { taxNumber: "invalid" });
  assert.deepEqual(await kindErrors("investment", { sharePercent: 50, goal: "x" }), { sharePercent: "invalid" });
});

test("versions, keys and buttons are checked before the database is asked", async () => {
  sent = ["untouched"];
  for (const revision of [undefined, 1, "-1", "01", "x"]) assert.ok(!(await publishPage(member(), revision)).ok);
  assert.deepEqual(await addSetting(member(), "zone", "again", {}), { ok: false, code: "invalid", errors: { key: "invalid" } });
  assert.deepEqual(await stepSetting(member(), "zone", "z", "publish", "1"),
    { ok: false, code: "invalid", errors: { action: "invalid" } });
  assert.deepEqual(sent, ["untouched"]);
});

test("database trouble is never reported as saved or as not saved", async () => {
  const failing = (error: unknown) => ({ ...member(), query: async () => { throw error; } });
  const code = async (error: unknown) => (await savePage(failing(error), "1", { theme: "blue" }) as { code: string }).code;
  assert.equal(await code(Error("server detail")), "unavailable");
  assert.equal(await code(Object.assign(Error(), { code: "COMMIT_UNKNOWN" })), "unconfirmed");
  assert.equal((await savePage(member({ outcome: "strange" }), "1", { theme: "blue" }) as { code: string }).code, "unavailable");
});

test("the addresses are closed to other sites, other stores and strange requests", async () => {
  const origin = "https://souqak.test";
  const handle = createStoreSettings(async headers => headers.get("cookie") ? member() : null, origin);
  const send = async (init: RequestInit & { headers?: Record<string, string> } = {}, path: string[] = [], store = "shop", search = "") =>
    (await handle(new Request(`${origin}/x${search}`, { ...init,
      headers: { host: "souqak.test", cookie: "x", origin, "content-type": "application/json", ...init.headers } }), store, path)).status;
  const post = (body: string, headers = {}) => ({ method: "POST", body, headers });
  assert.equal(await send({ method: "DELETE" }), 405);
  assert.equal(await send({ method: "GET" }, ["zones", "z-1"]), 405);
  assert.equal(await send({ headers: { host: "elsewhere.test" } }), 403);
  assert.equal(await send(post("{}", { origin: "https://elsewhere.test" })), 403);
  assert.equal(await send({ headers: { cookie: "" } }), 401);
  assert.equal(await send({}, [], "other-shop"), 403);
  assert.equal(await send({}, [], "shop", "?x=1"), 400);
  assert.equal(await send(post("{}", { "content-type": "text/plain" })), 415);
  assert.equal(await send(post("[]")), 400);
  assert.equal(await send(post(JSON.stringify({ x: "y".repeat(131_072) }))), 400);
  assert.equal(await send(post(`{"action":"approve"}`)), 400);
  const guest = createPublicStores(async () => ({ rows: [], rowCount: 0 }), origin);
  const ask = async (method: string, path: string[]) =>
    (await guest(new Request(`${origin}/x`, { method, headers: { host: "souqak.test" } }), path)).status;
  assert.deepEqual([await ask("POST", []), await ask("GET", ["Cedar"]), await ask("GET", ["cedar", "tax"])], [405, 404, 404]);
});
