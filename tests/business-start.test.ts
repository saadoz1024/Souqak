// "Your application" of a supplier, a factory and an investor: what the page shows for each state, read from the real server code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterBegin, beginApplication, detailPage, enteredOf, listingPage, mayChange, nextPage, startPage, wantsDocuments } from "../lib/business-start.ts";
import { businessStart } from "../lib/server/business-start.ts";
import type { App } from "../lib/server/request.ts";
import { component } from "./fixtures/draw.ts";

const person = { fullName: "Invented Person", phone: "+966500000000", language: "en" }, store = { name: "Invented Works", link: "invented-works", description: "x" };
const all = { person, activities: ["home"], store, address: { country: "sa", city: "Riyadh" } };
const application = (change: object) => ({ id: "app-1", kind: "supplier", status: "draft", revision: "3", steps: all, reason: null, sentAt: null, storeId: null, ...change });
type Shop = { id: string; name: { ar: string; en: string }; active: boolean; permissions: string[] };
const works = (id: string, right: string, active = true): Shop => ({ id, name: { ar: "ورشة", en: "Works" }, active, permissions: [right] });

/** The running app with one signed-in person. The database answers what the functions of the migrations answer. */
function running({ own = null, shops = [], profile = {}, signedIn = true, down = false }: { own?: object | null; shops?: Shop[]; profile?: object; signedIn?: boolean; down?: boolean }) {
  const query = async (text: string) => {
    if (down) throw Object.assign(new Error("down"), { code: "57P01" });
    if (text.includes("own_application")) return { rows: [{ answer: { outcome: "ok", application: own } }] };
    if (text.includes("read_business_profile")) return { rows: [{ answer: { outcome: "ok", profile } }] };
    throw new Error("Not asked for: " + text);
  };
  const who = {
    businesses: async () => signedIn ? shops : null,
    person: async () => signedIn ? { accountId: "person-1", query } : null,
    member: async (_: Headers, id: string) => ({ accountId: "person-1", merchantId: id, query,
      memberships: [{ userId: "person-1", merchantId: id, permissions: shops.find(shop => shop.id === id)?.permissions ?? [], active: true }] }),
  };
  return async () => ({ who }) as unknown as App;
}
const read = (kind: "supplier" | "factory" | "investor", state: Parameters<typeof running>[0], asked = "") => businessStart(new Headers(), kind, asked, running(state));

test("each kind has its own page, and only a supplier and a factory are listed", () => {
  assert.deepEqual([startPage("supplier"), startPage("factory"), startPage("investor"), startPage("vendor")], ["/supplier/start", "/factory/start", "/investor/start", "/vendor/start"]);
  assert.deepEqual([listingPage("supplier", "s1"), listingPage("factory", "f 1"), listingPage("investor", "i1")], ["/supplier/settings?store=s1", "/factory/settings?store=f%201", null]);
});

test("the next page is the first step without anything, and none once only the documents are left", () => {
  const { person: _, ...noPerson } = all, { activities: __, ...noActivity } = all, { address: ___, ...noAddress } = all;
  assert.equal(nextPage("factory", noPerson), "/vendor/register/account?kind=factory");
  assert.equal(nextPage("factory", noActivity), "/vendor/register/activity");
  assert.equal(nextPage("factory", noAddress), "/vendor/register/address");
  assert.equal(nextPage("factory", all), null);
  assert.deepEqual(enteredOf(noAddress), { person: true, activities: true, store: true, address: false });
  assert.equal(detailPage("investor", "person"), "/vendor/register/account?kind=investor");
});

test("after starting, somebody goes to the first empty step, or to the page of the application they already had", () => {
  assert.equal(afterBegin({ kind: "supplier", steps: {} }), "/vendor/register/account?kind=supplier");
  assert.equal(afterBegin({ kind: "vendor", steps: all }), "/vendor/start");
});

test("starting names the kind and the account, and a lost answer is not taken for a yes", async () => {
  const asked: { address: string; init: RequestInit }[] = [];
  const good = await beginApplication("person-1", "investor", async (address, init) => { asked.push({ address, init }); return Response.json({ result: application({ kind: "investor" }) }); });
  assert.equal(good.ok, true);
  assert.equal(asked[0].address, "/api/applications");
  assert.equal(asked[0].init.body, JSON.stringify({ kind: "investor" }));
  const lost = await beginApplication("person-1", "investor", async () => { throw new TypeError("offline"); });
  assert.deepEqual(lost, { ok: false, code: "unconfirmed", fields: {} });
});

test("a complete draft asks for the documents, an unfinished one does not", async () => {
  const full = await read("supplier", { own: application({}) }), { address: _, ...part } = all;
  const open = await read("supplier", { own: application({ steps: part }) });
  assert.ok(full.kind === "open" && open.kind === "open");
  assert.equal(wantsDocuments(full.start), true);
  assert.equal(full.start.name?.en, "Invented Works");
  assert.equal(wantsDocuments(open.start), false);
  assert.equal(open.start.next, "/vendor/register/address");
});

test("sent, sent back and refused are told apart, and a reason is shown only for the last two", async () => {
  const phase = async (status: string) => { const screen = await read("factory", { own: application({ kind: "factory", status, reason: "Blurred scan" }) }); assert.ok(screen.kind === "open"); return screen.start; };
  const [sent, back, no] = [await phase("submitted"), await phase("more"), await phase("refused")];
  assert.deepEqual([sent.phase, back.phase, no.phase], ["checking", "correction", "refused"]);
  assert.deepEqual([mayChange(sent), mayChange(back), mayChange(no)], [false, true, false]);
  assert.deepEqual([sent.application?.reason, back.application?.reason, no.application?.reason], [null, "Blurred scan", "Blurred scan"]);
  assert.equal(wantsDocuments(sent), false);
});

test("an approved business shows whether it is listed; an investor is never listed", async () => {
  const profile = { listed: false, missing: ["city", "products"], stopped: false };
  const factory = await read("factory", { own: application({ kind: "factory", status: "approved" }), shops: [works("f1", "factory.profile.read")], profile });
  const investor = await read("investor", { shops: [works("i1", "investor.store.read")] });
  assert.ok(factory.kind === "open" && investor.kind === "open");
  assert.deepEqual([factory.start.phase, factory.start.store, factory.start.listing], ["approved", "f1", { listed: false, missing: 2, stopped: false }]);
  assert.equal(investor.start.listing, null);
  // Without the right to the profile nothing is said about it.
  const helper = await read("factory", { shops: [works("f1", "factory.order.read")] });
  assert.ok(helper.kind === "open");
  assert.equal(helper.start.listing, null);
});

test("one open application at a time: another kind is named, not hidden", async () => {
  assert.deepEqual(await read("investor", { own: application({ status: "submitted" }) }), { kind: "elsewhere", other: "supplier" });
  assert.deepEqual(await read("investor", { own: application({ status: "refused" }) }), { kind: "none", account: "person-1" });
  assert.deepEqual(await read("investor", {}), { kind: "none", account: "person-1" });
});

test("the day and the time of sending stand apart with the comma of the language", async () => {
  const { BusinessApplication } = await component("store/business-start");
  const sent = await read("supplier", { own: application({ status: "submitted", sentAt: "2026-12-25T02:07:00Z" }) });
  assert.ok(sent.kind === "open");
  const words = (lang: "ar" | "en") => renderToStaticMarkup(createElement(BusinessApplication, { lang, own: sent.start })).replace(/<[^>]*>/g, "");
  assert.match(words("ar"), /أُرسل في 25 ديسمبر 2026، 05:07 ص/);
  assert.match(words("en"), /Sent on 25 December 2026, 05:07 AM/);
});

test("no session, a foreign business, a closed one, several, and a database that is down", async () => {
  assert.deepEqual(await read("factory", { signedIn: false }), { kind: "signed_out" });
  assert.deepEqual(await read("factory", { shops: [works("f1", "factory.profile.read")] }, "f2"), { kind: "denied" });
  assert.equal((await read("factory", { shops: [works("f1", "factory.profile.read", false)] })).kind, "shut");
  assert.equal((await read("factory", { shops: [works("f1", "factory.profile.read"), works("f2", "factory.profile.read")] })).kind, "choose");
  assert.equal((await read("factory", { down: true })).kind, "failed");
  assert.deepEqual(await businessStart(new Headers(), "factory", "", async () => null), { kind: "closed" });
});
