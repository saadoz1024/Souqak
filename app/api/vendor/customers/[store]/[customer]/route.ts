import { createCustomer } from "../../../../../../lib/server/customers.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function handle(request: Request, { params }: { params: Promise<{ store: string; customer: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, customer } = await params;
  return createCustomer(headers => open.who.member(headers, store), open.origin)(request, customer);
}

export { handle as GET, handle as POST };
