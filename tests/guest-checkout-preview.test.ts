import assert from "node:assert/strict";
import { test } from "node:test";

test("delivery accepts only the exact synthetic fixture choices", async () => {
  const { validatePreviewDelivery } =
    await import("../components/guest-checkout-preview/options.ts");

  assert.equal(validatePreviewDelivery("standard"), "standard");
  assert.equal(validatePreviewDelivery("express"), "express");
  for (const invalid of [
    "",
    "next-day",
    "STANDARD",
    " standard ",
    "__proto__",
    "constructor",
    undefined,
    null,
    1,
    ["standard"],
    { value: "standard" },
  ]) {
    assert.equal(validatePreviewDelivery(invalid), null);
  }
});

test("checkout preview requires an explicit opt-in and a trusted loopback request", async (t) => {
  const { guestCheckoutPreviewAllowed } =
    await import("../lib/server/guest-checkout-preview.ts");
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    SOUQAK_DASHBOARD_ORIGIN: "http://127.0.0.1:3142",
  };
  t.mock.property(process, "env", env);
  const request = new Headers({ host: "127.0.0.1:3142" });

  assert.equal(guestCheckoutPreviewAllowed(request), false);
  Object.assign(env, { SOUQAK_LOCAL_GUEST_CHECKOUT_PREVIEW: "true" });
  assert.equal(guestCheckoutPreviewAllowed(request), false);
  Object.assign(env, { SOUQAK_LOCAL_GUEST_CHECKOUT_PREVIEW: "1" });
  assert.equal(guestCheckoutPreviewAllowed(request), true);

  for (const headers of [
    {},
    { host: "127.0.0.1.example.test:3142" },
    { host: "127.0.0.1:3143" },
    { host: "127.0.0.1:3142", origin: "https://example.test" },
    { host: "127.0.0.1:3142", forwarded: "host=example.test" },
  ]) {
    assert.equal(guestCheckoutPreviewAllowed(new Headers(headers as HeadersInit)), false);
  }
  for (const hostEnvironment of ["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE"]) {
    Object.assign(env, { [hostEnvironment]: "1" });
    assert.equal(guestCheckoutPreviewAllowed(request), false);
    Reflect.deleteProperty(env, hostEnvironment);
  }
});
