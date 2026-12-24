import { modelBooking } from "../../../../../../../../lib/server/bookings.ts";
import { app } from "../../../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string; kind: string; provider: string }> }) {
  const { store, kind, provider } = await params;
  return modelBooking(await app(), request, store, kind, provider, "bookings");
}
