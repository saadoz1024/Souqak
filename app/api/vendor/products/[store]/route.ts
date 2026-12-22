import { configuredVendorProducts } from "../../../../../lib/server/products.ts";

export const runtime = "nodejs";

async function products(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const handle = configuredVendorProducts();
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handle(request, (await params).store);
}

export { products as GET, products as POST };
