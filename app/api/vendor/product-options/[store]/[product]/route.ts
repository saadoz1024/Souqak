import { createProductOptions } from "../../../../../../lib/server/product-options.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function options(request: Request, { params }: { params: Promise<{ store: string; product: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, product } = await params;
  return createProductOptions(open.who.member, open.origin)(request, store, product);
}

export { options as GET, options as POST };
