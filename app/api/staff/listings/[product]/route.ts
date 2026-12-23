import { staffListings } from "../../../../../lib/server/listings.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ product: string }> };

export async function POST(request: Request, { params }: Context) {
  return staffListings(await app(), request, (await params).product);
}
