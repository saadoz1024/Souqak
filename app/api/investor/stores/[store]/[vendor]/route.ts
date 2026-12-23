import { createInvestorStore } from "../../../../../../lib/server/investor.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ store: string; vendor: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, vendor } = await params;
  return createInvestorStore(headers => open.who.member(headers, store), open.origin)(request, vendor);
}

export { handle as GET };
