import { createInvestorEnquiryStep } from "../../../../../../lib/server/investor.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ store: string; enquiry: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, enquiry } = await params;
  return createInvestorEnquiryStep(headers => open.who.member(headers, store), open.origin)(request, enquiry);
}

export { handle as POST };
