import { app } from "../../../../lib/server/request.ts";
import { createSoldRoute } from "../../../../lib/server/visits.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createSoldRoute(open.guest, open.origin)(request);
}
