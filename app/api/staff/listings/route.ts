import { staffListings } from "../../../../lib/server/listings.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return staffListings(await app(), request);
}
