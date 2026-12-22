import { shopperOrders } from "../../../../lib/server/checkout-submission.ts";
import { closed } from "../../../../lib/server/orders.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return await (await shopperOrders())?.list(request) ?? closed(404);
}

export async function POST(request: Request) {
  return await (await shopperOrders())?.place(request) ?? closed(404);
}
