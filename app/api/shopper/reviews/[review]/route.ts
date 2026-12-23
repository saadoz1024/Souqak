import { createShopperReview } from "../../../../../lib/server/reviews.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ review: string }> }) {
  const open = await app();
  return open ? createShopperReview(open.who.person, open.origin)(request, (await params).review) : refuse(404, "missing");
}
