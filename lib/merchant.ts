import type { Entry } from "./catalog.ts";
import { permits, type Membership, type Session } from "./membership.ts";
import { storageAccess, type StoredFile } from "./storage.ts";

type Owned = { id: string; merchantId: string };
type WorkItem = Owned & { status: string };

/** Trusted, synthetic records. Only the command argument comes from the caller. */
export type MerchantData = {
  memberships: readonly Membership[];
  products: readonly (Owned & Entry)[];
  orders: readonly WorkItem[];
  requests: readonly WorkItem[];
  files: readonly StoredFile[];
};

function unique<T extends Owned>(rows: readonly T[], id: string): T | null {
  const matches = rows.filter(row => row.id === id);
  return matches.length === 1 ? matches[0] : null;
}

/** A local policy example. Null covers malformed, absent and unauthorized targets alike. */
export function execute(data: MerchantData, session: Session | null, input: unknown) {
  if (!session || !input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) {
    return null;
  }
  const keys = Reflect.ownKeys(input);
  const action: unknown = Object.getOwnPropertyDescriptor(input, "action")?.value;
  if (typeof action !== "string") return null;
  const allowed = (permission: string, owner: string) => permits(session, data.memberships, permission, owner);

  if (action === "investor.metrics.read") {
    if (keys.length !== 1 || !allowed(action, session.merchantId)) return null;
    return { orderCount: data.orders.filter(row => row.merchantId === session.merchantId).length };
  }

  const id: unknown = Object.getOwnPropertyDescriptor(input, "id")?.value;
  if (keys.length !== 2 || typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return null;
  if (action === "vendor.catalog.read" || action === "vendor.catalog.publish") {
    const product = unique(data.products, id);
    if (!product || !allowed(action, product.merchantId)) return null;
    if (action === "vendor.catalog.read") return { id, slug: product.slug, published: product.published };
    if (product.activeStore !== true || product.published !== false) return null;
    if (data.products.some(row => row.published && row.slug === product.slug)) return null;
    product.published = true;
    return { id, published: true };
  }

  if (action === "supplier.order.read" || action === "factory.request.read") {
    const row = unique(action === "supplier.order.read" ? data.orders : data.requests, id);
    return row && allowed(action, row.merchantId) ? { id, status: row.status } : null;
  }

  if (action === "supplier.document.read" || action === "factory.attachment.read") {
    const file = unique(data.files, id);
    if (!file || !allowed(action, file.merchantId)) return null;
    const supplier = action === "supplier.document.read";
    const parent = unique(supplier ? data.orders : data.requests, file.parentId);
    const parentGrant = supplier ? "supplier.order.read" : "factory.request.read";
    if (!parent || !allowed(parentGrant, parent.merchantId)) return null;
    const target = { id: parent.id, merchantId: parent.merchantId, kind: supplier ? "order" : "request" };
    return storageAccess(action, file, target) === "private" ? { id } : null;
  }
  return null;
}
