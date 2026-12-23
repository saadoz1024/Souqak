import { createVendorProducts } from "../../../../../../lib/server/products.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; product: string }> };

async function product(request: Request, { params }: Context) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, product } = await params;
  return createVendorProducts(open.who.member, open.origin)(request, store, product);
}

export { product as GET, product as POST };
