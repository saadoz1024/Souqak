import { createInvestorEnquiries } from "../../../../../lib/server/investor.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store } = await params;
  return createInvestorEnquiries(headers => open.who.member(headers, store), open.origin)(request);
}

export { handle as GET, handle as POST };
