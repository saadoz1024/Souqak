import { isLocalShopperId, localShopperDenied, localShopperResponse } from "./local-shopper-authority.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";
import { localShopperOwns, localShopperRecord, readLocalShopperRecord } from "./local-shopper-orders-read.ts";
import type { LocalShopperOrderReader } from "./local-shopper-orders-read.ts";

export function getLocalCheckoutOutcome(request: Request, id: string, deps: LocalShopperDependencies,
  read: LocalShopperOrderReader) {
  return readLocalShopperRecord(request, deps, () => {
    const url = new URL(request.url);
    if (!isLocalShopperId(id) || url.pathname !== "/api/local-shopper/checkout-outcome/" + id
      || url.href.includes("?") || url.hash) throw new Error("Invalid selector");
    return { action: "checkout-outcome.read", parent: { kind: "checkout-attempt", id } };
  }, read, (value, access) => {
    const attempt = localShopperRecord(value);
    if (!attempt) return localShopperResponse(200, { outcome: "unavailable" });
    if (!localShopperOwns(attempt, access) || attempt.id !== id) return localShopperDenied();
    if (attempt.state === "uncertain" || attempt.state === "processing") {
      return localShopperResponse(200, { outcome: attempt.state });
    }
    const confirmation = attempt.state === "confirmed" ? localShopperRecord(attempt.confirmation) : null;
    const confirmed = confirmation && localShopperOwns(confirmation, access)
      && confirmation.kind === "order-confirmation" && confirmation.attemptId === id
      && isLocalShopperId(confirmation.orderId);
    return localShopperResponse(200, { outcome: confirmed ? "confirmed" : "unavailable" });
  });
}
