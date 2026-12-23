import { createStaffContent } from "../../../../../lib/server/content.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function content(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createStaffContent(parts.who.staff, parts.origin)(request, (await params).path);
}

export { content as GET, content as POST };
