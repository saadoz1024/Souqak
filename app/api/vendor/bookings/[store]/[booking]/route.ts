import { bookings } from "../../../../../../lib/server/bookings.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string; booking: string }> }) {
  const { store, booking } = await params;
  return bookings(await app(), request, store, booking);
}
