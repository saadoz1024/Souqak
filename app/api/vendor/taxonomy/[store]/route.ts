import { createTaxonomy } from "../../../../../lib/server/taxonomy.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function terms(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createTaxonomy(open.who.member, open.origin)(request, (await params).store);
}

export { terms as GET, terms as POST };
