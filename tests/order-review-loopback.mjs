import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const port = process.env.SOUQAK_WEB053_PORT ?? "4373";
const origin = `http://127.0.0.1:${port}`;
const launcher = fileURLToPath(new URL("../tools/local-order-review.ts", import.meta.url));
const draft = "/en/review/11111111-1111-4111-8111-11111111111a";

test("WEB-053 launcher rejects the default and production configurations", () => {
  for (const env of [
    { ...process.env, SOUQAK_WEB053_LOOPBACK: "" },
    { ...process.env, SOUQAK_WEB053_LOOPBACK: "1", NODE_ENV: "production" },
  ]) {
    assert.throws(
      () => execFileSync(process.execPath, [launcher], { env, stdio: "pipe", timeout: 5000 }),
      (error) => error.status === 1 && /explicitly enabled local fixture/.test(error.stderr.toString()),
    );
  }
});

test("WEB-053 only serves a current own draft in the running loopback fixture", async () => {
  const get = (suffix, headers) => fetch(origin + suffix, { headers });
  const signIn = async (shopper) => {
    const response = await fetch(`${origin}/en/shopper/${shopper}`, {
      method: "POST", headers: { Origin: origin }, redirect: "manual",
    });
    assert.equal(response.status, 303);
    const issued = response.headers.get("set-cookie");
    assert.match(issued, /HttpOnly; SameSite=Strict/);
    return { Cookie: issued.split(";")[0] };
  };

  assert.equal((await get(draft + "/7")).status, 404);
  const own = await signIn("a");
  const review = await get(draft + "/7", own);
  assert.equal(review.status, 200);
  assert.equal(review.headers.get("cache-control"), "private, no-store");
  assert.match(await review.text(), /sample-headphones/);

  const stale = await get(draft + "/6", own);
  assert.equal(stale.status, 409);
  assert.doesNotMatch(await stale.text(), /sample-headphones|258/);
  const foreign = await signIn("b");
  const refusal = await get(draft + "/7", foreign);
  const missing = await get(draft.replace("11111a", "11111b") + "/7", foreign);
  assert.equal(refusal.status, 404);
  assert.equal(missing.status, 404);
  assert.equal(await refusal.text(), await missing.text());
  assert.equal((await get(draft + "/6", foreign)).status, 404);
  assert.equal((await get(draft + "/7?account=a", foreign)).status, 404);
  assert.equal((await get(draft + "/7", { ...own, Origin: "http://example.invalid" })).status, 404);
  assert.equal((await fetch(origin + draft + "/7", { method: "POST", headers: own })).status, 405);
});
