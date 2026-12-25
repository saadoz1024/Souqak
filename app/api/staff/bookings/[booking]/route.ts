import { staffBookingRoutes } from "../../../../../lib/server/bookings.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ booking: string }> };

export async function POST(request: Request, { params }: Context) {
  return staffBookingRoutes(await app(), request, (await params).booking);
}
