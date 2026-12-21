import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as customerTestHttp from "../lib/customer-test/http.ts";
import { test } from "node:test";
import { limits } from "../lib/server/auth.ts";
import { useLocalCustomerTestEnvironment } from "./customer-test-environment.ts";

const origin = "http://127.0.0.1:4372";
const page = "/customer/test";
const api = "/api/customer-test/";
const sessionCookie = "souqak_customer_test_session";

function client(handle: typeof customerTestHttp.customerTest) {
  const cookies = new Map<string, string>();
  let csrf = "";
  async function request(path: string, form?: Record<string, string>, extra?: HeadersInit, url = origin) {
    const headers = new Headers({
      Host: "127.0.0.1:4372",
      Cookie: [...cookies].map(([key, value]) => key + "=" + value).join("; "),
    });
    if (form) {
      headers.set("Origin", origin);
      headers.set("Sec-Fetch-Site", "same-origin");
    }
    new Headers(extra).forEach((value, key) => headers.set(key, value));
    const response = await handle(new Request(url + path, {
      method: form ? "POST" : "GET",
      headers,
      body: form ? new URLSearchParams({ csrf, ...form }) : undefined,
    }));
    for (const cookie of response.headers.getSetCookie()) {
      assert.ok(/; Path=\/; HttpOnly; SameSite=Strict/.test(cookie));
      assert.ok(!/domain=/i.test(cookie));
      const [key, value] = cookie.split(";")[0].split("=");
      if (value) cookies.set(key, value);
      else cookies.delete(key);
    }
    return response;
  }
  async function open() {
    const result = await request(page);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const html = await result.text();
    csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(html)?.[1] ?? "";
    return html;
  }
  async function act(action: string, form: Record<string, string> = {}) {
    const result = await request(api + action, form);
    assert.equal(result.status, 303);
    assert.equal(result.headers.get("location"), page);
    return open();
  }
  return { cookies, request, open, act };
}

async function enroll(browser: ReturnType<typeof client>) {
  assert.match(await browser.open(), /data-testid="customer-test-welcome"/);
  const form = await browser.act("choose-customer");
  const email = /value="([^"]+@customer-test\.invalid)"/.exec(form)?.[1];
  assert.ok(email);
  const password = randomBytes(24).toString("hex");
  const pending = await browser.act("register", { email, password });
  assert.match(pending, /data-testid="customer-test-confirmation"/);
  assert.doesNotMatch(pending, /customer-test-inbox-code/);
  const inbox = await browser.act("open-inbox");
  const proof = /data-testid="customer-test-inbox-code">([a-f0-9]{64})</.exec(inbox)?.[1];
  assert.ok(proof);
  return { email, password, proof };
}

test("CT-SHOP-01 pairs exact shopper reads and preserves current J1 session authority", async (t) => {
  useLocalCustomerTestEnvironment(t, true);
  let now = 10_000_000;
  t.mock.method(Date, "now", () => now);
  assert.equal(typeof customerTestHttp.resolveLocalShopperCustomer, "function");
  const resolve = customerTestHttp.resolveLocalShopperCustomer;
  const browser = client(customerTestHttp.customerTest);
  const enrollment = await enroll(browser);
  const cookies = (b: typeof browser) => [...b.cookies].map(([key, value]) => key + "=" + value).join("; ");
  const request = (suffix = "/orders", refererSuffix = suffix, options: {
    cookie?: string; headers?: HeadersInit; method?: string; urlOrigin?: string;
  } = {}) => {
    const headers = new Headers({
      Host: "127.0.0.1:4372",
      Cookie: options.cookie ?? cookies(browser),
      Referer: origin + "/local-shopper" + refererSuffix,
    });
    new Headers(options.headers).forEach((value, key) => headers.set(key, value));
    return new Request((options.urlOrigin ?? origin) + "/api/local-shopper" + suffix, {
      headers, method: options.method ?? "GET",
    });
  };
  const signIn = async () => browser.act("sign-in", { email: enrollment.email, password: enrollment.password });

  assert.equal(resolve(request()) === null, true);
  await browser.act("confirm", { code: enrollment.proof });
  await browser.act("open-sign-in");
  assert.equal(resolve(request()) === null, true);
  await signIn();
  const active = resolve(request());
  assert.ok(active);
  const firstCookies = cookies(browser);
  assert.deepEqual(Object.keys(active).sort(), ["accountId", "expiresAt", "sessionGeneration"]);
  assert.match(active.accountId, /^[a-f0-9-]{36}$/);
  assert.equal(/^[a-f0-9]{64}$/.test(active.sessionGeneration), true);
  assert.equal(active.sessionGeneration === browser.cookies.get(sessionCookie), false);
  assert.equal(active.expiresAt, now + limits.sessionMs);

  await t.test("CT-SHOP-01a exact paired referers, language options and Next normalization", () => {
    for (const suffix of ["/orders", "/orders/order-a", "/checkout-outcome/attempt-a", "/saved-items"]) {
      for (const lang of ["", "?lang=en", "?lang=ar"]) {
        const candidate = resolve(request(suffix, suffix + lang));
        assert.equal(candidate?.sessionGeneration === active.sessionGeneration, true);
        assert.equal(candidate?.accountId === active.accountId, true);
      }
    }
    assert.equal(resolve(request("/orders", "/orders", {
      urlOrigin: "http://localhost:4372",
      headers: {
        "X-Forwarded-Host": "127.0.0.1:4372", "X-Forwarded-Port": "4372",
        "X-Forwarded-Proto": "http", "X-Forwarded-For": "::ffff:127.0.0.1",
      },
    }))?.sessionGeneration === active.sessionGeneration, true);
    assert.equal(customerTestHttp.resolveLocalCustomer(request()) === null, true);
  });

  await t.test("CT-SHOP-01b methods, paths, referrers, malformed and duplicate cookie fields", () => {
    for (const candidate of [
      request("/orders", "/orders", { method: "POST" }), request("/orders", "/orders", { method: "HEAD" }),
      request("/orders", "/orders", { method: "OPTIONS" }),
      request("/orders/order-a", "/orders/order-b"), request("/checkout-outcome/attempt-a", "/orders/attempt-a"),
      request("/orders/order-a", "/orders/order-a?lang=en&lang=ar"), request("/orders", "/orders?lang=fr"),
      request("/orders", "/orders?accountId=account-a"), request("/orders", "/orders#fragment"),
      request("/orders", "/orders", { headers: { Referer: "" } }),
      request("/orders", "/orders", { headers: { Referer: origin + page } }),
      request("/orders", "/orders", { headers: { Referer: "http://localhost:4372/local-shopper/orders" } }),
      request("/orders?", "/orders"), request("/orders?accountId=account-a", "/orders"),
      request("/orders/order%2Da", "/orders/order-a"), request("/orders/order-a/", "/orders/order-a/"),
      request("/orders/order-a/return", "/orders/order-a/return"), request("/cancellations", "/cancellations"),
      request("/orders", "/orders", { cookie: firstCookies + "; " + firstCookies }),
      request("/orders", "/orders", { cookie: firstCookies + ", " + firstCookies }),
      request("/orders", "/orders", { cookie: firstCookies + "; " + sessionCookie }),
      request("/orders", "/orders", { cookie: "" }),
      request("/orders", "/orders", { headers: { Host: "localhost:4372" } }),
      request("/orders", "/orders", { headers: { Origin: "https://outside.invalid" } }),
      request("/orders", "/orders", { headers: { "Sec-Fetch-Site": "cross-site" } }),
      request("/orders", "/orders", { headers: { Forwarded: "for=127.0.0.1" } }),
      request("/orders", "/orders", { headers: { "X-Forwarded-For": "127.0.0.1, 127.0.0.1" } }),
      request("/orders", "/orders", { urlOrigin: "https://127.0.0.1:4372" }),
    ]) assert.equal(resolve(candidate) === null, true);
    for (const [key, value] of Object.entries({
      SOUQAK_LOCAL_SHOPPER: "0",
      SOUQAK_LOCAL_CUSTOMER_TEST: "0",
      CI: "true",
      RENDER: "true",
      NODE_ENV: "production",
    })) {
      const previous = process.env[key];
      try {
        process.env[key] = value;
        assert.equal(resolve(request()), null, key);
      } finally {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
      }
    }
  });

  await t.test("CT-SHOP-01c new context, restart, sign-out and replacement", async () => {
    const fresh = client(customerTestHttp.customerTest);
    await fresh.open();
    const mixed = cookies(fresh) + "; " + sessionCookie + "=" + browser.cookies.get(sessionCookie);
    assert.equal(resolve(request("/orders", "/orders", { cookie: mixed })) === null, true);
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import { readFileSync } from "node:fs";
      import { resolveLocalShopperCustomer } from "./lib/customer-test/http.ts";
      const request = new Request("http://127.0.0.1:4372/api/local-shopper/orders", { headers: {
        Host: "127.0.0.1:4372", Cookie: readFileSync(0, "utf8"),
        Referer: "http://127.0.0.1:4372/local-shopper/orders",
      } });
      process.exitCode = resolveLocalShopperCustomer(request) === null ? 0 : 1;
    `], { input: firstCookies });
    assert.equal(child.status, 0);
    await browser.act("review-sign-out");
    await browser.act("sign-out", { intent: "confirm" });
    assert.equal(resolve(request("/orders", "/orders", { cookie: firstCookies })) === null, true);
    await signIn();
    const replacement = resolve(request());
    assert.ok(replacement);
    assert.equal(replacement.accountId === active.accountId, true);
    assert.equal(replacement.sessionGeneration === active.sessionGeneration, false);
    assert.equal(resolve(request("/orders", "/orders", { cookie: firstCookies })) === null, true);
  });

  await t.test("CT-SHOP-01e password recovery ends the shopper session", async () => {
    const before = resolve(request());
    assert.ok(before);
    const priorCookies = cookies(browser);
    await browser.act("open-recovery");
    await browser.act("request-recovery");
    const inbox = await browser.act("open-recovery-inbox");
    const code = /data-testid="customer-test-recovery-code">([a-f0-9]{64})</.exec(inbox)?.[1];
    assert.ok(code);
    enrollment.password = randomBytes(24).toString("hex");
    await browser.act("reset-password", { code, password: enrollment.password, confirmation: enrollment.password });
    assert.equal(resolve(request("/orders", "/orders", { cookie: priorCookies })) === null, true);
    await browser.act("recovery-sign-in");
    await signIn();
    const after = resolve(request());
    assert.ok(after);
    assert.equal(after.accountId === before.accountId, true);
    assert.equal(after.sessionGeneration === before.sessionGeneration, false);
  });

  await t.test("CT-SHOP-01d exact session and reset-context expiry", async () => {
    now += limits.sessionMs;
    assert.equal(resolve(request()) === null, true);
    await browser.open();
    now = 10_000_000 + 24 * 60 * 60 * 1000 - 1;
    await signIn();
    const untilReset = resolve(request());
    assert.ok(untilReset);
    assert.equal(untilReset.expiresAt, now + 1);
    const expiringCookies = cookies(browser);
    now++;
    assert.equal(resolve(request()) === null, true);
    await browser.open();
    assert.equal(resolve(request()) === null, true);
    assert.equal(resolve(request("/orders", "/orders", { cookie: expiringCookies })) === null, true);
  });
});
