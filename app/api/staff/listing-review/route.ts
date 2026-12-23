import { listingReviewSwitch } from "../../../../lib/server/listings.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return listingReviewSwitch(await app(), request);
}
