import { createPublicProducts } from "../../../../lib/server/catalog-search.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPublicProducts(open.guest, open.origin)(request);
}
