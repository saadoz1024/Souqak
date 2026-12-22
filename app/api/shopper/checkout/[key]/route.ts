import { shopperOrders } from "../../../../../lib/server/checkout-submission.ts";
import { closed } from "../../../../../lib/server/orders.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  return await (await shopperOrders())?.attempt(request, (await params).key) ?? closed(404);
}
