import { localReviewRequest } from "./local-inventory-enabled.ts";

export function guestCheckoutPreviewAllowed(headers: Pick<Headers, "get">): boolean {
  return process.env.SOUQAK_LOCAL_GUEST_CHECKOUT_PREVIEW === "1" &&
    localReviewRequest(headers, process.env.SOUQAK_DASHBOARD_ORIGIN);
}
