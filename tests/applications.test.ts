import assert from "node:assert/strict";
import { test } from "node:test";
import { applications, checkStep, setup } from "../lib/server/applications.ts";
import { staffListings, listingReviewSwitch } from "../lib/server/listings.ts";
import type { App, Member, Person, Staff } from "../lib/server/request.ts";
import { staffApplications, staffPeople } from "../lib/server/staff.ts";
import * as own from "../app/api/applications/route.ts";
import * as one from "../app/api/applications/[application]/route.ts";
import * as queue from "../app/api/staff/applications/route.ts";
import * as review from "../app/api/staff/applications/[application]/route.ts";
import * as document from "../app/api/staff/applications/[application]/documents/[document]/route.ts";
import * as people from "../app/api/staff/people/route.ts";
import * as progress from "../app/api/vendor/setup/[store]/route.ts";
import * as listings from "../app/api/staff/listings/route.ts";
import * as listing from "../app/api/staff/listings/[product]/route.ts";
import * as listingSwitch from "../app/api/staff/listing-review/route.ts";

const origin = "http://127.0.0.1:3000";
const address = {
  country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "house", fullAddress: "Example street 1",
};

test("each wrong field of a step has its own answer", () => {
  assert.deepEqual(checkStep("person", { fullName: " Sara ", phone: "+٩٦٦ ٥٠-٠٠٠ ٠٠٠٠", language: "ar" }),
    { value: { fullName: "Sara", phone: "+966500000000", language: "ar" } });
  assert.deepEqual(checkStep("person", { fullName: "a\nb", phone: "0500000000", language: "fr", email: "x" }),
    { errors: { email: "not_supported", fullName: "invalid", phone: "invalid", language: "invalid" } });
  assert.deepEqual(checkStep("person", {}), { errors: { fullName: "required", phone: "required", language: "required" } });

  assert.deepEqual(checkStep("store", { name: "Shop", link: " My-Shop ", description: "a\r\nb", logoId: "" }),
    { value: { name: "Shop", link: "my-shop", description: "a\nb" } });
  assert.deepEqual(checkStep("store", { name: "x".repeat(201), link: "my shop", description: " ", coverId: "../x" }),
    { errors: { name: "too_long", link: "invalid", description: "required", coverId: "invalid" } });
  for (const link of ["ab", "-shop", "shop-", "a--b", "متجر", "a/b", "a.b"])
    assert.deepEqual(checkStep("store", { name: "x", link, description: "x" }), { errors: { link: "invalid" } }, link);
  for (const link of ["api", "Vendor", "search"])
    assert.deepEqual(checkStep("store", { name: "x", link, description: "x" }), { errors: { link: "taken" } }, link);

  assert.deepEqual(checkStep("address", address), { value: address });
  const { postalCode: _, ...noCode } = address;
  assert.deepEqual(checkStep("address", noCode), { errors: { postalCode: "required" } });
  assert.deepEqual(checkStep("address", { ...noCode, country: "ae" }), { value: { ...noCode, country: "ae" } });
  assert.deepEqual(checkStep("address", { ...address, country: "us", postalCode: "123", buildingType: "tent", buildingNumber: 5 }),
    { errors: { country: "invalid", postalCode: "invalid", buildingType: "invalid", buildingNumber: "invalid" } });

  assert.deepEqual(checkStep("activities", ["toys", "home"]), { value: ["toys", "home"] });
  assert.deepEqual(checkStep("activities", []), { errors: { activities: "required" } });
  for (const wrong of [["toys", "toys"], ["cars"], "toys", { 0: "toys" }])
    assert.deepEqual(checkStep("activities", wrong), { errors: { activities: "invalid" } });
  assert.deepEqual(checkStep("documents", []), { value: [] });
  assert.deepEqual(checkStep("documents", ["f-1", "F 1"]), { errors: { documents: "invalid" } });
  assert.deepEqual(checkStep("documents", Array.from({ length: 101 }, (_unused, at) => `f-${at}`)),
    { errors: { documents: "invalid" } });

  assert.deepEqual(checkStep("kind", "customer"), { errors: { kind: "invalid" } });
  for (const step of ["status", "constructor", "__proto__", 5]) assert.deepEqual(checkStep(step, {}), { errors: { step: "invalid" } });
  for (const entered of [null, [], "x"]) assert.deepEqual(checkStep("store", entered), { errors: { store: "invalid" } });
  const sneaky = checkStep("person", JSON.parse(`{"__proto__":1}`)) as { errors: object };
  assert.ok(Object.hasOwn(sneaky.errors, "__proto__"));
});

function open(answer: unknown = { outcome: "ok" }, granted: string[] = [], signedIn = true) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const person: Person = {
    accountId: "user-a",
    query: async (sql, values = []) => { calls.push({ sql, values }); return { rows: [{ answer }], rowCount: 1 }; },
    transaction: () => { throw Error("not used"); },
  };
  const member = (store: string): Member => ({ ...person, merchantId: store,
    memberships: [{ userId: "user-a", merchantId: store, active: true, permissions: granted }] });
  const app: App = {
    origin, guest: person.query,
    who: {
      person: async () => signedIn ? person : null,
      member: async (_headers, store) => signedIn ? member(store) : null,
      staff: async () => signedIn ? { ...person, granted } satisfies Staff : null,
      businesses: async () => signedIn ? [] : null,
    },
  };
  return { app, calls };
}

function send(body?: unknown, extra: Record<string, string> = {}, path = "/api/applications") {
  const write = body !== undefined;
  return new Request(origin + path, {
    method: write ? "POST" : "GET",
    headers: { host: "127.0.0.1:3000", ...(write && { origin, "content-type": "application/json" }), ...extra },
    ...(write && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

test("without a database every route is closed", async () => {
  const at = <T>(params: T) => ({ params: Promise.resolve(params) });
  for (const response of [
    await own.GET(send()), await own.POST(send({ kind: "vendor" })), await one.POST(send({}), at({ application: "a-1" })),
    await queue.GET(send()), await review.GET(send(), at({ application: "a-1" })),
    await review.POST(send({}), at({ application: "a-1" })), await people.GET(send()), await people.POST(send({})),
    await document.GET(send(), at({ application: "a-1", document: "f-1" })), await progress.GET(send(), at({ store: "shop-a" })),
    await listings.GET(send()), await listing.POST(send({}), at({ product: "p-1" })), await listingSwitch.POST(send({})),
  ]) assert.deepEqual([response.status, await response.text(), response.headers.get("cache-control")], [404, "", "no-store"]);
});

test("a route refuses the wrong method, place, person and body before any work", async () => {
  const { app, calls } = open();
  const status = async (request: Request, id?: string, found: App | null = app) => (await applications(found, request, id)).status;
  assert.equal(await status(new Request(`${origin}/api/applications`, { method: "DELETE" })), 405);
  assert.equal(await status(send(), "a-1"), 405);
  assert.equal(await status(send(undefined, { host: "evil.invalid" })), 403);
  assert.equal(await status(send(undefined, { origin: "http://evil.invalid" })), 403);
  assert.equal(await status(send({ kind: "vendor" }, { origin: "http://evil.invalid" })), 403);
  assert.equal(await status(send(), undefined, open({}, [], false).app), 401);
  assert.equal(await status(send({ kind: "vendor" }, { "content-type": "text/plain" })), 415);
  for (const body of ["", "{", "[]", "null"]) assert.equal(await status(send(body)), 400);
  assert.equal(await status(send(`{"kind":"${"x".repeat(70000)}"}`)), 413);
  const out = await applications(open({}, [], false).app, send());
  assert.deepEqual([out.status, await out.json()], [401, { error: "signed_out" }]);
  assert.equal(await status(send({ kind: "vendor" }, {}, "/api/applications?x=1")), 400);
  assert.equal(await status(send(undefined, {}, "/api/applications?x=1")), 400);
  assert.equal(calls.length, 0);
  // Nobody can name another person: such a field does not exist.
  const response = await applications(app, send({ kind: "vendor", accountId: "user-b" }));
  assert.deepEqual([response.status, await response.json()], [400, { error: "invalid", fields: { accountId: "not_supported" } }]);
  assert.equal(calls.length, 0);
});

test("a step reaches the database checked, and the answers keep their codes", async () => {
  const { app, calls } = open({ outcome: "ok", application: { id: "a-1", revision: "3" } });
  const saved = await applications(app, send({ action: "save", revision: "2", step: "activities", value: ["toys"] }), "a-1");
  assert.deepEqual([saved.status, await saved.json()], [200, { result: { id: "a-1", revision: "3", uploadsOpen: false } }]);
  assert.deepEqual(calls[0].values, ["a-1", "2", "activities", `["toys"]`]);
  assert.match(calls[0].sql, /^SELECT service_private\.save_application\(/);
  for (const [input, fields] of [
    [{ revision: "2" }, { action: "required" }], [{ action: "approve", revision: "2" }, { action: "invalid" }],
    [{ action: "send" }, { revision: "required" }], [{ action: "send", revision: 2 }, { revision: "invalid" }],
    [{ action: "send", revision: "2", step: "store" }, { step: "not_supported" }],
    [{ action: "save", revision: "2" }, { step: "required" }],
  ] as const) {
    const response = await applications(app, send(input), "a-1");
    assert.deepEqual([response.status, (await response.json()).fields], [400, fields]);
  }
  assert.equal(calls.length, 1);

  for (const [answer, status, body] of [
    [{ outcome: "stale", revision: "9" }, 409, { error: "stale", revision: "9" }],
    [{ outcome: "closed" }, 409, { error: "closed" }], [{ outcome: "missing" }, 404, { error: "missing" }],
    [{ outcome: "denied" }, 403, { error: "denied" }], [{ outcome: "surprise" }, 503, { error: "unavailable" }],
    // Uploads are closed: nobody can add the document, so the answer is not "fill this in".
    [{ outcome: "invalid", fields: { documents: "required", store: "required" } }, 409, { error: "uploads_closed" }],
    [{ outcome: "invalid", fields: { documents: "invalid" } }, 400, { error: "invalid", fields: { documents: "invalid" } }],
    [{ outcome: "invalid", fields: { link: "taken" } }, 400, { error: "invalid", fields: { link: "taken" } }],
    [null, 503, { error: "unavailable" }],
  ] as const) {
    const response = await applications(open(answer).app, send({ action: "send", revision: "2" }), "a-1");
    assert.deepEqual([response.status, await response.json()], [status, body]);
  }
});

test("a save that nobody can confirm says so, and is not called unsaved", async () => {
  const { app } = open();
  for (const [code, error] of [["COMMIT_UNKNOWN", "unconfirmed"], ["57014", "unavailable"]]) {
    const person = (await app.who.person(new Headers()))!;
    const lost: App = { ...app, who: { ...app.who,
      person: async () => ({ ...person, query: async () => { throw Object.assign(Error(), { code }); } }) } };
    const response = await applications(lost, send({ action: "send", revision: "2" }), "a-1");
    assert.deepEqual([response.status, await response.json()], [503, { error }]);
  }
});

test("listing staff routes check the right, and a refusal needs a reason", async () => {
  const none = open({ outcome: "ok" }, ["staff.application.review"]);
  for (const response of [
    await staffListings(none.app, send()), await staffListings(none.app, send({ action: "approve", revision: "2" }), "p-1"),
    await listingReviewSwitch(none.app, send({ on: true })),
  ]) assert.deepEqual([response.status, await response.json()], [403, { error: "denied" }]);
  assert.equal(none.calls.length, 0);

  const { app, calls } = open({ outcome: "ok", product: { id: "p-1" } }, ["staff.listing.review", "staff.listing.manage"]);
  for (const [input, fields] of [
    [{ action: "refuse", revision: "2" }, { reason: "required" }], [{ action: "refuse", revision: "2", reason: " " }, { reason: "required" }],
    [{ action: "refuse", revision: "2", reason: "x".repeat(1001) }, { reason: "too_long" }],
    [{ action: "approve", revision: "2", reason: "no" }, { reason: "not_supported" }],
    [{ action: "approve", revision: "2" }, { pictures: "required" }], [{ action: "approve", revision: "2", pictures: "f-1" }, { pictures: "invalid" }],
    [{ action: "refuse", revision: "2", reason: "Blurred", pictures: [] }, { pictures: "not_supported" }],
    [{ action: "delete", revision: "2" }, { action: "invalid" }], [{ action: "approve" }, { revision: "required" }],
  ] as const) assert.deepEqual((await (await staffListings(app, send(input), "p-1")).json()).fields, fields);
  assert.deepEqual((await (await listingReviewSwitch(app, send({ on: "yes" }))).json()).fields, { on: "invalid" });
  assert.equal(calls.length, 0);
  assert.equal((await staffListings(app, send({ action: "refuse", revision: "2", reason: " Blurred " }), "p-1")).status, 200);
  assert.equal((await staffListings(app, send({ action: "approve", revision: "2", pictures: ["f-1"] }), "p-1")).status, 200);
  assert.deepEqual(calls.map(({ values }) => values), [["p-1", "2", false, "Blurred", []], ["p-1", "2", true, null, ["f-1"]]]);
});

test("staff routes ask the server's own check first", async () => {
  const none = open({ outcome: "ok" }, ["vendor.catalog.read"]);
  for (const response of [
    await staffApplications(none.app, send()), await staffApplications(none.app, send(), "a-1"),
    await staffApplications(none.app, send(), "a-1", "f-1"), await staffPeople(none.app, send()),
    await staffApplications(none.app, send({ action: "approve", revision: "2" }), "a-1"),
    await staffPeople(none.app, send({ personId: "user-b", action: "give", permission: "staff.application.read" })),
    await setup(none.app, send(), "shop-a"),
  ]) assert.deepEqual([response.status, await response.json()], [403, { error: "denied" }]);
  assert.equal(none.calls.length, 0);

  const { app, calls } = open({ outcome: "ok", applications: [] }, ["staff.application.read", "staff.application.review", "staff.rights.manage"]);
  assert.equal((await staffApplications(app, send(undefined, {}, "/api/staff/applications?status=more&after=a-1&afterAt=2026-12-23T01:00:00.000Z"))).status, 200);
  assert.deepEqual(calls[0].values, ["more", "2026-12-23T01:00:00.000Z", "a-1"]);
  assert.equal((await staffApplications(app, send(undefined, {}, "/api/staff/applications?status=more&status=refused"))).status, 400);
  for (const [input, fields] of [
    [{ action: "ask", revision: "2" }, { reason: "required" }], [{ action: "refuse", revision: "2", reason: " " }, { reason: "required" }],
    [{ action: "approve", revision: "2", reason: "fine" }, { reason: "not_supported" }],
    [{ action: "refuse", revision: "2", reason: "x".repeat(2001) }, { reason: "too_long" }],
  ] as const) assert.deepEqual((await (await staffApplications(app, send(input), "a-1")).json()).fields, fields);
  const self = await staffPeople(app, send({ personId: "user-a", action: "end", version: "0" }));
  assert.deepEqual([self.status, await self.json()], [403, { error: "own" }]);
  assert.equal(calls.length, 1);
});
