import { closedLocalShopperDependencies } from "../../../../../lib/server/local-shopper-authority.ts";
import { getLocalCheckoutOutcome } from "../../../../../lib/server/local-shopper-checkout-outcome.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export {
  localShopperReadMethodDenied as HEAD,
  localShopperReadMethodDenied as OPTIONS,
  localShopperReadMethodDenied as POST,
  localShopperReadMethodDenied as PUT,
  localShopperReadMethodDenied as PATCH,
  localShopperReadMethodDenied as DELETE,
} from "../../../../../lib/server/local-shopper-orders-read.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return getLocalCheckoutOutcome(request, id, closedLocalShopperDependencies, {
    readAttempt: async () => null,
    readConfirmation: async () => null,
  });
}
