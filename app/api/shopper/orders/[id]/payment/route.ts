import { shopperOrders } from "../../../../../../lib/server/checkout-submission.ts";
import { closed } from "../../../../../../lib/server/orders.ts";

export const runtime = "nodejs";

// SIMULATED: see lib/server/simulated-payment.ts.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return await (await shopperOrders())?.pay(request, (await params).id) ?? closed(404);
}
