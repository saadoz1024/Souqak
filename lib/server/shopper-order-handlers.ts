import { getLocalShopperOrder, listLocalShopperOrders } from "./local-shopper-orders.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";
import { createShopperOrderReader } from "./shopper-order-reader.ts";

export function bindPostgresShopperOrderHandlers(
  deps: LocalShopperDependencies,
  poolForShopper: Parameters<typeof createShopperOrderReader>[0],
) {
  const read = createShopperOrderReader(poolForShopper);
  return {
    list: (request: Request) => listLocalShopperOrders(request, deps, read),
    detail: (request: Request, id: string) => getLocalShopperOrder(request, id, deps, read),
  };
}
