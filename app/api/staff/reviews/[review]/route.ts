import { createStaffReviews } from "../../../../../lib/server/reviews.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function review(request: Request, { params }: { params: Promise<{ review: string }> }) {
  const open = await app();
  return open ? createStaffReviews(open.who.staff, open.origin)(request, (await params).review) : refuse(404, "missing");
}

export { review as GET, review as POST };
