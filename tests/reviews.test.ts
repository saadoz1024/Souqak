import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../app/api/reviews/[product]/route.ts";
import { POST as change } from "../app/api/shopper/reviews/[review]/route.ts";
import { GET as staffList } from "../app/api/staff/reviews/route.ts";
import { GET as staffRead } from "../app/api/staff/reviews/[review]/route.ts";
import { GET as storeList } from "../app/api/vendor/reviews/[store]/route.ts";
import { POST as answer } from "../app/api/vendor/reviews/[store]/[review]/route.ts";
import { createProductReviews } from "../lib/server/reviews.ts";

// The switches of lib/server/access-switches.ts, off by default: tests/access-switches.test.ts.
process.env.SOUQAK_PUBLIC_STORES = "1";

const origin = "http://127.0.0.1:3000";
const request = (method = "GET", body?: unknown) => new Request(origin + "/api/reviews/cup", {
  method, headers: { host: "127.0.0.1:3000", origin, "content-type": "application/json" },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});

test("a guest reads reviews and cannot write one", async () => {
  const asked: unknown[][] = [];
  const guest = async (_sql: string, values: unknown[] = []) => {
    asked.push(values);
    return { rows: [{ answer: { outcome: "ok", list: [] } }], rowCount: 1 };
  };
  const handle = createProductReviews(async () => null, guest, origin);
  const read = await handle(request(), "cup");
  assert.deepEqual([read.status, await read.json()], [200, { result: { list: [] } }]);
  assert.deepEqual(asked, [["cup", null, "newest", 1, 10]]);
  assert.equal((await handle(request("POST", { stars: 5 }), "cup")).status, 401);
  assert.equal(asked.length, 1);
});

test("the review routes stay closed until the app has a database", async () => {
  const params = Promise.resolve({ product: "cup", review: "r-1", store: "shop-a" });
  for (const answered of [GET(request(), { params }), POST(request("POST", {}), { params }),
    change(request("POST", {}), { params }), staffList(request()), staffRead(request(), { params }),
    storeList(request(), { params }), answer(request("POST", {}), { params })])
    assert.equal((await answered).status, 404);
});
