import { app } from "../../../../lib/server/request.ts";
import { createPublicStores } from "../../../../lib/server/store-settings.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPublicStores(parts.guest, parts.origin)(request, (await params).path);
}
