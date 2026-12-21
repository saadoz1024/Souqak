import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationAuthority } from "../lib/server/local-conversations.ts";

const origin = "http://127.0.0.1:3189";
const endpoint = "/api/local-conversations";
const vendor: ConversationAuthority = {
  principal: "synthetic-vendor-a",
  tenant: "synthetic-merchant-a",
  role: "vendor",
  instance: "test-instance",
  generation: "test-generation",
  activeMembership: true,
  syntheticConversationRead: true,
};

function request(body: unknown, headers: Record<string, string> = {}, url = origin + endpoint) {
  return new Request(url, {
    method: "POST",
    headers: {
      Host: "127.0.0.1:3189", Origin: origin, "Content-Type": "application/json",
      "X-Session-Instance": "test-instance", ...headers,
    },
    body: JSON.stringify(body),
  });
}

const local = { flag: "1", origin, hosted: false };
const list = { action: "list" };
const detail = { action: "detail", id: "demo-vendor-stock" };

async function expectError(response: Response, status: number) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), { error: "unavailable" });
}

test("VEN-032 actual POST stays denied even with the local flag and confirmed-instance header", async () => {
  const oldFlag = process.env.SOUQAK_LOCAL_CONVERSATIONS;
  const oldOrigin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  process.env.SOUQAK_LOCAL_CONVERSATIONS = "1";
  process.env.SOUQAK_DASHBOARD_ORIGIN = origin;
  try {
    const { POST } = await import("../app/api/local-conversations/route.ts");
    await expectError(await POST(request(list)), 403);
    await expectError(await POST(request(detail)), 403);
  } finally {
    if (oldFlag === undefined) delete process.env.SOUQAK_LOCAL_CONVERSATIONS;
    else process.env.SOUQAK_LOCAL_CONVERSATIONS = oldFlag;
    if (oldOrigin === undefined) delete process.env.SOUQAK_DASHBOARD_ORIGIN;
    else process.env.SOUQAK_DASHBOARD_ORIGIN = oldOrigin;
  }
});

test("VEN-032 injected endpoint gates the request before consulting authority", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const authority = () => { assert.fail("disallowed request consulted authority"); };
  for (const gate of [
    { ...local, flag: undefined }, { ...local, flag: "true" }, { ...local, hosted: true },
    { ...local, origin: "http://localhost:3189" },
    { ...local, origin: "http://127.0.0.2:3189" },
  ]) {
    await expectError(await createLocalConversationsPost(authority, () => gate)(request(list)), 403);
  }
  const post = createLocalConversationsPost(authority, () => local);
  for (const denied of [
    request(list, { Origin: "https://outside.invalid" }),
    request(list, { Origin: "" }),
    request(list, { Host: "localhost:3189" }),
    request(list, {}, "http://localhost:3189" + endpoint),
    request(list, { "X-Session-Instance": "" }),
    new Request(origin + endpoint, { headers: { Host: "127.0.0.1:3189" } }),
  ]) {
    await expectError(await post(denied), 403);
  }
});

test("VEN-032 injected endpoint separates same-tenant participants on list and detail", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const firstPost = createLocalConversationsPost(() => vendor, () => local);
  const secondPost = createLocalConversationsPost(
    () => ({ ...vendor, principal: "synthetic-vendor-b" }), () => local,
  );
  const observerPost = createLocalConversationsPost(
    () => ({ ...vendor, principal: "synthetic-vendor-observer" }), () => local,
  );
  for (const [post, id] of [[firstPost, "demo-vendor-stock"], [secondPost, "demo-vendor-delivery"]] as const) {
    const response = await post(request(list));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Set-Cookie"), null);
    const body = await response.json();
    assert.equal(body.area, "vendor");
    assert.deepEqual(body.items.map((item: { id: string }) => item.id), [id]);
    const opened = await post(request({ action: "detail", id }));
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("Cache-Control"), "no-store");
    const openedBody = await opened.json();
    assert.deepEqual(Object.keys(openedBody).sort(), ["area", "item"]);
    assert.deepEqual(Object.keys(openedBody.item).sort(),
      ["counterparty", "favorite", "id", "messages", "subject", "unread"]);
  }
  const observerList = await observerPost(request(list));
  assert.equal(observerList.status, 200);
  assert.deepEqual(await observerList.json(), { area: "vendor", items: [] });
  await expectError(await secondPost(request(detail)), 404);
  await expectError(await firstPost(request({ action: "detail", id: "demo-vendor-delivery" })), 404);
  await expectError(await observerPost(request(detail)), 404);
});

test("VEN-032 injected endpoint checks tenant even for a principal active in two merchants", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const secondMerchant = { ...vendor, tenant: "synthetic-merchant-b" };
  const post = createLocalConversationsPost(() => secondMerchant, () => local);
  const response = await post(request(list));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    area: "vendor",
    items: [{
      id: "demo-vendor-catalog",
      subject: { ar: "مراجعة الكتالوج", en: "Catalog review" },
      counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
      unread: false,
      favorite: true,
    }],
  });
  await expectError(await post(request(detail)), 404);
  assert.equal((await post(request({ action: "detail", id: "demo-vendor-catalog" }))).status, 200);
});


test("SUP-023 requires active membership and a dedicated grant for both list and detail", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const supplier = { ...vendor, principal: "synthetic-supplier-a", role: "supplier" } as const;
  const supplierDetail = { action: "detail", id: "demo-supplier-quote" };
  const post = createLocalConversationsPost(() => supplier, () => local);
  const response = await post(request(list));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    area: "supplier",
    items: [{
      id: "demo-supplier-quote",
      subject: { ar: "عرض تجريبي", en: "Demo quote" },
      counterparty: { ar: "تاجر تجريبي", en: "Demo merchant" },
      unread: true,
      favorite: false,
    }],
  });
  assert.equal((await post(request(supplierDetail))).status, 200);
  const wrongRole = createLocalConversationsPost(() => ({ ...supplier, role: "vendor" }), () => local);
  assert.deepEqual(await (await wrongRole(request(list))).json(), { area: "vendor", items: [] });
  await expectError(await wrongRole(request(supplierDetail)), 404);
  const notificationOnly = { ...supplier, syntheticConversationRead: false, notificationRead: true };
  const missingGrant = { ...supplier, syntheticConversationRead: undefined };
  for (const authority of [notificationOnly, missingGrant, { ...supplier, activeMembership: false }, null]) {
    const denied = createLocalConversationsPost(() => authority, () => local);
    await expectError(await denied(request(list)), 403);
    await expectError(await denied(request(supplierDetail)), 403);
  }
});

test("INV-015 lists authorized summaries for client-side investor search", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const investor = { ...vendor, principal: "synthetic-investor-a", role: "investor" } as const;
  const post = createLocalConversationsPost(() => investor, () => local);
  const response = await post(request(list));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    area: "investor",
    items: [{
      id: "demo-investor-update",
      subject: { ar: "تحديث تجريبي", en: "Demo update" },
      counterparty: { ar: "تاجر تجريبي", en: "Demo merchant" },
      unread: false,
      favorite: false,
    }],
  });
  await expectError(await post(request({ action: "list", query: "update" })), 400);
  await expectError(await post(request({ action: "detail", id: "demo-supplier-quote" })), 404);
});

test("INV-016 suppresses both list and detail on stale instance or authority loss while parsing", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const investor = { ...vendor, principal: "synthetic-investor-a", role: "investor" } as const;
  const investorDetail = { action: "detail", id: "demo-investor-update" };
  const notificationOnly = { ...investor, syntheticConversationRead: false, notificationRead: true };
  for (const body of [list, investorDetail]) {
    const post = createLocalConversationsPost(() => investor, () => local);
    const denied = createLocalConversationsPost(() => notificationOnly, () => local);
    await expectError(await denied(request(body)), 403);
    await expectError(await post(request(body, { "X-Session-Instance": "stale-instance" })), 403);
    for (const after of [
      null, { generation: "rotated" }, { instance: "changed-instance" },
      { tenant: "synthetic-merchant-b" }, { role: "supplier" as const },
      { principal: "synthetic-vendor-b" }, { activeMembership: false },
      { syntheticConversationRead: false },
    ]) {
      // The same backing object may be updated while the request body is read.
      const authority = { ...investor };
      let lost = false;
      const post = createLocalConversationsPost(() => lost ? null : authority, () => local);
      const input = request(body);
      const json = input.json.bind(input);
      input.json = async () => {
        await Promise.resolve();
        if (after === null) lost = true;
        else Object.assign(authority, after);
        return json();
      };
      await expectError(await post(input), 403);
    }
  }
});

test("VEN-033 accepts only the two read actions and rejects extra authority or draft input", async () => {
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  const post = createLocalConversationsPost(() => vendor, () => local);
  for (const body of [
    null, [], {}, { action: "compose", text: "synthetic draft" }, { action: "send" },
    { action: "list", role: "vendor" }, { action: "list", tenant: "synthetic-merchant-a" },
    { action: "list", actor: "synthetic-vendor-a" }, { action: "list", id: "demo-vendor-stock" },
    { action: "detail" }, { action: "detail", id: 1 }, { action: "detail", id: " " },
    { action: "detail", id: "demo-vendor-stock", favorite: true },
  ]) {
    await expectError(await post(request(body)), 400);
  }
  await expectError(await post(request(list, { "Content-Type": "text/plain" })), 400);
  await expectError(await post(request(list, {}, origin + endpoint + "?role=vendor")), 400);
  const malformed = request(list);
  malformed.json = async () => { throw new SyntaxError("truncated synthetic JSON"); };
  await expectError(await post(malformed), 400);
});

test("FAC-014 exposes only a localized unavailability reason and denies factory reads", async () => {
  const { FACTORY_CONTACT_UNAVAILABLE_REASON } = await import("../lib/conversations-contract.ts");
  const { createLocalConversationsPost } = await import("../lib/server/local-conversations.ts");
  assert.deepEqual(FACTORY_CONTACT_UNAVAILABLE_REASON, {
    ar: "التواصل مع مقدّم الطلب غير متاح.",
    en: "Contacting the requester is unavailable.",
  });
  const post = createLocalConversationsPost(() => ({ ...vendor, role: "factory" }), () => local);
  await expectError(await post(request(list)), 403);
  await expectError(await post(request(detail)), 403);
});
