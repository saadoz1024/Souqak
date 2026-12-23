import { createVendorReviews } from "../../../../../../lib/server/reviews.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { refuse } from "../../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string; review: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { store, review } = await params;
  return createVendorReviews(open.who.member, open.origin)(request, store, review);
}
