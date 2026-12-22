import { isLocalShopperId, localShopperDenied, localShopperResponse } from "./local-shopper-authority.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";
import { localShopperOwns, localShopperRecord, readLocalShopperRecord } from "./local-shopper-orders-read.ts";
import type { LocalShopperOrderReader } from "./local-shopper-orders-read.ts";

const path = "/api/local-shopper/orders";
const statuses = new Set(["confirmed", "processing", "shipped", "delivered", "cancelled"]);

function requirePath(request: Request, expected: string) {
  const url = new URL(request.url);
  if (url.pathname !== expected || url.href.includes("?") || url.hash) throw new Error("Invalid selector");
}

export function listLocalShopperOrders(request: Request, deps: LocalShopperDependencies, list: LocalShopperOrderReader) {
  return readLocalShopperRecord(request, deps, (identity) => {
    requirePath(request, path);
    return { action: "orders.list", parent: { kind: "account", id: identity.accountId } };
  }, list, (value, access) => {
    if (!Array.isArray(value)) return localShopperResponse(503, { error: "unavailable" });
    const ids = new Set<string>();
    for (const valueRow of value) {
      const row = localShopperRecord(valueRow);
      if (row && !localShopperOwns(row, access)) continue;
      if (!row || !isLocalShopperId(row.id) || ids.has(row.id)) {
        return localShopperResponse(503, { error: "unavailable" });
      }
      ids.add(row.id);
    }
    return localShopperResponse(200, { orders: Array.from(ids, (id) => ({ id })) });
  });
}

export function getLocalShopperOrder(request: Request, id: string, deps: LocalShopperDependencies,
  read: LocalShopperOrderReader) {
  return readLocalShopperRecord(request, deps, () => {
    if (!isLocalShopperId(id)) throw new Error("Invalid selector");
    requirePath(request, path + "/" + id);
    return { action: "orders.detail", parent: { kind: "order", id } };
  }, read, (value, access) => {
    const row = localShopperRecord(value);
    if (!row || !localShopperOwns(row, access) || row.id !== id) return localShopperDenied();
    if (typeof row.status !== "string" || !statuses.has(row.status)) {
      return localShopperResponse(503, { error: "unavailable" });
    }
    return localShopperResponse(200, { order: { id, status: row.status } });
  });
}
