import { listingReviewSwitch } from "../../../../lib/server/listings.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function listingReview(request: Request) {
  return listingReviewSwitch(await app(), request);
}
export { listingReview as GET, listingReview as POST };
