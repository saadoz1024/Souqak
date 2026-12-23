import { createTaxonomy } from "../../../../../../lib/server/taxonomy.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function term(request: Request, { params }: { params: Promise<{ store: string; term: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, term: id } = await params;
  return createTaxonomy(open.who.member, open.origin)(request, store, id);
}

export { term as GET, term as POST };
