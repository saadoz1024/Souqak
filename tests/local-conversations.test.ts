import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationAuthority } from "../lib/server/local-conversations.ts";

const vendor: ConversationAuthority = {
  principal: "synthetic-vendor-a",
  tenant: "synthetic-merchant-a",
  role: "vendor",
  instance: "test-instance",
  generation: "test-generation",
  activeMembership: true,
  syntheticConversationRead: true,
};

test("VEN-032 lists only threads for the selected tenant and exact participant", async () => {
  const { readLocalConversations } = await import("../lib/server/local-conversations.ts");
  assert.deepEqual(readLocalConversations(vendor, { action: "list" }), {
    area: "vendor",
    items: [{
      id: "demo-vendor-stock",
      subject: { ar: "تحديث المخزون", en: "Stock update" },
      counterparty: { ar: "مورّد تجريبي", en: "Demo supplier" },
      unread: true,
      favorite: true,
    }],
  });
  const other = { ...vendor, principal: "synthetic-vendor-b" };
  const secondMerchant = { ...vendor, tenant: "synthetic-merchant-b" };
  const nonparticipant = { ...vendor, principal: "synthetic-vendor-observer" };
  assert.deepEqual(readLocalConversations(nonparticipant, { action: "list" }), {
    area: "vendor", items: [],
  });
  const secondMerchantParticipant = { ...secondMerchant, principal: "synthetic-vendor-c" };
  for (const [authority, id] of [
    [other, "demo-vendor-delivery"],
    [secondMerchant, "demo-vendor-catalog"],
    [secondMerchantParticipant, "demo-vendor-catalog"],
  ] as const) {
    const response = readLocalConversations(authority, { action: "list" });
    assert.ok(response && "items" in response);
    assert.deepEqual(response.items.map((item) => item.id), [id]);
  }
  assert.deepEqual(readLocalConversations({ ...secondMerchant, principal: "synthetic-vendor-b" },
    { action: "list" }), { area: "vendor", items: [] });
});

test("INV-016 hides foreign details and projects only public localized messages", async () => {
  const { readLocalConversations } = await import("../lib/server/local-conversations.ts");
  const investor = { ...vendor, principal: "synthetic-investor-a", role: "investor" } as const;
  const detail = { action: "detail", id: "demo-investor-update" } as const;
  assert.deepEqual(readLocalConversations(investor, detail), {
    area: "investor",
    item: {
      id: "demo-investor-update",
      subject: { ar: "تحديث تجريبي", en: "Demo update" },
      counterparty: { ar: "تاجر تجريبي", en: "Demo merchant" },
      unread: false,
      favorite: false,
      messages: [
        { id: "demo-investor-message-1", direction: "incoming",
          text: { ar: "هذا تحديث تجريبي.", en: "This is a demo update." } },
        { id: "demo-investor-message-2", direction: "outgoing",
          text: { ar: "شكرًا على التحديث.", en: "Thank you for the update." } },
      ],
    },
  });
  for (const authority of [
    { ...investor, principal: "synthetic-investor-observer" },
    { ...investor, tenant: "synthetic-merchant-b" },
    { ...investor, role: "supplier" as const },
  ]) {
    assert.equal(readLocalConversations(authority, detail), null);
  }
  const stock = { action: "detail", id: "demo-vendor-stock" } as const;
  assert.equal(readLocalConversations({ ...vendor, principal: "synthetic-vendor-b" }, stock), null);
  assert.equal(readLocalConversations({ ...vendor, tenant: "synthetic-merchant-b" }, stock), null);
  assert.equal(readLocalConversations(vendor, { action: "detail", id: "missing" }), null);
});
