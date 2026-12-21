import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const origin = process.env.SOUQAK_WEB072_TEST_ORIGIN ?? "http://127.0.0.1:4374";

async function post(path, cookie, requestOrigin = origin) {
  return fetch(origin + path, {
    method: "POST", redirect: "manual", headers: { Origin: requestOrigin, ...(cookie && { Cookie: cookie }) },
  });
}

async function signIn(which, previous) {
  const response = await post("/en/shopper/" + which, previous);
  assert.equal(response.status, 303);
  return response.headers.get("set-cookie").split(";")[0];
}

async function page(path, cookie) {
  const response = await fetch(origin + path, { headers: { Cookie: cookie } });
  return { status: response.status, html: await response.text() };
}

test("launcher stays off by default and in a hosted environment", () => {
  for (const env of [
    { ...process.env, SOUQAK_WEB072_LOOPBACK: "" },
    { ...process.env, SOUQAK_WEB072_LOOPBACK: "1", RENDER: "true" },
  ]) {
    const result = spawnSync(process.execPath, ["tools/local-basket-import.mjs"], { env, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /explicitly enabled loopback fixture/);
  }
});

test("protected import rejects stale rows and commits the chosen eligible item once", async () => {
  const replaced = "/en/basket-import/replaced";
  const unpublished = "/en/basket-import/unpublished";
  assert.equal((await page(replaced, "")).status, 404);
  const b = await signIn("b");
  const denied = await page(replaced, b);
  assert.equal(denied.status, 404);
  assert.doesNotMatch(denied.html, /Travel mug|Select the replacement/);
  assert.equal((await post(replaced + "/import", b)).status, 404);
  assert.equal((await post(replaced + "/reselect", b)).status, 404);

  const a = await signIn("a", b);
  assert.equal((await post(replaced + "/import", a, "http://localhost:4374")).status, 404);
  assert.equal((await post(replaced + "/reselect", a)).status, 303);
  assert.match((await page(replaced, a)).html, /Import items/);

  async function reject(path, offer) {
    const prior = await page(path, a);
    assert.equal(prior.status, 200);
    assert.equal((await post(path + "/import", a)).status, 303);
    const unavailable = await page(path, a);
    assert.match(unavailable.html, /Your account basket stayed unchanged/);
    assert.match(unavailable.html, offer);
    assert.equal(rows(unavailable.html), rows(prior.html));
    assert.equal((await post(path + "/import", a)).status, 303);
    assert.equal(rows((await page(path, a)).html), rows(prior.html));
  }

  const rows = html => html.match(/<ul>.*?<\/ul>/)?.[0];
  await reject(replaced, /Select the replacement headphones/);
  await reject(unpublished, /Select the available reading lamp/);

  for (const [path, item] of [[replaced, "Headphones"], [unpublished, "Reading lamp"]]) {
    const requests = await Promise.all([post(path + "/reselect", a), post(path + "/reselect", a)]);
    assert.ok(requests.every(response => response.status === 303));
    const saved = await page(path, a);
    assert.match(saved.html, /Device items imported/);
    const account = rows(saved.html);
    assert.match(account, /Travel mug · Quantity <bdi>2<\/bdi>/);
    assert.match(account, /Notebook · Quantity <bdi>1<\/bdi>/);
    assert.match(account, new RegExp(`<li>${item} · Quantity <bdi>3</bdi></li>`));
    assert.equal(account.split(`<li>${item}`).length, 2);
    assert.equal((await post(path + "/reselect", a)).status, 303);
    assert.equal(rows((await page(path, a)).html), account);
  }

  const newB = await signIn("b", a);
  assert.equal((await page(replaced, a)).status, 404);
  assert.equal((await page(unpublished, newB)).status, 404);
});
