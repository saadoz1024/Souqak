import { createVendorReviews } from "../../../../../lib/server/reviews.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  return open ? createVendorReviews(open.who.member, open.origin)(request, (await params).store) : refuse(404, "missing");
}
