import { isLocalShopperId, localShopperDenied, localShopperResponse } from "./local-shopper-authority.ts";
import type { LocalShopperAuthorization, LocalShopperDependencies } from "./local-shopper-contract.ts";
import { localShopperOwns, localShopperRecord, readLocalShopperRecord } from "./local-shopper-orders-read.ts";

export type LocalCheckoutOutcomeSource = Readonly<{
  readAttempt(access: LocalShopperAuthorization): Promise<unknown>;
  readConfirmation(access: LocalShopperAuthorization, orderId: string): Promise<unknown>;
}>;

export function getLocalCheckoutOutcome(request: Request, id: string, deps: LocalShopperDependencies,
  source: LocalCheckoutOutcomeSource) {
  return readLocalShopperRecord(request, deps, () => {
    const url = new URL(request.url);
    if (!isLocalShopperId(id) || url.pathname !== "/api/local-shopper/checkout-outcome/" + id
      || url.href.includes("?") || url.hash) throw new Error("Invalid selector");
    return { action: "checkout-outcome.read", parent: { kind: "checkout-attempt", id } };
  }, async (access) => {
    const attempt = localShopperRecord(await source.readAttempt(access));
    if (!attempt || attempt.id !== id || !localShopperOwns(attempt, access)
      || attempt.state !== "confirmed" || !isLocalShopperId(attempt.orderId)) return attempt;

    // Capture the recorded link before the second read and ignore any embedded confirmation.
    const recordedAttempt = { ...attempt };
    const confirmation = await source.readConfirmation(access, attempt.orderId);
    return { ...recordedAttempt, confirmation };
  }, (value, access) => {
    const attempt = localShopperRecord(value);
    if (!attempt) return localShopperResponse(200, { outcome: "unavailable" });
    if (!localShopperOwns(attempt, access) || attempt.id !== id) return localShopperDenied();
    if (attempt.state === "uncertain" || attempt.state === "processing") {
      return localShopperResponse(200, { outcome: attempt.state });
    }
    const confirmation = attempt.state === "confirmed" && isLocalShopperId(attempt.orderId)
      ? localShopperRecord(attempt.confirmation) : null;
    const confirmed = confirmation && localShopperOwns(confirmation, access)
      && confirmation.kind === "order-confirmation" && confirmation.attemptId === id
      && confirmation.id === attempt.orderId;
    return localShopperResponse(200, { outcome: confirmed ? "confirmed" : "unavailable" });
  });
}
