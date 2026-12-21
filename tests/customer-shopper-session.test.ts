import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { customerTest, resolveLocalShopperOrderCustomer } from "../lib/customer-test/http.ts";
import { useLocalCustomerTestEnvironment } from "./customer-test-environment.ts";

const origin = "http://127.0.0.1:4372";
const orders = "/local-shopper/orders";

test("shopper session generation ends on password recovery and rotates on the next sign-in", async (t) => {
  useLocalCustomerTestEnvironment(t, true);
  const cookies = new Map<string, string>();
  const cookie = () => Array.from(cookies, ([name, value]) => name + "=" + value).join("; ");
  let csrf = "";

  async function send(path: string, form?: Record<string, string>) {
    const response = await customerTest(new Request(origin + path, {
      method: form ? "POST" : "GET",
      headers: { Host: "127.0.0.1:4372", Cookie: cookie(), ...(form ? { Origin: origin } : {}) },
      body: form ? new URLSearchParams({ csrf, ...form }) : undefined,
    }));
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = header.split(";")[0].split("=");
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    return response;
  }
  async function open() {
    const html = await (await send("/customer/test")).text();
    csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(html)?.[1] ?? "";
    return html;
  }
  async function act(action: string, form: Record<string, string> = {}) {
    assert.equal((await send("/api/customer-test/" + action, form)).status, 303, action);
    return open();
  }
  const proof = (html: string, kind: string) => {
    const value = new RegExp(`customer-test-${kind}-code">([a-f0-9]{64})<`).exec(html)?.[1];
    assert.ok(value);
    return value;
  };
  const shopper = (value = cookie(), path = "/api" + orders, referer = origin + orders, method = "GET") =>
    new Request(origin + path, { method, headers: { Host: "127.0.0.1:4372", Cookie: value, Referer: referer } });

  await open();
  const email = /value="([^"]+@customer-test\.invalid)"/.exec(await act("choose-customer"))?.[1];
  assert.ok(email);
  const password = randomBytes(20).toString("hex");
  await act("register", { email, password });
  await act("confirm", { code: proof(await act("open-inbox"), "inbox") });
  await act("open-sign-in");
  assert.ok(resolveLocalShopperOrderCustomer(shopper()) === null);
  await act("sign-in", { password });

  const signedIn = cookie();
  const before = resolveLocalShopperOrderCustomer(shopper());
  assert.ok(before);
  for (const request of [
    shopper(signedIn, "/api/local-shopper/checkout-outcome/a", origin + "/local-shopper/checkout-outcome/a"),
    shopper(signedIn, "/api" + orders + "?all=1"),
    shopper(signedIn, "/api" + orders, origin + "/customer/test"),
    shopper(signedIn, "/api" + orders, origin + orders, "POST"),
  ]) assert.ok(resolveLocalShopperOrderCustomer(request) === null);

  delete process.env.SOUQAK_LOCAL_SHOPPER;
  assert.ok(resolveLocalShopperOrderCustomer(shopper()) === null);
  process.env.SOUQAK_LOCAL_SHOPPER = "1";

  await act("open-recovery");
  await act("request-recovery");
  const code = proof(await act("open-recovery-inbox"), "recovery");
  const replacement = randomBytes(20).toString("hex");
  await act("reset-password", { code, password: replacement, confirmation: replacement });
  assert.ok(resolveLocalShopperOrderCustomer(shopper(signedIn)) === null);

  await act("recovery-sign-in");
  await act("sign-in", { password: replacement });
  const after = resolveLocalShopperOrderCustomer(shopper());
  assert.ok(after);
  assert.equal(after.accountId, before.accountId);
  assert.notEqual(after.sessionGeneration, before.sessionGeneration);
  assert.ok(resolveLocalShopperOrderCustomer(shopper(signedIn)) === null);
});
