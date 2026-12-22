import { createVendorCoupons } from "../../../../../lib/server/coupons.ts";
import { refuse } from "../../../../../lib/server/coupons-reviews-http.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function coupons(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  return open ? createVendorCoupons(open.who.member, open.origin)(request, (await params).store) : refuse(404);
}

export { coupons as GET, coupons as POST };
