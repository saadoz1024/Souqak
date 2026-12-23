import { createShopperTotals } from "../../../../lib/server/reports.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createShopperTotals(open.who.person, open.origin)(request);
}
