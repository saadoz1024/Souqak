import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as customerTestHttp from "../lib/customer-test/http.ts";
import { test } from "node:test";
import { limits } from "../lib/server/auth.ts";
import { GET as getPage } from "../app/customer/test/route.ts";
import { GET as getAction, POST as postAction } from "../app/api/customer-test/[action]/route.ts";

const origin = "http://127.0.0.1:4372";
const page = "/customer/test";
const api = "/api/customer-test/";
const enabled = { SOUQAK_LOCAL_CUSTOMER_TEST: "1" };
const contextCookie = "souqak_customer_test_context";
const sessionCookie = "souqak_customer_test_session";
const { createCustomerTestHandler } = customerTestHttp;

async function harness(env: Parameters<typeof createCustomerTestHandler>[1] = enabled) {
  let now = 1_000_000;
  return { handle: createCustomerTestHandler(() => now, env), advance: (ms: number) => { now += ms; } };
}

function client(handle: Awaited<ReturnType<typeof harness>>["handle"]) {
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

test("CT-01 requires opt-in and exact Host independently of Next URL normalization", async () => {
  for (const env of [{}, { SOUQAK_LOCAL_CUSTOMER_TEST: "true" }, { ...enabled, RENDER: "true" }, { ...enabled, VERCEL: "1" }]) {
    const { handle } = await harness(env);
    assert.equal((await client(handle).request(page)).status, 404);
    assert.equal((await client(handle).request(api + "session")).status, 404);
  }
  const { handle } = await harness();
  const b = client(handle);
  for (const host of ["localhost:4372", "127.0.0.1", "127.0.0.1:3160", "127.0.0.1:4317", "127.0.0.1:4372, 127.0.0.1:4372"]) {
    assert.equal((await b.request(page, undefined, { Host: host })).status, 404);
  }
  assert.equal((await handle(new Request(origin + page))).status, 404);
  assert.equal((await b.request(page, undefined, {}, "https://127.0.0.1:4372")).status, 404);
  assert.equal((await b.request(page, undefined, {}, "http://outside.invalid:4372")).status, 404);
  assert.equal((await b.request(page, undefined, {}, "http://localhost:4372")).status, 200);
  for (const extra of [
    { forwarded: "host=127.0.0.1:4372" }, { "x-forwarded-host": "outside.invalid" },
    { "x-forwarded-for": "127.0.0.1, 127.0.0.1" }, { "x-forwarded-proto": "https" },
    { "x-forwarded-port": "80" }, { "x-real-ip": "127.0.0.1" },
  ] as HeadersInit[]) assert.equal((await b.request(page, undefined, extra)).status, 404);
  assert.equal((await b.request(page, undefined, {
    "x-forwarded-host": "127.0.0.1:4372", "x-forwarded-for": "127.0.0.1",
    "x-forwarded-proto": "http", "x-forwarded-port": "4372",
  })).status, 200);
});

test("CT-02 rejects unsafe origins, unsafe form bodies and a different context's CSRF token", async () => {
  const { handle } = await harness();
  const a = client(handle);
  const b = client(handle);
  const html = await a.open();
  await b.open();
  const csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(html)?.[1] ?? "";
  for (const extra of [{ Origin: "http://localhost:4372" }, { Origin: "null" }, { Origin: "" },
    { "Sec-Fetch-Site": "same-site" }, { Referer: "http://outside.invalid/customer/test" }] as HeadersInit[]) {
    assert.equal((await a.request(api + "choose-customer", {}, extra)).status, 404);
  }
  assert.equal((await a.request(api + "choose-customer", {}, { "Content-Type": "text/plain" })).status, 403);
  assert.equal((await handle(new Request(origin + api + "choose-customer", {
    method: "POST",
    headers: { Host: "127.0.0.1:4372" },
    body: new URLSearchParams(),
  }))).status, 403);
  assert.equal((await a.request(api + "choose-customer", { csrf: "" })).status, 403);
  assert.equal((await b.request(api + "choose-customer", { csrf })).status, 403);
  assert.equal((await a.request(api + "choose-customer", { padding: "a".repeat(5_000) })).status, 413);
  assert.equal((await a.request(api + "choose-customer")).status, 405);
  assert.equal((await a.request(api + "scope", {})).status, 404);
  assert.match(await a.open(), /data-testid="customer-test-welcome"/);
});

test("CT-03 confirms once and signs in separately with isolated customer contexts", async () => {
  const { handle } = await harness();
  const first = client(handle);
  const second = client(handle);
  const a = await enroll(first);
  const b = await enroll(second);
  assert.notEqual(a.email, b.email);
  assert.notEqual(a.proof, b.proof);
  assert.equal((await first.request(api + "register", { email: a.email, password: b.password })).status, 403);
  assert.equal((await first.request(api + "sign-in", { email: a.email, password: a.password })).status, 403);
  assert.equal((await second.request(api + "session")).status, 401);
  const wrong = await second.act("confirm", { code: a.proof });
  assert.match(wrong, /data-testid="customer-test-error"/);
  assert.ok(!wrong.includes(a.proof));
  assert.match(await first.act("confirm", { code: "invalid" }), /data-testid="customer-test-error"/);
  const confirmed = await first.act("confirm", { code: a.proof });
  assert.match(confirmed, /data-testid="customer-test-complete"/);
  assert.ok(!confirmed.includes(a.proof));
  assert.equal((await first.request(api + "confirm", { code: a.proof })).status, 403);
  assert.equal((await first.request(api + "session")).status, 401);
  await first.act("open-sign-in");
  assert.match(await first.act("sign-in", { email: a.email, password: b.password }), /data-testid="customer-test-error"/);
  await second.act("confirm", { code: b.proof });
  await second.act("open-sign-in");
  assert.match(await second.act("sign-in", { email: a.email, password: a.password }), /data-testid="customer-test-error"/);
  const signed = await first.act("sign-in", { email: a.email, password: a.password });
  assert.match(signed, /data-testid="customer-test-account"/);
  assert.ok(signed.includes(a.email));
  assert.ok(!signed.includes(a.password) && !signed.includes(a.proof) && !signed.includes(b.email));
  assert.deepEqual(await (await first.request(api + "session")).json(), { email: a.email, expiresAt: 1_000_000 + limits.sessionMs });
  const session = first.cookies.get(sessionCookie) ?? "";
  assert.ok(/^[a-f0-9]{64}$/.test(session));
  second.cookies.set(sessionCookie, session);
  assert.equal((await second.request(api + "session")).status, 401);
  assert.ok(!second.cookies.has(sessionCookie));
  assert.ok((await second.act("sign-in", { email: b.email, password: b.password })).includes(b.email));
  assert.equal((await first.request(api + "session")).status, 200);
});

test("CT-04 expires confirmation and clears an expired session on direct page entry", async () => {
  const { handle, advance } = await harness();
  const browser = client(handle);
  const a = await enroll(browser);
  advance(limits.confirmationMs);
  const expired = await browser.act("confirm", { code: a.proof });
  assert.ok(!expired.includes(a.proof));
  assert.match(expired, /data-testid="customer-test-error"/);
  const password = randomBytes(24).toString("hex");
  await browser.act("register", { email: a.email, password });
  const inbox = await browser.act("open-inbox");
  const proof = /data-testid="customer-test-inbox-code">([a-f0-9]{64})</.exec(inbox)?.[1];
  assert.ok(proof && proof !== a.proof);
  await browser.act("confirm", { code: proof });
  await browser.act("open-sign-in");
  await browser.act("sign-in", { email: a.email, password });
  advance(limits.sessionMs);
  const stale = await browser.open();
  assert.match(stale, /data-testid="customer-test-sign-in"/);
  assert.doesNotMatch(stale, /data-testid="customer-test-account"/);
  assert.ok(!browser.cookies.has(sessionCookie));
});

test("CT-05 requires deliberate sign-out and refuses replay of a revoked session", async () => {
  const { handle } = await harness();
  const browser = client(handle);
  const a = await enroll(browser);
  await browser.act("confirm", { code: a.proof });
  await browser.act("open-sign-in");
  await browser.act("sign-in", { email: a.email, password: a.password });
  const saved = browser.cookies.get(sessionCookie) ?? "";
  assert.equal((await browser.request(api + "sign-out", { intent: "confirm" })).status, 403);
  assert.match(await browser.act("review-sign-out"), /data-testid="customer-test-sign-out-review"/);
  assert.equal((await browser.request(api + "sign-out", {})).status, 403);
  await browser.act("cancel-sign-out");
  assert.equal((await browser.request(api + "session")).status, 200);
  assert.equal((await browser.request(api + "sign-out", { intent: "confirm" })).status, 403);
  await browser.act("review-sign-out");
  assert.match(await browser.act("sign-out", { intent: "confirm" }), /data-testid="customer-test-sign-in"/);
  assert.ok(!browser.cookies.has(sessionCookie));
  browser.cookies.set(sessionCookie, saved);
  assert.equal((await browser.request(api + "session")).status, 401);
  assert.ok(!browser.cookies.has(sessionCookie));
});

test("CT-06 a fresh handler invalidates both pending proofs and active authority", async () => {
  const previous = (await harness()).handle;
  const active = client(previous);
  const pending = client(previous);
  const first = await enroll(active);
  const second = await enroll(pending);
  await active.act("confirm", { code: first.proof });
  await active.act("open-sign-in");
  await active.act("sign-in", { email: first.email, password: first.password });

  const fresh = (await harness()).handle;
  const restarted = client(fresh);
  for (const [key, value] of active.cookies) restarted.cookies.set(key, value);
  assert.equal((await restarted.request(api + "session")).status, 401);
  assert.equal(restarted.cookies.has(sessionCookie), false);
  assert.equal((await restarted.open()).includes(first.email), false);

  const pendingRestart = client(fresh);
  for (const [key, value] of pending.cookies) pendingRestart.cookies.set(key, value);
  assert.equal((await pendingRestart.request(api + "confirm", { code: second.proof })).status, 403);
  assert.equal((await pendingRestart.open()).includes(second.proof), false);
});

test("CT-07 Arabic keeps native forms and the browsing context", async () => {
  const browser = client((await harness()).handle);
  assert.match(await browser.open(), /<html lang="en" dir="ltr">/);
  const ar = await browser.act("language");
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(ar, /action="\/api\/customer-test\/choose-customer"/);
  const form = await browser.act("choose-customer");
  assert.match(form, /<html lang="ar" dir="rtl">/);
  assert.match(form, /type="password"[^>]*autocomplete="new-password"/);
  assert.match(await browser.act("back"), /data-testid="customer-test-welcome"/);
});
test("CT-08 a form that finishes after browser context expiry cannot change state", async () => {
  const { handle, advance } = await harness();
  const browser = client(handle);
  const html = await browser.open();
  const csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(html)?.[1] ?? "";
  const context = browser.cookies.get("souqak_customer_test_context");
  assert.ok(context && csrf);
  let finish!: () => void;
  const body = new ReadableStream<Uint8Array>({ start(controller) {
    finish = () => {
      controller.enqueue(new TextEncoder().encode(new URLSearchParams({ csrf }).toString()));
      controller.close();
    };
  } });
  const response = handle(new Request(origin + api + "choose-customer", {
    method: "POST",
    headers: {
      Host: "127.0.0.1:4372",
      Origin: origin,
      Cookie: "souqak_customer_test_context=" + context,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    duplex: "half",
  } as RequestInit & { duplex: "half" }));
  advance(24 * 60 * 60 * 1000);
  finish();
  assert.equal((await response).status, 403);
});

test("CT-09 conflicting request context cannot bootstrap a browser", async () => {
  const browser = client((await harness()).handle);
  for (const extra of [{ Origin: "" }, { "Sec-Fetch-Site": "invalid" }, { Referer: "" }] as HeadersInit[]) {
    const response = await browser.request(page, undefined, extra);
    assert.equal(response.status, 404);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
});

test("CT-10 own profile reports the earlier browser-context deadline", async () => {
  const { handle, advance } = await harness();
  const browser = client(handle);
  await browser.open();
  const contextDeadline = 1_000_000 + 24 * 60 * 60 * 1000;
  advance(23 * 60 * 60 * 1000);
  const a = await enroll(browser);
  await browser.act("confirm", { code: a.proof });
  await browser.act("open-sign-in");
  const signedIn = await browser.request(api + "sign-in", { email: a.email, password: a.password });
  assert.equal(signedIn.status, 303);
  assert.ok(signedIn.headers.getSetCookie().some((value) => value.endsWith("Max-Age=3600")));
  assert.equal((await (await browser.request(api + "session")).json()).expiresAt, contextDeadline);
  advance(60 * 60 * 1000);
  assert.equal((await browser.request(api + "session")).status, 401);
});
test("CT-12 resolves the shared J1 authority directly in-process", async (t) => {
  const original = process.env.SOUQAK_LOCAL_CUSTOMER_TEST;
  process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "1";
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  t.after(() => {
    if (original === undefined) delete process.env.SOUQAK_LOCAL_CUSTOMER_TEST;
    else process.env.SOUQAK_LOCAL_CUSTOMER_TEST = original;
  });
  const { customerTest, resolveLocalCustomer } = customerTestHttp;
  const first = client(customerTest);
  const second = client(customerTest);
  const pending = await enroll(first);
  const other = await enroll(second);
  const cookieHeader = (browser: ReturnType<typeof client>) =>
    [...browser.cookies].map(([name, value]) => name + "=" + value).join("; ");
  const request = (cookie: string | null, extra?: HeadersInit, url = origin) => {
    const headers = new Headers({ Host: "127.0.0.1:4372" });
    if (cookie !== null) headers.set("Cookie", cookie);
    new Headers(extra).forEach((value, name) => headers.set(name, value));
    return new Request(url + "/api/draft", { headers });
  };
  const confirm = async (browser: ReturnType<typeof client>, account: typeof pending) => {
    await browser.act("confirm", { code: account.proof });
    await browser.act("open-sign-in");
  };
  const signIn = async (browser: ReturnType<typeof client>, account: typeof pending) => {
    assert.match(await browser.act("sign-in", { email: account.email, password: account.password }),
      /data-testid="customer-test-account"/);
  };
  await t.test("CT-12a rejects an unconfirmed account", () => {
    assert.equal(typeof resolveLocalCustomer, "function", "Expected the J1 resolver export");
    assert.equal(resolveLocalCustomer(request(cookieHeader(first))) === null, true);
  });
  await confirm(first, pending);
  await t.test("CT-12b requires a separate sign-in after confirmation", () => {
    assert.equal(resolveLocalCustomer(request(cookieHeader(first))) === null, true);
  });
  await confirm(second, other);
  await signIn(second, other);
  const earlier = request(cookieHeader(second));
  await t.test("CT-12c rechecks session expiry while the context stays active", () => {
    assert.ok(resolveLocalCustomer(earlier));
    now += limits.sessionMs - 1;
    assert.ok(resolveLocalCustomer(earlier));
    now++;
    assert.equal(resolveLocalCustomer(earlier) === null, true);
  });
  now = 1_000_000 + 23 * 60 * 60 * 1000;
  await signIn(first, pending);
  const activeCookie = cookieHeader(first);
  const active = request(activeCookie);
  const boundSession = first.cookies.get(sessionCookie);
  assert.ok(boundSession);

  await t.test("CT-12d resolves only the account ID and earlier deadline after sign-in", () => {
    assert.equal(typeof resolveLocalCustomer, "function", "Expected the J1 resolver export");
    const principal = resolveLocalCustomer(active);
    assert.ok(principal);
    assert.deepEqual(Object.keys(principal).sort(), ["accountId", "expiresAt"]);
    assert.match(principal.accountId, /^[a-f0-9-]{36}$/);
    assert.equal(principal.expiresAt, 1_000_000 + 24 * 60 * 60 * 1000);
    assert.deepEqual(resolveLocalCustomer(active), principal);
    assert.deepEqual(resolveLocalCustomer(request(activeCookie + '; preference="dark"')), principal);
  });

  await t.test("CT-12e rejects missing, malformed, duplicate and mismatched cookies", () => {
    const otherContext = second.cookies.get(contextCookie);
    assert.ok(otherContext);
    for (const cookie of [null, contextCookie + "=" + otherContext, sessionCookie + "=" + boundSession,
      activeCookie.replace(boundSession, "invalid"), activeCookie + "; " + activeCookie,
      activeCookie + ", " + activeCookie, activeCookie + "; " + sessionCookie,
      activeCookie + "; " + contextCookie + '="invalid"',
      contextCookie + "=" + otherContext + "; " + sessionCookie + "=" + boundSession]) {
      assert.equal(resolveLocalCustomer(request(cookie)) === null, true);
    }
  });

  await t.test("CT-12f rechecks opt-in, hosting and local request headers", () => {
    assert.ok(resolveLocalCustomer(request(activeCookie, {
      "X-Forwarded-Host": "127.0.0.1:4372",
      "X-Forwarded-Port": "4372",
      "X-Forwarded-Proto": "http",
      "X-Forwarded-For": "::ffff:127.0.0.1",
    }, "http://localhost:4372")));
    assert.equal(resolveLocalCustomer(request(activeCookie, { Host: "localhost:4372" })) === null, true);
    assert.equal(resolveLocalCustomer(request(activeCookie, { Forwarded: "for=127.0.0.1" })) === null, true);
    assert.equal(resolveLocalCustomer(request(activeCookie, { Origin: "http://outside.invalid" })) === null, true);
    assert.equal(resolveLocalCustomer(request(activeCookie, {}, "https://127.0.0.1:4372")) === null, true);
    process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "0";
    try {
      assert.equal(resolveLocalCustomer(active) === null, true);
    } finally {
      process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "1";
    }
    const render = process.env.RENDER;
    process.env.RENDER = "true";
    try {
      assert.equal(resolveLocalCustomer(active) === null, true);
    } finally {
      if (render === undefined) delete process.env.RENDER;
      else process.env.RENDER = render;
    }
  });

  await t.test("CT-12g refuses an active cookie pair in a fresh process", () => {
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import { readFileSync } from "node:fs";
      import { resolveLocalCustomer } from "./lib/customer-test/http.ts";
      const request = new Request("http://127.0.0.1:4372/api/draft", {
        headers: { Host: "127.0.0.1:4372", Cookie: readFileSync(0, "utf8") },
      });
      process.exitCode = resolveLocalCustomer(request) === null ? 0 : 1;
    `], { input: activeCookie });
    assert.equal(child.status, 0);
  });

  await t.test("CT-12h rechecks sign-out and rejects replay after a new sign-in", async () => {
    const principal = resolveLocalCustomer(active);
    assert.ok(principal);
    await first.act("review-sign-out");
    await first.act("sign-out", { intent: "confirm" });
    assert.equal(resolveLocalCustomer(active) === null, true);
    await signIn(first, pending);
    assert.deepEqual(resolveLocalCustomer(request(cookieHeader(first))), principal);
    assert.equal(resolveLocalCustomer(active) === null, true);
  });

  await t.test("CT-12i rechecks context expiry at the deadline", () => {
    const current = request(cookieHeader(first));
    now += 60 * 60 * 1000 - 1;
    assert.ok(resolveLocalCustomer(current));
    now++;
    assert.equal(resolveLocalCustomer(current) === null, true);
  });
});

test("CT-11 exported page and action handlers share authority on Next-normalized URLs", async () => {
  const original = process.env.SOUQAK_LOCAL_CUSTOMER_TEST;
  process.env.SOUQAK_LOCAL_CUSTOMER_TEST = "1";
  try {
    const forwarding = {
      "X-Forwarded-Host": "127.0.0.1:4372",
      "X-Forwarded-Port": "4372",
      "X-Forwarded-Proto": "http",
      "X-Forwarded-For": "::ffff:127.0.0.1",
    };
    const browser = client((request) => {
      if (new URL(request.url).pathname === page) return getPage(request);
      return request.method === "GET" ? getAction(request) : postAction(request);
    });
    const url = "http://localhost:4372";
    const first = await browser.request(page, undefined, forwarding, url);
    assert.equal(first.status, 200);
    await browser.open();
    const posted = await browser.request(api + "choose-customer", {}, forwarding, url);
    assert.equal(posted.status, 303);
    assert.ok((await browser.open()).includes('data-testid="customer-test-registration"'));
    assert.equal((await browser.request(api + "session", undefined, forwarding, url)).status, 401);
  } finally {
    if (original === undefined) delete process.env.SOUQAK_LOCAL_CUSTOMER_TEST;
    else process.env.SOUQAK_LOCAL_CUSTOMER_TEST = original;
  }
});
