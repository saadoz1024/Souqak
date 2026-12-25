import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { activities as known, checkStep, kinds } from "../lib/server/applications.ts";
import { choiceScreen, onward, registerScreen } from "../lib/server/vendor-register.ts";
import { accountPage, activities, addressErrors, documentsPage, earlierPage, fieldWords, latinDigits, linkOf, openKinds, saveStep, statusPage, storeErrors, uploadPicture } from "../lib/vendor-register.ts";

const ar = (words: string) => words;
/** What the server says about the same values. */
const server = (step: string, value: unknown) => { const checked = checkStep(step, value); return "errors" in checked ? checked.errors : {}; };

test("the page finds the same mistakes in a store as the server", () => {
  const good = { name: "متجر الأرز", link: "cedar-store", description: "بخور وعطور" };
  for (const store of [good, { ...good, name: " " }, { ...good, name: "x".repeat(201) }, { ...good, link: "" }, { ...good, link: "ab" }, { ...good, link: "a".repeat(41) },
    { ...good, link: "-cedar" }, { ...good, link: "cedar--store" }, { ...good, link: "متجري" }, { ...good, description: "" }, { name: "", link: "", description: "" }]) {
    assert.deepEqual(Object.keys(storeErrors(store)).sort(), Object.keys(server("store", store)).sort(), JSON.stringify(store).slice(0, 80));
  }
  assert.deepEqual(server("store", { ...good, link: "stores" }), { link: "taken" }, "only the server knows this one");
});

test("the page finds the same mistakes in an address as the server", () => {
  const good = { country: "sa" as const, postalCode: "12345", city: "الرياض", buildingType: "house", fullAddress: "حي الملز، شارع الستين" };
  for (const address of [good, { ...good, buildingNumber: "7أ" }, { ...good, postalCode: "" }, { ...good, postalCode: "1234" }, { ...good, city: "" }, { ...good, buildingType: "" },
    { ...good, buildingNumber: "x".repeat(21) }, { ...good, fullAddress: " " }, { ...good, fullAddress: "x".repeat(501) }]) {
    assert.deepEqual(Object.keys(addressErrors(address)).sort(), Object.keys(server("address", address)).sort(), JSON.stringify(address).slice(0, 120));
  }
});

test("the activities are those of the server", () => {
  assert.deepEqual([...activities], [...known]);
  assert.deepEqual(server("activities", []), { activities: "required" });
});

test("what is pasted as a link becomes one, and Arabic digits count", () => {
  for (const [typed, link] of [["Cedar Store", "cedar-store"], ["https://souqak.example/stores/cedar/", "cedar"], ["souqak.example/stores/cedar?x=1", "cedar"], ["my_shop", "my-shop"]] as const)
    assert.equal(linkOf(typed), link);
  assert.equal(latinDigits("١٢٣٤٥ ۶"), "12345 6");
});

test("a step opens only after the steps before it", () => {
  const person = { fullName: "x" };
  assert.equal(earlierPage("vendor", {}, "activities"), accountPage("vendor"));
  assert.equal(earlierPage("vendor", { person }, "activities"), null);
  assert.equal(earlierPage("vendor", { person }, "address"), "/vendor/register/activity");
  assert.equal(earlierPage("vendor", { person, activities: ["home"] }, "address"), "/vendor/register/store");
  assert.equal(earlierPage("vendor", { person, activities: ["home"], store: {} }, "address"), null);
});

test("every kind the server knows can register, and each has its page for the documents and for how it stands", () => {
  assert.deepEqual(openKinds, ["investor", "vendor", "supplier", "factory"], "in the order of the approved page");
  assert.deepEqual([...openKinds].sort(), [...kinds].sort());
  assert.deepEqual(openKinds.map(documentsPage), ["/investor/start", "/vendor/documents", "/supplier/start", "/factory/start"]);
  assert.deepEqual(openKinds.map(statusPage), ["/investor/start", "/vendor/start", "/supplier/start", "/factory/start"]);
  for (const page of new Set([...openKinds.map(statusPage), ...openKinds.map(documentsPage)])) assert.ok(existsSync(new URL(`../app/(store)${page}/page.tsx`, import.meta.url)), page + " has no page: a kind without pages of its own cannot be chosen");
});

/** An app whose person has this application. */
const having = (application: object | null, signedIn = true) => async () => ({ who: { person: async () => signedIn ? {
  accountId: "a-1", query: async () => ({ rows: [{ answer: { outcome: "ok", application } }], rowCount: 1 }) } : null } }) as never;
const draft = { id: "app-1", kind: "vendor", status: "draft", revision: "4", steps: { person: {}, activities: ["home"] }, reason: null };

test("the server says which page a person sees", async () => {
  const kind = async (application: object | null, signedIn = true) => (await registerScreen(new Headers(), "store", having(application, signedIn))).kind;
  assert.equal(await kind(draft, false), "signed_out");
  assert.equal(await kind(null), "none");
  assert.equal(await kind(draft), "open");
  assert.equal(await kind({ ...draft, status: "more" }), "open", "staff asked for more");
  for (const status of ["submitted", "approved", "refused"]) assert.equal(await kind({ ...draft, status }), "home", status);
  for (const own of openKinds) assert.deepEqual(await registerScreen(new Headers(), "store", having({ ...draft, kind: own, status: "submitted" })), { kind: "home", page: `/${own}/start` });
  assert.deepEqual(await registerScreen(new Headers(), "address", having(draft)), { kind: "earlier", page: "/vendor/register/store" });
  assert.equal((await registerScreen(new Headers(), "store", async () => null)).kind, "closed");
  const logged = console.error;
  console.error = () => {};
  try { assert.equal((await registerScreen(new Headers(), "store", async () => { throw Error("down"); })).kind, "failed"); } finally { console.error = logged; }
});

test("somebody who began before goes on where they stopped", () => {
  const at = (application: object | null) => onward(application as never);
  assert.equal(at(null), null);
  assert.equal(at(draft), "/vendor/register/store");
  assert.equal(at({ ...draft, steps: { ...draft.steps, store: {} } }), "/vendor/register/address");
  assert.equal(at({ ...draft, steps: { ...draft.steps, store: {}, address: {} } }), "/vendor/documents");
  assert.equal(at({ ...draft, status: "submitted" }), "/vendor/start");
  assert.equal(at({ ...draft, status: "refused" }), "/vendor/documents");
  assert.equal(at({ ...draft, status: "approved" }), null, "they may register one more business");
  // The other three have one page for all of it. The steps before are the same.
  for (const kind of ["supplier", "factory", "investor"]) {
    const own = { ...draft, kind }, page = `/${kind}/start`, full = { ...draft.steps, store: {}, address: {} };
    assert.deepEqual([at(own), at({ ...own, steps: full }), at({ ...own, status: "more", steps: full }), at({ ...own, status: "submitted" }), at({ ...own, status: "refused" }), at({ ...own, status: "approved" })],
      ["/vendor/register/store", page, page, page, page, null], kind);
  }
});

test("whoever chose the wrong kind can choose again until the application is sent, and the page knows what they are now", async () => {
  const first = (application: object | null, again = true, signedIn = true) => choiceScreen(new Headers(), again, having(application, signedIn));
  const steps = { ...draft.steps, store: {}, address: {} };
  for (const kind of openKinds) for (const own of [{ ...draft, kind }, { ...draft, kind, steps }]) {
    assert.deepEqual(await first(own), { kind: "choice", own: kind });
    const usual = await first(own, false);
    assert.equal(usual.kind, "go", "without asking they go on where they stopped");
    // From here on the database keeps the kind, so asking changes nothing.
    for (const status of ["more", "submitted", "refused"]) {
      const there = await first({ ...own, status });
      assert.equal(there.kind, "go", status);
      assert.deepEqual(there, await first({ ...own, status }, false), status);
    }
  }
  // Nothing is open, so the page is the one of a newcomer.
  for (const again of [true, false]) for (const none of [null, { ...draft, status: "approved" }]) assert.deepEqual(await first(none, again), { kind: "choice" });
  assert.deepEqual(await first(draft, false, false), { kind: "choice" }, "a guest");
  assert.deepEqual(await first(draft, true, false), { kind: "go", page: "/sign-in?next=%2Fvendor%2Fregister%3Fagain%3D1" }, "the session ended");
  const logged = console.error;
  console.error = () => {};
  // Nobody knows what is open already: a choice made now would write over it.
  try { for (const again of [true, false]) assert.deepEqual(await choiceScreen(new Headers(), again, async () => { throw Error("down"); }), { kind: "failed" }); } finally { console.error = logged; }
});

test("a step and a picture are sent for the account of the page, and a lost answer is no success", async () => {
  const sent: { address: string; init: RequestInit }[] = [];
  const answers = [Response.json({ result: { id: "app-1", revision: "5" } }), Response.json({ error: "invalid", fields: { link: "taken" } }, { status: 400 }), new Response("proxy", { status: 502 })];
  const send = async (address: string, init: RequestInit) => { sent.push({ address, init }); return answers.shift()!; };
  const save = () => saveStep("a-1", { id: "app-1", revision: "4" }, "store", { name: "x" }, send);
  assert.equal((await save()).ok, true);
  assert.deepEqual(JSON.parse(String(sent[0]!.init.body)), { action: "save", revision: "4", step: "store", value: { name: "x" } });
  assert.equal(new Headers(sent[0]!.init.headers).get("X-Souqak-Account"), "a-1");
  assert.deepEqual(await save(), { ok: false, code: "invalid", fields: { link: "taken" } });
  assert.deepEqual(await save(), { ok: false, code: "unconfirmed", fields: {} });
  const picture = new File(["x"], "شعار.png", { type: "image/png" });
  const uploaded = await uploadPicture("a-1", picture, "key-1", async (address, init) => { sent.push({ address, init }); return Response.json({ result: { id: "f-1", name: "شعار.png" } }); });
  assert.equal(uploaded.ok && uploaded.value.id, "f-1");
  const { address, init } = sent.at(-1)!, headers = new Headers(init.headers);
  assert.equal(address, "/api/files/mine/application-picture");
  assert.deepEqual([headers.get("X-Upload-Key"), headers.get("X-Souqak-Account"), decodeURIComponent(headers.get("X-File-Name")!)], ["key-1", "a-1", "شعار.png"]);
  assert.deepEqual(await uploadPicture("a-1", picture, "key-1", async () => { throw Error("offline"); }), { ok: false, code: "unconfirmed", fields: {} });
});

test("every mistake has its own words", () => {
  for (const field of ["activities", "name", "link", "description", "postalCode", "city", "buildingType", "fullAddress"]) assert.ok(fieldWords(field, "required", ar), field);
  assert.notEqual(fieldWords("link", "taken", ar), fieldWords("link", "invalid", ar));
  assert.equal(fieldWords("name", undefined, ar), undefined);
});
