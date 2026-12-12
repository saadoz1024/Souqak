import assert from "node:assert/strict";
import test from "node:test";
import { createDashboardFixture, dashboardAction, dashboardProducts } from "../lib/dashboard-policy.ts";

function fixture() {
  return createDashboardFixture({
    slug: "cup", name: { ar: "كوب", en: "Cup" }, description: { ar: "أزرق", en: "Blue" },
    category: "kitchen", brand: "Sample", store: "Example", rating: 4,
    priceHalalas: 1200, originalHalalas: 1500, image: "/design/cup.webp",
    published: false, activeStore: true,
  });
}

const read = { action: "vendor.catalog.read", id: "p1" };
const publish = { action: "vendor.catalog.publish", id: "p1" };
const document = { action: "supplier.document.read", id: "d1", parentId: "o1" };
const attachment = { action: "factory.attachment.read", id: "f1", parentId: "r1" };

function expectDenied(state: ReturnType<typeof fixture>, ...commands: unknown[]) {
  const snapshot = () => ({
    products: dashboardProducts(state),
    draft: dashboardAction(state, read),
    order: dashboardAction(state, { action: "supplier.order.read", id: "o1" }),
    request: dashboardAction(state, { action: "factory.request.read", id: "r1" }),
    metrics: dashboardAction(state, { action: "investor.metrics.read" }),
  });
  const before = structuredClone(snapshot());
  assert.deepEqual(before.draft, { id: "p1", slug: "cup", published: false });
  assert.equal(before.products.some(product => product.slug === "cup"), false);
  for (const command of commands) {
    assert.equal(dashboardAction(state, command), null, JSON.stringify(command));
    assert.deepEqual(snapshot(), before, JSON.stringify(command));
  }
}

test("otherwise valid publication rejects caller-supplied authority", () => {
  expectDenied(fixture(),
    { ...publish, permissions: [publish.action] }, { ...publish, grants: [publish.action] },
    { ...publish, userId: "user-b" }, { ...publish, merchantId: "merchant-b" },
    { ...publish, session: { userId: "user-b", merchantId: "merchant-b" } },
    { ...publish, role: "owner" }, { ...publish, roles: ["vendor"] },
  );
});

test("private file reads require the exact stored parent", () => {
  const state = fixture();
  assert.deepEqual(dashboardAction(state, document), { id: "d1" });
  assert.deepEqual(dashboardAction(state, attachment), { id: "f1" });
  expectDenied(state,
    { ...document, parentId: "o2" }, { ...attachment, parentId: "r2" },
    { action: document.action, id: "d1" }, { action: attachment.action, id: "f1" },
  );
});

test("file metadata access cannot be turned into a download", () => {
  expectDenied(fixture(),
    { ...document, action: "supplier.document.download" },
    { ...attachment, action: "factory.attachment.download" },
    { ...document, download: true }, { ...attachment, download: true },
  );
});

test("foreign records stay inaccessible even with matching foreign parent IDs", () => {
  expectDenied(fixture(),
    { ...read, id: "p2" }, { ...publish, id: "p2" },
    { action: "supplier.order.read", id: "o2" }, { action: "factory.request.read", id: "r2" },
    { ...document, id: "d2", parentId: "o2" }, { ...attachment, id: "f2", parentId: "r2" },
  );
});

test("metrics cannot change scope and read operations do not accept writes", () => {
  expectDenied(fixture(),
    { action: "investor.metrics.read", merchantId: "merchant-b" },
    { action: "investor.metrics.write", orderCount: 99 },
    { action: "supplier.order.update", id: "o1", status: "ready" },
    { action: "factory.request.update", id: "r1", status: "closed" },
    { ...read, published: true },
  );
});
