import type { SessionResolver } from "./auth.ts";
import { createShopperBasket } from "./shopper-basket.ts";
import { createShopperReadTransaction, type ShopperPoolResolver } from "./shopper-read-transaction.ts";

// Compose on the server with the session resolver, permission authority, and
// dedicated login pools. Identity provisioning belongs to those authorities.
export function createShopperBasketReader(
  auth: SessionResolver,
  permits: (account: string, permission: "shopper.basket.own") => boolean,
  poolForAccount: ShopperPoolResolver,
) {
  const basket = createShopperBasket(auth, permits, createShopperReadTransaction(poolForAccount));

  return (session: string) => basket.read(session, { includeSelection: true });
}
