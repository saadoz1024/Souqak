import { createProductFigures } from "../../../../../../../lib/server/reports.ts";
import { app } from "../../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ store: string; product: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, product } = await params;
  return createProductFigures(headers => open.who.member(headers, store), open.origin)(request, product);
}

export { handle as GET };
