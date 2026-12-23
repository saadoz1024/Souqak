import { app } from "../../../../../../lib/server/request.ts";
import { createSite } from "../../../../../../lib/server/site.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; path?: string[] }> };

async function site(request: Request, { params }: Context) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, path } = await params;
  return createSite(parts.who.member, parts.origin)(request, store, path);
}

export { site as GET, site as POST };
