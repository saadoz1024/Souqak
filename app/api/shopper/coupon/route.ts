import { createShopperCoupon } from "../../../../lib/server/coupons.ts";
import { refuse } from "../../../../lib/server/coupons-reviews-http.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const open = await app();
  return open ? createShopperCoupon(open.who.person, open.origin)(request) : refuse(404);
}
