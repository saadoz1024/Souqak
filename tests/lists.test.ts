import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as watchGet } from "../app/api/investor/watchlist/[store]/route.ts";
import { POST as savedPost } from "../app/api/account/saved/route.ts";
import { GET as supplierGet } from "../app/api/vendor/favorite-suppliers/[store]/route.ts";
import { createSavedProducts, readPage, setSaved, setWatched } from "../lib/server/lists.ts";
import type { Shopper } from "../lib/server/own-records.ts";
import type { Member } from "../lib/server/request.ts";

const origin = "http://127.0.0.1:3000";
const request = (path: string, body?: unknown) => new Request(origin + path, {
  method: body ? "POST" : "GET", headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});

test("page and size are checked", () => {
  assert.deepEqual(readPage(new URLSearchParams()), { page: 1, size: 10 });
  assert.deepEqual(readPage(new URLSearchParams("page=3&size=20")), { page: 3, size: 20 });
  assert.deepEqual(readPage(new URLSearchParams("page=0&size=50&all=1")),
    { errors: { all: "not_supported", page: "invalid", size: "invalid" } });
  for (const page of ["-1", "1.5", "x", "10000", ""])
    assert.deepEqual(readPage(new URLSearchParams({ page })), { errors: { page: "invalid" } }, page);
});

test("wrong input never reaches the database", async () => {
  let asked = 0;
  const person: Shopper = { accountId: "person-a", query: async () => { asked++; return { rows: [], rowCount: 0 }; } };
  const errors = async (answer: Promise<unknown>) => (await answer as { errors: unknown }).errors;
  assert.deepEqual(await errors(setSaved(person, "Not A Slug", true)), { slug: "invalid" });
  assert.deepEqual(await errors(setSaved(person, "cup", "yes")), { saved: "invalid" });
  const member = { ...person, merchantId: "shop-a", memberships: [] } as unknown as Member;
  assert.deepEqual(await errors(setWatched(member, "", true)), { store: "required" });
  assert.deepEqual(await setWatched(member, "shop-b", true), { ok: false, code: "denied" });
  const handle = createSavedProducts(() => person, origin);
  const response = await handle(request("/api/account/saved", { slug: "cup", saved: true, extra: 1 }));
  assert.deepEqual([response.status, await response.json()], [400, { error: "invalid", fields: { extra: "not_supported" } }]);
  assert.equal(asked, 0);
});

test("the routes stay closed without a database", async () => {
  const store = { params: Promise.resolve({ store: "shop-a" }) };
  assert.equal((await savedPost(request("/api/account/saved", { slug: "cup", saved: true }))).status, 404);
  assert.equal((await supplierGet(request("/api/vendor/favorite-suppliers/shop-a"), store)).status, 404);
  assert.equal((await watchGet(request("/api/investor/watchlist/shop-a"), store)).status, 404);
});
