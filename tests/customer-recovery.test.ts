import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createCustomerTestHandler } from "../lib/customer-test/http.ts";
import { limits } from "../lib/server/auth.ts";

const origin = "http://127.0.0.1:4372";
const page = "/customer/test";
const api = "/api/customer-test/";
const sessionName = "souqak_customer_test_session";
const contextName = "souqak_customer_test_context";

function setup(env: Record<string, string> = { SOUQAK_LOCAL_CUSTOMER_TEST: "1" }) {
  let now = 1_000_000;
  const handle = createCustomerTestHandler(() => now, env);
  return {
    advance: (ms: number) => { now += ms; },
    browser() {
      const cookies = new Map<string, string>();
      let csrf = "";
      async function request(path: string, form?: Record<string, string>, extra?: HeadersInit) {
        const headers = new Headers({
          Host: "127.0.0.1:4372",
          Cookie: [...cookies].map(([key, value]) => key + "=" + value).join("; "),
        });
        if (form) headers.set("Origin", origin);
        new Headers(extra).forEach((value, key) => headers.set(key, value));
        const response = await handle(new Request(origin + path, {
          method: form ? "POST" : "GET",
          headers,
          body: form ? new URLSearchParams({ csrf, ...form }) : undefined,
        }));
        for (const cookie of response.headers.getSetCookie()) {
          const [key, value] = cookie.split(";")[0].split("=");
          if (value) cookies.set(key, value);
          else cookies.delete(key);
        }
        return response;
      }
      async function open() {
        const reply = await request(page);
        assert.equal(reply.status, 200);
        const body = await reply.text();
        csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(body)?.[1] ?? "";
        return body;
      }
      async function act(action: string, fields: Record<string, string> = {}) {
        const reply = await request(api + action, fields);
        assert.equal(reply.status, 303, action);
        assert.equal(reply.headers.get("location"), page);
        return open();
      }
      return { request, open, act, cookies };
    },
  };
}

type Browser = ReturnType<ReturnType<typeof setup>["browser"]>;

function code(html: string, kind: "inbox" | "recovery") {
  const proof = new RegExp('data-testid="customer-test-' + kind + '-code">([a-f0-9]{64})<').exec(html)?.[1];
  assert.ok(proof, "expected a proof in the private synthetic inbox");
  return proof;
}

async function pendingAccount(browser: Browser) {
  await browser.open();
  const form = await browser.act("choose-customer");
  const email = /value="([^"]+@customer-test\.invalid)"/.exec(form)?.[1];
  assert.ok(email);
  const password = randomBytes(20).toString("hex");
  await browser.act("register", { email, password });
  return { email, password };
}

async function confirmedAccount(browser: Browser) {
  const account = await pendingAccount(browser);
  const proof = code(await browser.act("open-inbox"), "inbox");
  await browser.act("confirm", { code: proof });
  await browser.act("open-sign-in");
  return account;
}

async function recoveryRequest(browser: Browser) {
  await browser.act("open-recovery");
  return browser.act("request-recovery");
}

function newPassword(proof: string, password = randomBytes(20).toString("hex")) {
  return { code: proof, password, confirmation: password };
}

test("WEB-005a gives confirmed and unknown accounts the same public response", async () => {
  const fixture = setup();
  const owner = fixture.browser();
  const account = await confirmedAccount(owner);
  const guest = fixture.browser();
  await guest.open();
  await owner.act("open-recovery");
  await guest.act("open-recovery");
  const accepted = async (browser: Browser) => {
    const reply = await browser.request(api + "request-recovery", {});
    return {
      status: reply.status,
      location: reply.headers.get("location"),
      cookieCount: reply.headers.getSetCookie().length,
      hasBody: (await reply.text()) !== "",
    };
  };
  const known = await accepted(owner);
  const unknown = await accepted(guest);
  assert.deepEqual(known, { status: 303, location: page, cookieCount: 0, hasBody: false });
  assert.deepEqual(known, unknown);
  const neutralize = (html: string) => html.replace(/(name="csrf" value=")[a-f0-9]{64}/g, "$1");
  const knownPage = neutralize(await owner.open());
  assert.ok(knownPage === neutralize(await guest.open()), "public recovery pages differ");
  assert.ok(!knownPage.includes(account.email), "public response exposes account data");
  assert.ok(!knownPage.includes("customer-test-recovery-code"), "public response exposes a proof");
});

test("WEB-005b keeps proof in the requester's synthetic inbox", async () => {
  const fixture = setup();
  const owner = fixture.browser();
  const second = fixture.browser();
  const guest = fixture.browser();
  const ownerAccount = await confirmedAccount(owner);
  await confirmedAccount(second);
  await guest.open();
  await recoveryRequest(owner);
  await recoveryRequest(second);
  await guest.act("open-recovery");
  await guest.act("request-recovery", { email: ownerAccount.email });
  const proof = code(await owner.act("open-recovery-inbox"), "recovery");
  const secondInbox = await second.act("open-recovery-inbox");
  assert.ok(code(secondInbox, "recovery") !== proof);
  assert.ok(!(await guest.act("open-recovery-inbox")).includes("customer-test-recovery-code"));
  assert.ok((await second.act("reset-password", newPassword(proof))).includes("customer-test-error"));
  assert.ok((await owner.act("reset-password", newPassword(proof))).includes("customer-test-recovery-complete"));
});

test("WEB-005c expires proof and allows a fresh request", async () => {
  const fixture = setup();
  const owner = fixture.browser();
  await confirmedAccount(owner);
  await recoveryRequest(owner);
  const expired = code(await owner.act("open-recovery-inbox"), "recovery");
  fixture.advance(limits.recoveryMs);
  assert.ok(!(await owner.open()).includes("customer-test-recovery-code"));
  assert.ok((await owner.act("reset-password", newPassword(expired))).includes("customer-test-error"));
  await owner.act("request-recovery");
  const fresh = code(await owner.act("open-recovery-inbox"), "recovery");
  assert.ok(fresh !== expired);
  assert.ok((await owner.act("reset-password", newPassword(fresh))).includes("customer-test-recovery-complete"));
});

test("WEB-005d confirms the new password, revokes the old session and requires a fresh sign-in", async () => {
  const fixture = setup();
  const owner = fixture.browser();
  const account = await confirmedAccount(owner);
  await owner.act("sign-in", account);
  const oldSession = owner.cookies.get(sessionName);
  assert.ok(oldSession);
  await recoveryRequest(owner);
  const proof = code(await owner.act("open-recovery-inbox"), "recovery");
  const updated = newPassword(proof);
  const mismatch = await owner.act("reset-password", { ...updated, confirmation: updated.password + "x" });
  assert.ok(mismatch.includes("customer-test-error"));
  assert.ok(!mismatch.includes(updated.password));
  assert.equal((await owner.request(api + "profile")).status, 200);
  const submissions = await Promise.all([
    owner.request(api + "reset-password", updated),
    owner.request(api + "reset-password", updated),
  ]);
  assert.deepEqual(submissions.map((response) => response.status).sort(), [303, 403]);
  const completed = await owner.open();
  assert.ok(completed.includes("customer-test-recovery-complete"));
  assert.ok(!/customer-test-recovery-code|customer-test-account/.test(completed));
  assert.ok(!owner.cookies.has(sessionName));
  assert.equal((await owner.request(api + "profile")).status, 401);
  owner.cookies.set(sessionName, oldSession);
  assert.equal((await owner.request(api + "profile")).status, 401);
  await owner.act("recovery-sign-in");
  await recoveryRequest(owner);
  const newer = code(await owner.act("open-recovery-inbox"), "recovery");
  assert.ok(newer !== proof);
  assert.ok((await owner.act("reset-password", updated)).includes("customer-test-error"));
  await owner.act("leave-recovery");
  assert.ok((await owner.act("sign-in", account)).includes("customer-test-error"));
  assert.ok((await owner.act("sign-in", { email: account.email, password: updated.password })).includes("customer-test-account"));
});

test("WEB-059a denies guests and limits profile to the session owner's synthetic email", async () => {
  const fixture = setup();
  const owner = fixture.browser();
  const second = fixture.browser();
  const guest = fixture.browser();
  const profile = api + "profile";
  const denied = await guest.request(profile);
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.getSetCookie().length, 0);
  const a = await confirmedAccount(owner);
  const b = await confirmedAccount(second);
  await owner.act("sign-in", a);
  await second.act("sign-in", b);
  const response = await owner.request(profile);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { email: a.email });
  assert.deepEqual(await (await second.request(profile)).json(), { email: b.email });
  assert.equal((await second.request(profile + "?email=" + encodeURIComponent(a.email))).status, 404);
  assert.equal((await owner.request(profile, {})).status, 405);
  const session = owner.cookies.get(sessionName);
  assert.ok(session);
  assert.equal((await second.request(profile, undefined, {
    Cookie: contextName + "=" + second.cookies.get(contextName) + "; " + sessionName + "=" + session,
  })).status, 401);
  await owner.act("review-sign-out");
  await owner.act("sign-out", { intent: "confirm" });
  const signedOut = await owner.open();
  assert.ok(!signedOut.includes("customer-test-account"));
  assert.equal((await owner.request(profile)).status, 401);
  owner.cookies.set(sessionName, session);
  assert.equal((await owner.request(profile)).status, 401);
});

test("WEB-059b applies the trusted local boundary before reading any profile", async () => {
  const guest = setup().browser();
  assert.equal((await guest.request(api + "profile", undefined, { Host: "outside.invalid" })).status, 404);
  assert.equal((await guest.request(api + "profile", undefined, { "X-Forwarded-For": "192.0.2.10" })).status, 404);
  assert.equal((await setup({ SOUQAK_LOCAL_CUSTOMER_TEST: "1", RENDER: "1" }).browser().request(api + "profile")).status, 404);
  assert.equal((await guest.request(api + "profile")).status, 401);
});
