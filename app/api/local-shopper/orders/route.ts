import { closedLocalShopperDependencies } from "../../../../lib/server/local-shopper-authority.ts";
import { listLocalShopperOrders } from "../../../../lib/server/local-shopper-orders.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export {
  localShopperReadMethodDenied as HEAD,
  localShopperReadMethodDenied as OPTIONS,
  localShopperReadMethodDenied as POST,
  localShopperReadMethodDenied as PUT,
  localShopperReadMethodDenied as PATCH,
  localShopperReadMethodDenied as DELETE,
} from "../../../../lib/server/local-shopper-orders-read.ts";

export function GET(request: Request) {
  return listLocalShopperOrders(request, closedLocalShopperDependencies, async () => null);
}
