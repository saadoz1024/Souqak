import { staffBookingRoutes } from "../../../../lib/server/bookings.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return staffBookingRoutes(await app(), request);
}
