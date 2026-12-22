import { shopperOrders } from "../../../../lib/server/checkout-submission.ts";
import { closed } from "../../../../lib/server/orders.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return await (await shopperOrders())?.review(request) ?? closed(404);
}
