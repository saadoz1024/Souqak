import { createDraftAccess } from "../../../../../../lib/server/manufacturing-draft-page.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const running = await app();
  if (!running) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createDraftAccess(running.who.businesses, running.origin)(request, (await params).store);
}
