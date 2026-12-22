import { configuredVendorProducts } from "../../../../../../lib/server/products.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; product: string }> };

async function product(request: Request, { params }: Context) {
  const handle = configuredVendorProducts();
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, product } = await params;
  return handle(request, store, product);
}

export { product as GET, product as POST };
