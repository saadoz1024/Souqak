import { getLocalShopperOrder, listLocalShopperOrders } from "../lib/server/local-shopper-orders.ts";
import { getLocalCheckoutOutcome, type LocalCheckoutOutcomeSource } from "../lib/server/local-shopper-checkout-outcome.ts";
import { GET as closedListRoute } from "../app/api/local-shopper/orders/route.ts";
import type { LocalShopperDependencies, LocalShopperGrant, LocalShopperIdentity,
  LocalShopperMembership, LocalShopperScope } from "../lib/server/local-shopper-contract.ts";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import * as customerTestHttp from "../lib/customer-test/http.ts";
import { test } from "node:test";
import { limits } from "../lib/server/auth.ts";
import { localShopperDenied } from "../lib/server/local-shopper-authority.ts";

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

test("LS-J1-02 real J1 identities drive independent read fixtures in process", async (t) => {
  for (const key of ["SOUQAK_LOCAL_CUSTOMER_TEST", "SOUQAK_LOCAL_SHOPPER"]) {
    const before = process.env[key];
    process.env[key] = "1";
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }
  const readRequest = (b: ReturnType<typeof client>, suffix: string) => new Request(origin + "/api/local-shopper" + suffix, {
    headers: {
      Host: "127.0.0.1:4372",
      Cookie: [...b.cookies].map(([name, value]) => name + "=" + value).join("; "),
      Referer: origin + "/local-shopper" + suffix,
    },
  });
  const signIn = async (b: ReturnType<typeof client>, enrollment: Awaited<ReturnType<typeof enroll>>) => {
    await b.act("sign-in", { email: enrollment.email, password: enrollment.password });
  };
  const signedBrowser = async () => {
    const browser = client(customerTestHttp.customerTest);
    const enrollment = await enroll(browser);
    await browser.act("confirm", { code: enrollment.proof });
    await browser.act("open-sign-in");
    await signIn(browser, enrollment);
    return { browser, enrollment };
  };
  const resolve = customerTestHttp.resolveLocalShopperCustomer;
  const a = await signedBrowser();
  const b = await signedBrowser();
  const browseA = readRequest(a.browser, "/orders");
  const browseB = readRequest(b.browser, "/orders");
  const aIdentity = resolve(browseA);
  const bIdentity = resolve(browseB);
  assert.ok(aIdentity && bIdentity);
  assert.equal(aIdentity.accountId === bIdentity.accountId, false);

  const membership = (identity: LocalShopperIdentity, tenantId: string, membershipId: string): LocalShopperMembership => ({
    accountId: identity.accountId, tenantId, membershipId, role: "shopper",
    generation: "fixture-membership-1", expiresAt: identity.expiresAt,
  });
  const memberships = new Map([
    [aIdentity.accountId, membership(aIdentity, "tenant-a", "member-a")],
    [bIdentity.accountId, membership(bIdentity, "tenant-b", "member-b")],
  ]);
  const grants: LocalShopperGrant[] = [];
  const grant = (identity: LocalShopperIdentity, scope: LocalShopperScope) => {
    const member = memberships.get(identity.accountId);
    assert.ok(member);
    grants.push({
      ...scope, accountId: identity.accountId, sessionGeneration: identity.sessionGeneration,
      tenantId: member.tenantId, membershipId: member.membershipId, generation: member.generation,
      revision: "fixture-grant-1", source: "fixture", expiresAt: identity.expiresAt,
    });
  };
  const deps: LocalShopperDependencies = {
    env: process.env, now: Date.now, resolveIdentity: resolve,
    resolveMembership: (identity) => memberships.get(identity.accountId) ?? null,
    // The latest fixture grant replaces the previous session's grant for the same scope.
    resolveGrant: (member, scope) => grants.findLast((item) => item.accountId === member.accountId
      && item.action === scope.action && item.parent.kind === scope.parent.kind && item.parent.id === scope.parent.id) ?? null,
  };
  const rows = [
    { id: "order-a", accountId: aIdentity.accountId, tenantId: "tenant-a", source: "fixture", status: "shipped" },
    { id: "order-b", accountId: bIdentity.accountId, tenantId: "tenant-b", source: "fixture", status: "processing" },
  ];
  const list = async () => rows;
  const detailA = readRequest(a.browser, "/orders/order-a");
  const detailB = readRequest(b.browser, "/orders/order-a");
  const attemptA = readRequest(a.browser, "/checkout-outcome/attempt-a");
  const expectJson = async (response: Response, status: number, json: unknown) => {
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), json);
  };
  await expectJson(await listLocalShopperOrders(browseA, deps, list), 404, { error: "denied" });
  grant(aIdentity, { action: "orders.list", parent: { kind: "account", id: aIdentity.accountId } });
  grant(bIdentity, { action: "orders.list", parent: { kind: "account", id: bIdentity.accountId } });
  await expectJson(await listLocalShopperOrders(browseA, deps, list), 200, { orders: [{ id: "order-a" }] });
  await expectJson(await listLocalShopperOrders(browseB, deps, list), 200, { orders: [{ id: "order-b" }] });
  await expectJson(await listLocalShopperOrders(browseB, deps, async () => []), 200, { orders: [] });
  await expectJson(await getLocalShopperOrder(detailA, "order-a", deps, async () => rows[0]), 404, { error: "denied" });
  grant(aIdentity, { action: "orders.detail", parent: { kind: "order", id: "order-a" } });
  await expectJson(await getLocalShopperOrder(detailA, "order-a", deps, async () => rows[0]), 200,
    { order: { id: "order-a", status: "shipped" } });
  await expectJson(await getLocalShopperOrder(detailB, "order-a", deps, async () => rows[0]), 404, { error: "denied" });
  const attempt = { ...rows[0], id: "attempt-a", state: "uncertain" };
  const attemptSource: LocalCheckoutOutcomeSource = {
    readAttempt: async () => attempt,
    readConfirmation: async () => assert.fail("An uncertain attempt must not read an order"),
  };
  await expectJson(await getLocalCheckoutOutcome(attemptA, "attempt-a", deps, attemptSource), 404, { error: "denied" });
  grant(aIdentity, { action: "checkout-outcome.read", parent: { kind: "checkout-attempt", id: "attempt-a" } });
  await expectJson(await getLocalCheckoutOutcome(attemptA, "attempt-a", deps, attemptSource), 200, { outcome: "uncertain" });
  await expectJson(await closedListRoute(browseA), 404, { error: "denied" });
  await expectJson(await getLocalShopperOrder(detailA, "order-a", deps, async () => {
    await a.browser.act("review-sign-out");
    await a.browser.act("sign-out", { intent: "confirm" });
    return rows[0];
  }), 404, { error: "denied" });
  await signIn(a.browser, a.enrollment);
  const newSession = readRequest(a.browser, "/orders");
  const newIdentity = resolve(newSession);
  assert.ok(newIdentity);
  assert.equal(newIdentity.accountId, aIdentity.accountId);
  assert.notEqual(newIdentity.sessionGeneration, aIdentity.sessionGeneration);
  await expectJson(await listLocalShopperOrders(newSession, deps, list), 404, { error: "denied" });

  const listScope: LocalShopperScope = { action: "orders.list", parent: { kind: "account", id: newIdentity.accountId } };
  const originalMember = membership(newIdentity, "tenant-a", "member-a");
  const listGrant = (member: LocalShopperMembership, identity: LocalShopperIdentity): LocalShopperGrant => ({
    ...listScope, accountId: member.accountId, sessionGeneration: identity.sessionGeneration,
    tenantId: member.tenantId, membershipId: member.membershipId, generation: member.generation,
    revision: "fixture-grant-1", source: "fixture", expiresAt: identity.expiresAt,
  });
  const originalGrant = listGrant(originalMember, newIdentity);
  let selectedMember = originalMember;
  let selectedGrant: LocalShopperGrant | null = originalGrant;
  const listDeps: LocalShopperDependencies = {
    ...deps,
    resolveMembership: (identity) => identity.accountId === newIdentity.accountId ? selectedMember : null,
    resolveGrant: (member, scope) => member.accountId === newIdentity.accountId
      && scope.action === listScope.action && scope.parent.kind === listScope.parent.kind
      && scope.parent.id === listScope.parent.id ? selectedGrant : null,
  };

  const readList = (value: unknown, request = newSession) => listLocalShopperOrders(request, listDeps, async () => value);
  await t.test("LS-J1-03 authorized list distinguishes empty rows from an unavailable source", async () => {
    await expectJson(await readList(rows), 200, { orders: [{ id: "order-a" }] });
    await expectJson(await readList([]), 200, { orders: [] });
    await expectJson(await readList(null), 503, { error: "unavailable" });
  });

  async function expectHeldListDenial(changeAuthority: () => unknown, request = newSession) {
    const started = Promise.withResolvers<void>();
    const held = Promise.withResolvers<typeof rows>();
    let reads = 0;
    const pending = listLocalShopperOrders(request, listDeps, async () => {
      reads++;
      started.resolve();
      return held.promise;
    });
    try {
      await Promise.race([
        started.promise,
        pending.then(() => assert.fail("list settled before the reader started")),
      ]);
      assert.equal(reads, 1);
      await changeAuthority();
    } finally {
      held.resolve(rows);
    }
    await expectJson(await pending, 404, { error: "denied" });
    assert.equal(reads, 1);
  }

  await t.test("LS-J1-03 held list denies after replacement with another authorized membership", async () => {
    try {
      await expectHeldListDenial(async () => {
        selectedMember = membership(newIdentity, "tenant-c", "member-c");
        selectedGrant = listGrant(selectedMember, newIdentity);
        const newRows = [{ ...rows[0], tenantId: selectedMember.tenantId, id: "order-c" }];
        await expectJson(await readList(newRows), 200, { orders: [{ id: "order-c" }] });
      });
    } finally {
      selectedMember = originalMember;
      selectedGrant = originalGrant;
    }
  });

  await t.test("LS-J1-03 held list denies after only its list grant is revoked", async () => {
    try {
      await expectHeldListDenial(() => { selectedGrant = null; });
    } finally {
      selectedGrant = originalGrant;
    }
  });

  await t.test("LS-J1-03 held list denies after the initiating J1 session signs out", async () => {
    await expectHeldListDenial(async () => {
      await a.browser.act("review-sign-out");
      await a.browser.act("sign-out", { intent: "confirm" });
      assert.equal(resolve(newSession), null);
    });
  });

  await t.test("LS-J1-03 a freshly authorized J1 session cannot release the old session's held list", async () => {
    await signIn(a.browser, a.enrollment);
    const initiatingRequest = readRequest(a.browser, "/orders");
    const initiatingIdentity = resolve(initiatingRequest);
    assert.ok(initiatingIdentity);
    selectedMember = membership(initiatingIdentity, "tenant-a", "member-a");
    selectedGrant = listGrant(selectedMember, initiatingIdentity);
    await expectHeldListDenial(async () => {
      await a.browser.act("review-sign-out");
      await a.browser.act("sign-out", { intent: "confirm" });
      await signIn(a.browser, a.enrollment);
      const replacementRequest = readRequest(a.browser, "/orders");
      const replacementIdentity = resolve(replacementRequest);
      assert.ok(replacementIdentity);
      assert.notEqual(replacementIdentity.sessionGeneration, initiatingIdentity.sessionGeneration);
      assert.equal(resolve(initiatingRequest), null);
      selectedMember = membership(replacementIdentity, "tenant-a", "member-a");
      selectedGrant = listGrant(selectedMember, replacementIdentity);
      await expectJson(await readList(rows, replacementRequest), 200, { orders: [{ id: "order-a" }] });
    }, initiatingRequest);
  });

  await t.test("WEB-055/060/061 loopback serves authorized checkout outcome, order lists and detail", {
    skip: process.env.SOUQAK_WEB060_LOOPBACK !== "1",
    timeout: 10_000,
  }, async () => {
    const ownRequest = readRequest(a.browser, "/orders");
    const detailPath = "/api/local-shopper/orders/order-a";
    const ownDetail = readRequest(a.browser, "/orders/order-a");
    const foreignDetail = readRequest(b.browser, "/orders/order-a");
    const detailIdentity = resolve(ownDetail);
    assert.ok(detailIdentity);
    grant(detailIdentity, { action: "orders.detail", parent: { kind: "order", id: "order-a" } });
    const orderDetail = { ...rows[0], internal: "fixture-only" };
    let detailRow: unknown = orderDetail;
    let pauseDetail: (() => Promise<void>) | undefined;
    let detailReads = 0;
    const outcomeSuffix = "/checkout-outcome/attempt-a";
    const outcomePath = "/api/local-shopper" + outcomeSuffix;
    const ownOutcome = readRequest(a.browser, outcomeSuffix);
    const foreignOutcome = readRequest(b.browser, outcomeSuffix);
    const outcomeScope: LocalShopperScope = {
      action: "checkout-outcome.read", parent: { kind: "checkout-attempt", id: attempt.id },
    };
    grant(detailIdentity, outcomeScope);
    const confirmedAttempt = { ...attempt, state: "confirmed", orderId: rows[0].id };
    const orderConfirmation = { ...rows[0], kind: "order-confirmation", attemptId: attempt.id };
    const recordedAttempts = new Map<string, unknown>([[attempt.id, attempt]]);
    const recordedOrders = new Map<string, unknown>([[orderConfirmation.id, orderConfirmation]]);
    const recordedAccounts = new Map([[detailIdentity.accountId, new Map([
      [rows[0].tenantId, { attempts: recordedAttempts, orders: recordedOrders }],
    ])]]);
    let outcomeReads = 0;
    let confirmationReads = 0;
    let pauseOutcome: (() => Promise<void>) | undefined;
    let outcomeNow = Date.now;
    let outcomeRevoked = false;
    const outcomeDeps: LocalShopperDependencies = {
      ...deps,
      now: () => outcomeNow(),
      resolveGrant: (member, scope) => outcomeRevoked ? null : deps.resolveGrant(member, scope),
    };
    const outcomeSource: LocalCheckoutOutcomeSource = {
      async readAttempt(access) {
        outcomeReads++;
        return recordedAccounts.get(access.identity.accountId)?.get(access.membership.tenantId)
          ?.attempts.get(access.grant.parent.id) ?? null;
      },
      async readConfirmation(access, orderId) {
        confirmationReads++;
        const result = recordedAccounts.get(access.identity.accountId)?.get(access.membership.tenantId)
          ?.orders.get(orderId) ?? null;
        await pauseOutcome?.();
        return result;
      },
    };
    const ownRows = [{ ...rows[0], id: "order-z" }, rows[1], rows[0]];
    let fixtureRows: typeof ownRows = [];
    let pauseRead: (() => Promise<void>) | undefined;
    let reads = 0;
    const server = createServer(async (incoming, outgoing) => {
      let response = localShopperDenied();
      try {
        const headers = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
        }
        const request = new Request(origin + incoming.url, { method: incoming.method, headers });
        const { pathname } = new URL(request.url);
        if (pathname === outcomePath) {
          response = await getLocalCheckoutOutcome(request, attempt.id, outcomeDeps, outcomeSource);
        } else if (pathname === detailPath) {
          response = await getLocalShopperOrder(request, "order-a", deps, async () => {
            detailReads++;
            const result = detailRow;
            await pauseDetail?.();
            return result;
          });
        } else {
          response = await listLocalShopperOrders(request, listDeps, async (access) => {
            reads++;
            const scoped = fixtureRows.filter((row) => row.accountId === access.identity.accountId
              && row.tenantId === access.membership.tenantId);
            await pauseRead?.();
            return scoped;
          });
        }
      } catch {
        // Invalid HTTP input has the same closed response as an unauthorized request.
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(await response.text());
    });

    server.listen(4372, "127.0.0.1");
    await once(server, "listening");
    const fetchOrder = (request: Request, path = "/api/local-shopper/orders", method = "GET") => fetch(origin + path, {
      method,
      headers: request.headers,
      signal: AbortSignal.timeout(4_000),
    });
    try {
      await expectJson(await fetchOrder(ownRequest), 200, { orders: [] });
      fixtureRows = ownRows;
      await expectJson(await fetchOrder(ownRequest), 200, { orders: [{ id: "order-z" }, { id: "order-a" }] });
      await expectJson(await fetchOrder(browseB), 404, { error: "denied" });
      await expectJson(await fetchOrder(ownRequest, "/api/local-shopper/orders?account=other"), 404, { error: "denied" });
      assert.equal(reads, 2);

      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      pauseRead = () => {
        started.resolve();
        return release.promise;
      };
      const pending = fetchOrder(ownRequest);
      try {
        await Promise.race([started.promise, pending.then(() => assert.fail("response settled before the read began"))]);
        selectedGrant = null;
        await expectJson(await fetchOrder(ownRequest), 404, { error: "denied" });
        assert.equal(reads, 3);
      } finally {
        release.resolve();
      }
      await expectJson(await pending, 404, { error: "denied" });

      await expectJson(await fetchOrder(foreignOutcome, outcomePath), 404, { error: "denied" });
      await expectJson(await fetchOrder(new Request(origin + outcomePath), outcomePath), 404, { error: "denied" });
      await expectJson(await fetchOrder(ownOutcome, outcomePath + "?account=other"), 404, { error: "denied" });
      await expectJson(await fetchOrder(ownOutcome, outcomePath, "POST"), 405, { error: "method-not-allowed" });
      assert.equal(outcomeReads, 0);

      for (const [row, outcome] of [
        [attempt, "uncertain"],
        [{ ...attempt, state: "processing" }, "processing"],
        [null, "unavailable"],
      ] as const) {
        recordedAttempts.set(attempt.id, row);
        await expectJson(await fetchOrder(ownOutcome, outcomePath), 200, { outcome });
      }
      assert.equal(confirmationReads, 0);
      recordedAttempts.set(attempt.id, { ...confirmedAttempt, confirmation: orderConfirmation });
      for (const row of [
        null,
        { ...orderConfirmation, attemptId: "attempt-b" },
        { ...orderConfirmation, id: "order-b" },
        { ...orderConfirmation, accountId: bIdentity.accountId },
        { ...orderConfirmation, tenantId: "tenant-b" },
      ]) {
        recordedOrders.set(orderConfirmation.id, row);
        await expectJson(await fetchOrder(ownOutcome, outcomePath), 200, { outcome: "unavailable" });
      }
      recordedOrders.set(orderConfirmation.id, orderConfirmation);
      await expectJson(await fetchOrder(ownOutcome, outcomePath), 200, { outcome: "confirmed" });
      recordedAttempts.set(attempt.id, { ...attempt, accountId: bIdentity.accountId, tenantId: "tenant-b" });
      await expectJson(await fetchOrder(ownOutcome, outcomePath), 404, { error: "denied" });
      outcomeNow = () => detailIdentity.expiresAt;
      await expectJson(await fetchOrder(ownOutcome, outcomePath), 404, { error: "denied" });
      assert.equal(outcomeReads, 10);
      assert.equal(confirmationReads, 6);
      outcomeNow = Date.now;

      recordedAttempts.set(attempt.id, confirmedAttempt);
      const outcomeStarted = Promise.withResolvers<void>();
      const releaseOutcome = Promise.withResolvers<void>();
      pauseOutcome = () => {
        outcomeStarted.resolve();
        return releaseOutcome.promise;
      };
      const pendingOutcome = fetchOrder(ownOutcome, outcomePath);
      try {
        await Promise.race([
          outcomeStarted.promise,
          pendingOutcome.then(() => assert.fail("response settled before the outcome read began")),
        ]);
        outcomeRevoked = true;
        await expectJson(await fetchOrder(ownOutcome, outcomePath), 404, { error: "denied" });
        assert.equal(outcomeReads, 11);
        assert.equal(confirmationReads, 7);
      } finally {
        releaseOutcome.resolve();
      }
      await expectJson(await pendingOutcome, 404, { error: "denied" });

      await expectJson(await fetchOrder(ownDetail, detailPath), 200,
        { order: { id: "order-a", status: "shipped" } });
      await expectJson(await fetchOrder(foreignDetail, detailPath), 404, { error: "denied" });
      assert.equal(detailReads, 1);

      // An authorized lookup may return no row or a mis-scoped row for the requested ID.
      for (const row of [null, { ...rows[1], id: orderDetail.id }]) {
        detailRow = row;
        await expectJson(await fetchOrder(ownDetail, detailPath), 404, { error: "denied" });
      }
      detailRow = { ...orderDetail, status: undefined };
      await expectJson(await fetchOrder(ownDetail, detailPath), 503, { error: "unavailable" });
      assert.equal(detailReads, 4);

      detailRow = orderDetail;
      const detailStarted = Promise.withResolvers<void>();
      const releaseDetail = Promise.withResolvers<void>();
      pauseDetail = () => {
        detailStarted.resolve();
        return releaseDetail.promise;
      };
      const pendingDetail = fetchOrder(ownDetail, detailPath);
      try {
        await Promise.race([
          detailStarted.promise,
          pendingDetail.then(() => assert.fail("response settled before the detail read began")),
        ]);
        await a.browser.act("review-sign-out");
        await a.browser.act("sign-out", { intent: "confirm" });
        await expectJson(await fetchOrder(ownDetail, detailPath), 404, { error: "denied" });
        assert.equal(detailReads, 5);
      } finally {
        releaseDetail.resolve();
      }
      await expectJson(await pendingDetail, 404, { error: "denied" });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    }
  });
});
