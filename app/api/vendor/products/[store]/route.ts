import { createVendorProducts } from "../../../../../lib/server/products.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function products(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createVendorProducts(open.who.member, open.origin)(request, (await params).store);
}

export { products as GET, products as POST };
