import { createVendorCoupons } from "../../../../../../lib/server/coupons.ts";
import { refuse } from "../../../../../../lib/server/coupons-reviews-http.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function coupon(request: Request, { params }: { params: Promise<{ store: string; coupon: string }> }) {
  const open = await app();
  const { store, coupon } = await params;
  return open ? createVendorCoupons(open.who.member, open.origin)(request, store, coupon) : refuse(404);
}

export { coupon as GET, coupon as POST };
