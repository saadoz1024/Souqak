import { createSiteProducts } from "../../../../../lib/server/site-screen.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function siteProducts(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createSiteProducts(open.who.member, open.origin)(request, (await params).store);
}

export { siteProducts as GET };
