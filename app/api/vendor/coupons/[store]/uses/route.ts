import { createVendorCouponUses } from "../../../../../../lib/server/coupons.ts";
import { refuse } from "../../../../../../lib/server/coupons-reviews-http.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  return open ? createVendorCouponUses(open.who.member, open.origin)(request, (await params).store) : refuse(404);
}
