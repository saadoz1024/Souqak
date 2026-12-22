import type { SessionResolver } from "./auth.ts";
import type { Database } from "./db.ts";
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

// The same reader on the app's one database connection: no login or pool per shopper.
export function createDatabaseShopperBasketReader(
  auth: SessionResolver,
  permits: (account: string, permission: "shopper.basket.own") => boolean,
  db: Database,
) {
  const basket = createShopperBasket(auth, permits, db.forAccount({ readOnly: true }));

  return (session: string) => basket.read(session, { includeSelection: true });
}
