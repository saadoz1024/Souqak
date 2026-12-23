import { createStaffReviews } from "../../../../lib/server/reviews.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const open = await app();
  return open ? createStaffReviews(open.who.staff, open.origin)(request) : refuse(404, "missing");
}
