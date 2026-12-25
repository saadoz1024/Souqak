// The public store pages without a server: addresses, hours, places and following. Run: node --test tests/store-page.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  branchesAddress, categoryName, doorWords, hoursWords, inWords, mapPlace, pictureAddress, placeWords, productsQuestion, setFollow,
  storeAddress, wantedProducts, withOpenPictures, type Branch,
} from "../lib/store-page.ts";

const query = (text: string) => new URLSearchParams(text);
const branch: Branch = {
  id: "main", name: { ar: "الفرع الرئيسي", en: "Main branch" }, country: "SA", city: "الرياض", address: "طريق الملك فهد",
  postalCode: "12211", buildingNumber: "7700", phone: "+966500000000", pictureFileId: null, latitude: null, longitude: null, opening: null,
};

test("a store page shows its products only when the address names a category", () => {
  assert.equal(wantedProducts(query("")), null);
  assert.equal(wantedProducts(query("q=milk&page=2")), null);
  assert.deepEqual(wantedProducts(query("category=all")), { category: null, q: "", sort: "", page: 1 });
  assert.deepEqual(wantedProducts(query("category=dairy&q=%20milk%20&sort=price-asc&page=3")),
    { category: "dairy", q: "milk", sort: "price-asc", page: 3 });
});

test("a sort or page that is not one of ours falls back", () => {
  assert.deepEqual(wantedProducts(query("category=dairy&sort=newest&page=0")), { category: "dairy", q: "", sort: "", page: 1 });
  assert.equal(wantedProducts(query("category=dairy&page=99999"))!.page, 1);
  assert.equal(wantedProducts(query("category=dairy&page=2x"))!.page, 1);
});

test("an address and what it asks for fit each other", () => {
  assert.equal(storeAddress("noor-store"), "/stores/noor-store");
  assert.equal(branchesAddress("noor-store"), "/stores/noor-store/branches");
  assert.equal(storeAddress("noor-store", { category: null }), "/stores/noor-store?category=all");
  const wanted = { category: "dairy", q: "حليب & more", sort: "rating", page: 2 };
  assert.deepEqual(wantedProducts(new URL("http://x" + storeAddress("noor-store", wanted)).searchParams), wanted);
});

test("the question to the catalogue names the store by its id", () => {
  assert.equal(productsQuestion("store-1", { category: null, q: "", sort: "", page: 1 }).toString(), "store=store-1&page=1");
  assert.equal(productsQuestion("store-1", { category: "dairy", q: "milk", sort: "rating", page: 2 }).toString(),
    "store=store-1&page=2&category=dairy&q=milk&sort=rating");
});

test("a name in one language is shown in both", () => {
  assert.equal(inWords({ ar: "متجر نور", en: "" }, "en"), "متجر نور");
  assert.equal(inWords({ ar: "", en: "Noor" }, "ar"), "Noor");
  assert.equal(inWords({ ar: "متجر نور", en: "Noor" }, "en"), "Noor");
  assert.equal(inWords(null, "ar"), "");
});

test("a category has its name, and an unknown one its own word", () => {
  assert.equal(categoryName("electronics", "ar"), "إلكترونيات");
  assert.equal(categoryName("kitchen", "en"), "Kitchenware");
  assert.equal(categoryName("garden-tools", "en"), "garden-tools");
});

test("today's hours are said in words", () => {
  const today = [{ from: "10:00", to: "20:00" }];
  assert.equal(hoursWords({ today, open: true }, "ar"), "مفتوح من 10:00 صباحًا إلى 8:00 مساءً");
  assert.equal(hoursWords({ today, open: true }, "en"), "Open 10:00 AM to 8:00 PM");
  assert.equal(hoursWords({ today: [{ from: "00:00", to: "12:30" }], open: false }, "en"), "Open 12:00 AM to 12:30 PM");
  assert.equal(hoursWords({ today: [{ from: "09:00", to: "12:00" }, { from: "17:00", to: "02:00" }], open: false }, "en"),
    "Open 9:00 AM to 12:00 PM, then 5:00 PM to 2:00 AM the next day");
  assert.equal(hoursWords({ today: [{ from: "08:00", to: "08:00" }], open: true }, "en"), "Open 24 hours");
  assert.equal(hoursWords({ today: [], open: false }, "ar"), "مغلق اليوم");
  assert.equal(hoursWords(null, "ar"), null);
});

test("the label says how the door is now", () => {
  const today = [{ from: "10:00", to: "20:00" }];
  assert.equal(doorWords({ today, open: true }, "ar"), "مفتوح الآن");
  assert.equal(doorWords({ today, open: false }, "en"), "Closed now");
  // Closed today, but last night's hours still run after midnight.
  assert.equal(doorWords({ today: [], open: true }, "en"), "Open now");
  assert.equal(doorWords({ today: [], open: false }, "en"), null);
  assert.equal(doorWords(null, "ar"), null);
});

test("an address is one line, and only another country is named", () => {
  assert.equal(placeWords(branch, "ar"), "7700 طريق الملك فهد، الرياض، 12211");
  assert.equal(placeWords({ ...branch, country: "JO", postalCode: null, buildingNumber: null }, "en"), "طريق الملك فهد, الرياض, Jordan");
  assert.equal(placeWords({ country: null, city: null, address: null, postalCode: null, buildingNumber: null }, "ar"), "");
});

test("the way to a branch is its point, or else its address", () => {
  assert.deepEqual(mapPlace({ ...branch, latitude: "24.71", longitude: "46.67" }), { lat: 24.71, lng: 46.67 });
  assert.deepEqual(mapPlace({ ...branch, latitude: 0, longitude: 0 }), { lat: 0, lng: 0 });
  assert.deepEqual(mapPlace({ ...branch, latitude: 24.71 }), { address: "طريق الملك فهد، الرياض، 12211" });
  assert.deepEqual(mapPlace({ ...branch, latitude: 124.71, longitude: 46.67 }), { address: "طريق الملك فهد، الرياض، 12211" });
  assert.equal(mapPlace({ ...branch, address: null }), null);
});

test("a picture has an address only when the store has one", () => {
  assert.equal(pictureAddress(null), null);
  assert.equal(pictureAddress("f-1"), "/api/files/f-1");
});

type Call = { address: string; init?: RequestInit };
function server(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const send = (async (address: string, init?: RequestInit) => {
    calls.push({ address, init });
    const answer = answers.shift();
    if (!answer || answer instanceof Error) throw answer ?? new Error("no answer left");
    return answer;
  }) as typeof fetch;
  return { calls, send };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const list = (total: number, ...stores: string[]) => json(200, { result: { items: stores.map(store => ({ store, followedAt: "" })), total } });

test("following says what the server said, for the account of the page", async () => {
  const { calls, send } = server(json(200, { result: {} }));
  assert.deepEqual(await setFollow("person-1", "store-1", true, send), { followed: true });
  assert.equal(calls[0]!.address, "/api/account/followed");
  assert.equal(new Headers(calls[0]!.init!.headers).get("X-Souqak-Account"), "person-1");
  assert.equal(calls[0]!.init!.body, JSON.stringify({ store: "store-1", followed: true }));
});

test("a refusal is named and nothing is read again", async () => {
  for (const [status, code] of [[401, "signed_out"], [409, "other_account"], [403, "denied"], [404, "missing"], [409, "full"]] as const) {
    const { calls, send } = server(json(status, { error: code }));
    assert.deepEqual(await setFollow("person-1", "store-1", true, send), { problem: code });
    assert.equal(calls.length, 1);
  }
});

test("a lost answer is read again, page by page, and never shown as done", async () => {
  const done = server(new Error("lost"), list(2, "store-9", "store-1"));
  assert.deepEqual(await setFollow("person-1", "store-1", true, done.send), { followed: true });
  const later = server(new Error("lost"), list(21, "store-9"), list(21, "store-1"));
  assert.deepEqual(await setFollow("person-1", "store-1", false, later.send), { problem: "failed" });
  assert.deepEqual(later.calls.map(({ address }) => address.split("?")[1]), [undefined, "page=1&size=20", "page=2&size=20"]);
  const gone = server(new Error("lost"), list(1, "store-9"));
  assert.deepEqual(await setFollow("person-1", "store-1", false, gone.send), { followed: false });
  const unknown = server(json(503, { error: "failed" }), new Error("lost"));
  assert.deepEqual(await setFollow("person-1", "store-1", true, unknown.send), { problem: "unconfirmed" });
});

// ---- What the pages read before they draw, without Next. The database is the function `guest`.
type Rows = { rows: Record<string, unknown>[] };
const door = globalThis as unknown as { door: { guest: (sql: string, values: unknown[]) => Promise<Rows>; who: { person: () => Promise<null> } } };
const stand = (code: string) => ({ shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(code) });
const parts: Record<string, string> = {
  "next/headers": "export const cookies = async () => ({ get() {} }), headers = async () => new Headers();",
  "../../../../lib/server/request": "export const app = async () => globalThis.door;",
  "../../../../lib/dashboard-server": "export const publicSnapshot = null;",
  "../../../../lib/visitor": "export const shopVisitor = null;",
};
const hooks = registerHooks({
  resolve: (name, context, next) => parts[name] ? stand(parts[name]) : next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? name + ".ts" : name, context),
  load: (url, context, next) => !url.endsWith(".tsx") ? next(url, context) : { format: "module", shortCircuit: true, source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"),
    { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText },
});
const { read } = await import(new URL("../app/(store)/stores/[store]/open-page.tsx", import.meta.url).href) as typeof import("../app/(store)/stores/[store]/open-page.tsx");
hooks.deregister();

/** The pictures that the page gets when shoppers can open only the files in `open`. */
async function pictures(handle: string, open: string[] | Error) {
  process.env.SOUQAK_PUBLIC_STORES = "1";
  const store = { handle, name: { ar: "نور", en: "" }, description: null, logoFileId: "f-logo", coverFileId: "f-cover", hours: null, policies: null, categories: [] };
  door.door = { who: { person: async () => null }, guest: async (sql, values) => {
    if (sql.includes("souqak.public_store(")) return { rows: [{ answer: { outcome: "ok", store } }] };
    if (open instanceof Error) throw open;
    return { rows: (values[0] as string[]).filter(id => open.includes(id)).map(id => ({ id })) };
  } };
  const found = await read(handle);
  assert.ok(typeof found === "object", String(found));
  return [found.store.logoFileId, found.store.coverFileId];
}

test("a logo or cover that is still in the virus scan is not given to the page", async () => {
  assert.deepEqual(await pictures("both-wait", []), [null, null]);
  assert.deepEqual(await pictures("cover-waits", ["f-logo"]), ["f-logo", null]);
  assert.deepEqual(await pictures("both-clean", ["f-logo", "f-cover"]), ["f-logo", "f-cover"]);
});

test("a store whose pictures cannot be asked about is still shown, without them", async () => {
  assert.deepEqual(await pictures("no-answer", new Error("no connection")), [null, null]);
});

test("the pictures of all branches are one question, and none without pictures", async () => {
  const asked: unknown[] = [], guest = async (_: string, values?: unknown[]) => { asked.push(values); return { rows: [{ id: "f-a" }], rowCount: 1 }; };
  const branches = ["f-a", null, "f-b", "f-a"].map(pictureFileId => ({ ...branch, pictureFileId }));
  assert.deepEqual((await withOpenPictures(guest, branches, ["pictureFileId"])).map(one => one.pictureFileId), ["f-a", null, null, "f-a"]);
  assert.deepEqual(asked, [[["f-a", "f-b"]]]);
  assert.deepEqual(await withOpenPictures(guest, [branch], ["pictureFileId"]), [branch]);
  assert.equal(asked.length, 1);
});
