import { createProductReviews } from "../../../../lib/server/reviews.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

// `product` is the slug of the product.
async function reviews(request: Request, { params }: { params: Promise<{ product: string }> }) {
  const open = await app();
  return open ? createProductReviews(open.who.person, open.guest, open.origin)(request, (await params).product)
    : refuse(404, "missing");
}

export { reviews as GET, reviews as POST };
