import { createPublicContent } from "../../../../lib/server/content.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createPublicContent(parts.guest, parts.origin)(request, (await params).path);
}
