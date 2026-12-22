import { shopperOrders } from "../../../../../lib/server/checkout-submission.ts";
import { closed } from "../../../../../lib/server/orders.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return await (await shopperOrders())?.read(request, (await params).id) ?? closed(404);
}
